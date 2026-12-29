import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from './building.service.js';
import { resourceManifest } from './resource-manifest.js';
import { changeFloorStates, changeSpaceStates } from './resource-state.js';
import { activationInput } from './activation-policy.js';
import { issueConfirmation, verifyConfirmation } from './deletion-policy.js';

@Injectable()
export class ActivationService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  async descendants(
    request: Request,
    buildingValue: unknown,
    floorValue: unknown,
    value: unknown,
    confirm: boolean
  ) {
    const initial = await this.gate.initial(request, true, true);
    const buildingId = reviewUuid(buildingValue);
    const floorId = floorValue === undefined ? null : reviewUuid(floorValue);
    const input = activationInput(value, confirm);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.gate.actor(tx, request, initial, true, true);
      const snapshot = await resourceManifest(tx, buildingId, floorId, null, confirm);
      const actor = await this.gate.actor(tx, request, initial, true, true);
      if (snapshot.parent.status !== 'ACTIVE') throw new AuthError('BUILDING_STATE_CONFLICT', 409);
      if (floorId && snapshot.floors[0]?.status !== 'ACTIVE') throw new AuthError('FLOOR_STATE_CONFLICT', 409);
      const floors = floorId ? [] : snapshot.floors;
      const spaces = snapshot.spaces;
      const scope = this.auth.security.hmac('activation-actor-session-target', JSON.stringify([
        actor.id, actor.tokenHash, actor.authVersion, 'ALL_DESCENDANTS', buildingId, floorId
      ]));
      const digest = this.auth.security.hmac('activation-snapshot', JSON.stringify({
        snapshot,
        reason: this.auth.security.hmac('activation-reason', input.reason)
      }));
      if (!confirm) {
        return {
          target: {
            kind: floorId ? 'FLOOR' as const : 'BUILDING' as const,
            id: snapshot.target.id,
            name: snapshot.target.name,
            version: snapshot.target.version
          },
          impact: {
            floorsToActivate: floors.filter(row => row.status !== 'ACTIVE').length,
            spacesToActivate: spaces.filter(row => row.status !== 'ACTIVE').length,
            floorsAlreadyActive: floors.filter(row => row.status === 'ACTIVE').length,
            spacesAlreadyActive: spaces.filter(row => row.status === 'ACTIVE').length
          },
          reason: input.reason,
          ...issueConfirmation(scope, digest, this.auth.security, Date.now(), 'activation')
        };
      }
      if (!input.token) throw new AuthError('VALIDATION_FAILED', 400);
      verifyConfirmation(input.token, scope, digest, this.auth.security, Date.now(), 'activation');
      const operation = {
        actorId: actor.id,
        reason: input.reason,
        operationId: randomUUID(),
        cause: 'BULK_ACTIVATION' as const
      };
      const affected = {
        floors: await changeFloorStates(tx, floors, 'ACTIVE', operation),
        spaces: await changeSpaceStates(tx, spaces, 'ACTIVE', operation)
      };
      await this.gate.actor(tx, request, initial, true, true);
      verifyConfirmation(input.token, scope, digest, this.auth.security, Date.now(), 'activation');
      return { affected };
    }));
  }
}
