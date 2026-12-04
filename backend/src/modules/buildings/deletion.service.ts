import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from './building.service.js';
import { PhotoStorageService } from './photo-storage.service.js';
import { resourceManifest } from './resource-manifest.js';
import { confirmationInput, deletionImpact, issueConfirmation, verifyConfirmation, type DeleteKind } from './deletion-policy.js';

type Tx = Prisma.TransactionClient;

@Injectable()
export class DeletionService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PhotoStorageService) private readonly photoStorage: PhotoStorageService
  ) { }

  private async manifest(
    tx: Tx,
    request: Request,
    initial: Actor,
    buildingId: string,
    floorId: string | null,
    spaceId: string | null,
    write: boolean
  ) {
    const snapshot = await resourceManifest(tx, buildingId, floorId, spaceId, write);
    await this.gate.actor(tx, request, initial, true, write);
    const digest = this.auth.security.hmac('deletion-snapshot', JSON.stringify(snapshot));
    const impact = deletionImpact({
      reservationParticipants: snapshot.reservationParticipants.length,
      spaceOccupancies: snapshot.spaceOccupancies.length,
      reservationChanges: snapshot.reservationChanges.length,
      outboxEvents: snapshot.outboxEvents.length,
      reservations: snapshot.reservations.length,
      spaceBlocks: snapshot.spaceBlocks.length,
      buildings: floorId ? 0 : 1,
      floors: spaceId ? 0 : snapshot.floors.length,
      spaces: snapshot.spaces.length,
      spaceAmenityLinks: snapshot.links.length,
      spacePhotos: snapshot.photos.length,
      buildingEvents: snapshot.buildingEvents.length,
      floorEvents: snapshot.floorEvents.length,
      spaceEvents: snapshot.spaceEvents.length,
      operatingPolicies: snapshot.operatingPolicies.length,
      operatingWindows: snapshot.operatingWindows.length,
      operatingClosures: snapshot.operatingClosures.length,
      operatingPolicyEvents: snapshot.operatingPolicyEvents.length
    });
    return { target: snapshot.target, impact, digest };
  }

  private scope(
    actor: Actor,
    kind: DeleteKind,
    buildingId: string,
    floorId: string | null,
    spaceId: string | null
  ): string {
    return this.auth.security.hmac('deletion-actor-session-target', JSON.stringify([actor.id, actor.tokenHash, actor.authVersion, kind, buildingId, floorId, spaceId]));
  }

  async preview(request: Request, buildingValue: unknown, floorValue?: unknown, spaceValue?: unknown) {
    const initial = await this.gate.initial(request, true, false);
    const buildingId = reviewUuid(buildingValue), floorId = floorValue === undefined ? null : reviewUuid(floorValue);
    const spaceId = spaceValue === undefined ? null : reviewUuid(spaceValue);
    const kind: DeleteKind = spaceId ? 'SPACE' : floorId ? 'FLOOR' : 'BUILDING';
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.gate.actor(tx, request, initial, true, false);
      const result = await this.manifest(tx, request, initial, buildingId, floorId, spaceId, false);
      await this.gate.actor(tx, request, initial, true, false);
      return {
        target: { kind, id: result.target.id, name: result.target.name, version: result.target.version },
        impact: result.impact,
        ...issueConfirmation(this.scope(initial, kind, buildingId, floorId, spaceId), result.digest, this.auth.security)
      };
    }));
  }

  async remove(
    request: Request,
    buildingValue: unknown,
    floorValue: unknown,
    value: unknown,
    spaceValue?: unknown
  ): Promise<void> {
    const initial = await this.gate.initial(request, true, true);
    const buildingId = reviewUuid(buildingValue), floorId = floorValue === undefined ? null : reviewUuid(floorValue);
    const spaceId = spaceValue === undefined ? null : reviewUuid(spaceValue);
    const kind: DeleteKind = spaceId ? 'SPACE' : floorId ? 'FLOOR' : 'BUILDING';
    const token = confirmationInput(value);
    await this.gate.safe(() => this.db.$transaction(async tx => {
      await this.gate.actor(tx, request, initial, true, true);
      const current = await this.manifest(tx, request, initial, buildingId, floorId, spaceId, true);
      const scope = this.scope(initial, kind, buildingId, floorId, spaceId);
      verifyConfirmation(token, scope, current.digest, this.auth.security);
      if (spaceId) await tx.space.delete({ where: { id: spaceId } });
      else if (floorId) await tx.floor.delete({ where: { id: floorId } });
      else await tx.building.delete({ where: { id: buildingId } });
      await this.gate.actor(tx, request, initial, true, true);
      verifyConfirmation(token, scope, current.digest, this.auth.security);
    }));
    await this.photoStorage.cleanupBatch();
  }
}
