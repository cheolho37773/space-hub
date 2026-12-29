import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma, type SpacePhoto, type Space } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from './building.service.js';
import { PhotoProcessor, PhotoWork, type PhotoUpload } from './photo-image.js';
import { PhotoStorageService, settledPhotoTransaction } from './photo-storage.service.js';

type Tx = Prisma.TransactionClient;
export type PhotoScope = { buildingId: string; floorId: string; spaceId: string };
export type PhotoRequest = Request & { photoActor?: Actor; photoDeadline?: number; photoWork?: PhotoWork; file?: PhotoUpload };

export function photoScope(values: Record<string, string | string[]>): PhotoScope {
  return { buildingId: reviewUuid(values.buildingId), floorId: reviewUuid(values.floorId), spaceId: reviewUuid(values.spaceId) };
}

export function photoVersion(value: unknown, multipart = false): number {
  if (multipart && typeof value === 'string' && /^[1-9][0-9]{0,15}$/.test(value)) value = Number(value);
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new AuthError('VALIDATION_FAILED', 400);
  return value;
}

export function photoOrder(value: unknown): { expectedVersion: number; photoIds: string[] } {
  const input = reviewObject(value, ['expectedVersion', 'photoIds']);
  if (!Array.isArray(input.photoIds) || input.photoIds.length > 5) throw new AuthError('VALIDATION_FAILED', 400);
  const photoIds = input.photoIds.map(reviewUuid);
  if (new Set(photoIds).size !== photoIds.length) throw new AuthError('VALIDATION_FAILED', 400);
  return { expectedVersion: photoVersion(input.expectedVersion), photoIds };
}

@Injectable()
export class PhotoService {
  readonly processor = new PhotoProcessor();

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PhotoStorageService) private readonly storage: PhotoStorageService
  ) { }

  private deadline(request: PhotoRequest): void {
    request.photoWork?.check();
    if (request.photoDeadline !== undefined && Date.now() >= request.photoDeadline) throw new AuthError('PHOTO_INPUT_INVALID', 400);
  }

  private async context(tx: Tx, request: PhotoRequest, initial: Actor, scope: PhotoScope, admin: boolean, write: boolean, active: boolean): Promise<Space> {
    this.storage.requireReady();
    await this.gate.actor(tx, request, initial, admin, write);
    const building = (await tx.$queryRaw<{ status: string }[]>(Prisma.sql`
      SELECT status FROM app.buildings WHERE id=${scope.buildingId}::uuid ${write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`))[0];
    if (!building || !admin && building.status !== 'ACTIVE') throw new AuthError('BUILDING_NOT_FOUND', 404);
    const floor = (await tx.$queryRaw<{ status: string }[]>(Prisma.sql`
      SELECT status FROM app.floors WHERE id=${scope.floorId}::uuid AND "buildingId"=${scope.buildingId}::uuid
      ${write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`))[0];
    if (!floor || !admin && floor.status !== 'ACTIVE') throw new AuthError('FLOOR_NOT_FOUND', 404);
    await tx.$queryRaw(Prisma.sql`SELECT id FROM app.spaces WHERE id=${scope.spaceId}::uuid AND "floorId"=${scope.floorId}::uuid
      ${write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`);
    await this.gate.actor(tx, request, initial, admin, write);
    this.deadline(request);
    const space = await tx.space.findFirst({ where: { id: scope.spaceId, floorId: scope.floorId } });
    if (!space || !admin && space.status !== 'ACTIVE') throw new AuthError('SPACE_NOT_FOUND', 404);
    if (active && building.status !== 'ACTIVE') throw new AuthError('BUILDING_STATE_CONFLICT', 409);
    if (active && floor.status !== 'ACTIVE') throw new AuthError('FLOOR_STATE_CONFLICT', 409);
    if (active && space.status !== 'ACTIVE') throw new AuthError('SPACE_STATE_CONFLICT', 409);
    return space;
  }

  async prepareUpload(request: PhotoRequest, scope: PhotoScope): Promise<void> {
    request.photoDeadline = Date.now() + 30_000;
    const initial = await this.gate.initial(request, true, true);
    await this.gate.safe(() => this.db.$transaction(tx => this.context(tx, request, initial, scope, true, true, true)));
    this.storage.requireReady();
    request.photoActor = initial;
    request.photoWork = new PhotoWork(request.photoDeadline, this.processor.acquire());
  }

  private dto(row: SpacePhoto, scope: PhotoScope, admin: boolean) {
    return {
      id: row.id, position: row.position, width: row.width, height: row.height, byteSize: row.byteSize,
      contentUrl: `/api/${admin ? 'admin/' : ''}buildings/${scope.buildingId}/floors/${scope.floorId}/spaces/${scope.spaceId}/photos/${row.id}/content`
    };
  }

  private photos(tx: Tx, spaceId: string): Promise<SpacePhoto[]> {
    return tx.spacePhoto.findMany({ where: { spaceId }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
  }

  async list(request: PhotoRequest, scope: PhotoScope, admin: boolean) {
    const initial = await this.gate.initial(request, admin, false);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      const space = await this.context(tx, request, initial, scope, admin, false, false);
      const photos = (await this.photos(tx, space.id)).map(row => this.dto(row, scope, admin));
      await this.gate.actor(tx, request, initial, admin, false);
      return admin ? { photos, spaceVersion: space.version } : { photos };
    }));
  }

  async content(request: PhotoRequest, scope: PhotoScope, photoValue: unknown, admin: boolean): Promise<Buffer> {
    const initial = await this.gate.initial(request, admin, false), id = reviewUuid(photoValue);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.context(tx, request, initial, scope, admin, false, false);
      const photo = await tx.spacePhoto.findFirst({ where: { id, spaceId: scope.spaceId }, include: { storageObject: true } });
      if (!photo) throw new AuthError('PHOTO_NOT_FOUND', 404);
      if (photo.storageObject.state !== 'ATTACHED') throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
      const data = await this.storage.read(photo.storageObject);
      try {
        await this.gate.actor(tx, request, initial, admin, false);
        const current = await tx.spacePhoto.findFirst({ where: { id, spaceId: scope.spaceId, storageObjectId: photo.storageObjectId } });
        if (!current) throw new AuthError('PHOTO_NOT_FOUND', 404);
        if (data.length !== photo.byteSize) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
        return data;
      } catch (error) {
        data.fill(0);
        throw error;
      }
    }, { timeout: 5000 }));
  }

  private expect(space: Space, version: number): void {
    if (space.version !== version) throw new AuthError('SPACE_VERSION_CONFLICT', 409);
  }

  private async changed(tx: Tx, request: PhotoRequest, initial: Actor, space: Space, ids: string[]): Promise<number> {
    const row = await tx.space.update({ where: { id: space.id }, data: { photoSet: ids.join(',') }, select: { version: true } });
    if (row.version !== space.version + 1) throw new AuthError('SERVICE_NOT_READY', 503);
    const actor = await this.gate.actor(tx, request, initial, true, true);
    this.deadline(request);
    await tx.spaceEvent.create({
      data: { spaceId: space.id, actorUserId: actor.id, action: 'UPDATED', previousVersion: space.version,
        nextVersion: row.version, changedFields: ['photos'] }, select: { id: true }
    });
    await this.gate.actor(tx, request, initial, true, true);
    this.deadline(request);
    return row.version;
  }

  upload(request: PhotoRequest, scope: PhotoScope) {
    request.photoWork?.claim(request.file);
    return this.uploadOwned(request, scope).finally(() => {
      if (request.photoWork) request.photoWork.finish(request.file);
      else request.file?.buffer.fill(0);
    });
  }

  private async uploadOwned(request: PhotoRequest, scope: PhotoScope) {
    const initial = request.photoActor;
    if (!initial) throw new AuthError('FORBIDDEN', 403);
    if (!request.file || !request.body || typeof request.body !== 'object'
      || Object.keys(request.body).length !== 1 || typeof request.body.expectedVersion !== 'string') {
      throw new AuthError('PHOTO_INPUT_INVALID', 400);
    }
    const version = photoVersion(request.body.expectedVersion, true);
    await this.gate.safe(() => this.db.$transaction(async tx => {
      const space = await this.context(tx, request, initial, scope, true, true, true);
      this.expect(space, version);
      if (await tx.spacePhoto.count({ where: { spaceId: space.id } }) >= 5) throw new AuthError('PHOTO_LIMIT_REACHED', 409);
    }));
    let encoded: Awaited<ReturnType<PhotoProcessor['encode']>> | undefined;
    try {
      const staged = await this.storage.stage();
      this.deadline(request);
      encoded = await this.processor.encode(request.file, request.photoWork);
      this.deadline(request);
      await this.storage.write(staged.id, encoded.buffer, request.photoWork);
      this.deadline(request);
      return await this.gate.safe(() => settledPhotoTransaction(this.db, async tx => {
        const space = await this.context(tx, request, initial, scope, true, true, true);
        this.expect(space, version);
        const photos = await this.photos(tx, space.id);
        if (photos.length >= 5) throw new AuthError('PHOTO_LIMIT_REACHED', 409);
        const journal = await this.storage.locked(tx, staged.id);
        this.storage.validStage(journal);
        const verified = await this.storage.read(journal);
        verified.fill(0);
        await this.gate.actor(tx, request, initial, true, true);
        this.deadline(request);
        this.storage.validStage(journal);
        const photo = await tx.spacePhoto.create({
          data: { id: randomUUID(), spaceId: space.id, storageObjectId: staged.id, position: photos.length,
            width: encoded!.width, height: encoded!.height, byteSize: encoded!.byteSize }
        });
        const spaceVersion = await this.changed(tx, request, initial, space, [...photos.map(row => row.id), photo.id]);
        await tx.photoStorageObject.update({ where: { id: staged.id }, data: { state: 'ATTACHED' } });
        await this.gate.actor(tx, request, initial, true, true);
        this.storage.validStage(journal);
        this.deadline(request);
        return { photo: this.dto(photo, scope, true), spaceVersion };
      }, { timeout: 5000 }));
    } finally {
      encoded?.buffer.fill(0);
    }
  }

  async reorder(request: PhotoRequest, scope: PhotoScope, value: unknown) {
    const initial = await this.gate.initial(request, true, true), input = photoOrder(value);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      const space = await this.context(tx, request, initial, scope, true, true, true);
      this.expect(space, input.expectedVersion);
      const photos = await this.photos(tx, space.id);
      if (photos.length !== input.photoIds.length || input.photoIds.some(id => !photos.some(photo => photo.id === id))) throw new AuthError('VALIDATION_FAILED', 400);
      if (photos.every((photo, index) => photo.id === input.photoIds[index])) {
        await this.gate.actor(tx, request, initial, true, true);
        return { photos: photos.map(row => this.dto(row, scope, true)), spaceVersion: space.version };
      }
      for (const [position, id] of input.photoIds.entries()) await tx.spacePhoto.update({ where: { id }, data: { position } });
      const spaceVersion = await this.changed(tx, request, initial, space, input.photoIds);
      const ordered = await this.photos(tx, space.id);
      await this.gate.actor(tx, request, initial, true, true);
      return { photos: ordered.map(row => this.dto(row, scope, true)), spaceVersion };
    }));
  }

  async remove(request: PhotoRequest, scope: PhotoScope, photoValue: unknown, value: unknown) {
    const initial = await this.gate.initial(request, true, true), id = reviewUuid(photoValue);
    const input = reviewObject(value, ['expectedVersion']), version = photoVersion(input.expectedVersion);
    const result = await this.gate.safe(() => this.db.$transaction(async tx => {
      const space = await this.context(tx, request, initial, scope, true, true, false);
      this.expect(space, version);
      const photos = await this.photos(tx, space.id);
      const selected = photos.find(row => row.id === id);
      if (!selected) throw new AuthError('PHOTO_NOT_FOUND', 404);
      await this.storage.locked(tx, selected.storageObjectId);
      await this.gate.actor(tx, request, initial, true, true);
      await tx.spacePhoto.delete({ where: { id } });
      const remaining = photos.filter(row => row.id !== id);
      for (const [position, row] of remaining.entries()) await tx.spacePhoto.update({ where: { id: row.id }, data: { position } });
      return { spaceVersion: await this.changed(tx, request, initial, space, remaining.map(row => row.id)) };
    }));
    await this.storage.cleanupBatch();
    return result;
  }
}
