import { createHash, randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client
} from '@aws-sdk/client-s3';
import type { PhotoStorageObject } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from '../auth/auth-security.js';
import type { PhotoWork } from './photo-image.js';
import {
  PhotoStorageService, sealPhoto, unsealPhoto, type S3PhotoConfig
} from './photo-storage.service.js';

// Object store boundary: every call is one request, no automatic retry. Tests replace it with a fake.
export type StoredObject = Readonly<{ key: string; lastModified: Date }>;
export interface PhotoObjectStore {
  put(key: string, body: Buffer, signal: AbortSignal): Promise<void>;
  get(key: string, signal: AbortSignal): Promise<Buffer>;
  delete(key: string, signal: AbortSignal): Promise<void>;
  list(prefix: string, token: string | undefined, max: number, signal: AbortSignal): Promise<{ items: StoredObject[]; next?: string }>;
}

const MAX_OBJECT = 5_000_028;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const OBJECT_KEY = new RegExp(`^photos/(${UUID})$`);
const ID_PATTERN = new RegExp(`^${UUID}$`);
const delays = [0, 10_000, 60_000, 300_000, 1_800_000];

export const PUT_TIMEOUT = 10_000;
const READ_TIMEOUT = 3_000;
const DELETE_TIMEOUT = 3_000;
const LIST_TIMEOUT = 5_000;
// A late PUT can land up to PUT_TIMEOUT after it was sent; the lease must outlast that before cleanup may delete.
const LEASE_MARGIN = 30_000;
const ORPHAN_AGE = 600_000;

export class S3PhotoObjectStore implements PhotoObjectStore {
  private readonly writer: S3Client;
  private readonly reader: S3Client;

  constructor(private readonly config: S3PhotoConfig['s3']) {
    const common = {
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      maxAttempts: 1,
      requestChecksumCalculation: 'WHEN_REQUIRED' as const,
      responseChecksumValidation: 'WHEN_REQUIRED' as const
    };
    // The SDK writes onto the credentials object, and the production settings are frozen: hand it copies.
    this.writer = new S3Client({ ...common, credentials: { ...config.writer } });
    this.reader = new S3Client({ ...common, credentials: { ...config.reader } });
  }

  async put(key: string, body: Buffer, signal: AbortSignal): Promise<void> {
    await this.writer.send(new PutObjectCommand({
      Bucket: this.config.bucket, Key: key, Body: body, ContentLength: body.length, ContentType: 'application/octet-stream'
    }), { abortSignal: signal });
  }

  async get(key: string, signal: AbortSignal): Promise<Buffer> {
    const result = await this.reader.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }), { abortSignal: signal });
    if (!result.Body || (result.ContentLength ?? 0) > MAX_OBJECT) throw new Error('OBJECT_INVALID');
    const bytes = await result.Body.transformToByteArray();
    if (bytes.length > MAX_OBJECT) throw new Error('OBJECT_INVALID');
    return Buffer.from(bytes);
  }

  async delete(key: string, signal: AbortSignal): Promise<void> {
    await this.writer.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }), { abortSignal: signal });
  }

  async list(prefix: string, token: string | undefined, max: number, signal: AbortSignal) {
    const result = await this.writer.send(new ListObjectsV2Command({
      Bucket: this.config.bucket, Prefix: prefix, MaxKeys: max, ContinuationToken: token
    }), { abortSignal: signal });
    return {
      items: (result.Contents ?? []).flatMap(item => item.Key && item.LastModified ? [{ key: item.Key, lastModified: item.LastModified }] : []),
      next: result.IsTruncated ? result.NextContinuationToken : undefined
    };
  }
}

export class S3PhotoStorageService extends PhotoStorageService {
  private scanToken?: string;
  private scanNextAt = 0;
  private scanActive = false;
  private failedRetryAt = 0;
  private probeAt = 0;

  constructor(db: PrismaService, private readonly s3: S3PhotoConfig, private readonly store: PhotoObjectStore) {
    super(db, s3);
  }

  private objectKey(id: string): string {
    if (!ID_PATTERN.test(id)) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    return `photos/${id}`;
  }

  private log(event: string, code: string, id?: string): void {
    console.error(JSON.stringify({ event, code, ...(id ? { objectId: id } : {}) }));
  }

  override async stage(): Promise<PhotoStorageObject> {
    try {
      const config = this.requireReady();
      return await this.db.photoStorageObject.create({
        data: { id: randomUUID(), keyId: config.keyId, leaseUntil: new Date(Date.now() + 300_000) }
      });
    } catch {
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    }
  }

  // One PUT per object id: the attempt is committed before sending and never repeated for the same id.
  override async write(id: string, plaintext: Buffer, work?: PhotoWork): Promise<void> {
    work?.check();
    const key = this.objectKey(id);
    const encrypted = sealPhoto(this.requireReady(), id, plaintext);
    const sha256 = createHash('sha256').update(encrypted).digest('hex');
    let sent: 'no' | 'maybe' | 'yes' = 'no';
    try {
      await this.markPublishStarted(id);
      sent = 'maybe';
      await this.store.put(key, encrypted, AbortSignal.timeout(PUT_TIMEOUT));
      sent = 'yes';
      await this.recordPublished(id, sha256, encrypted.length);
    } catch (error) {
      if (sent === 'yes') await this.compensate(id);
      else if (sent === 'maybe') this.log('PHOTO_PUT_UNCERTAIN', 'PHOTO_STORAGE_UNAVAILABLE', id);
      if (error instanceof AuthError && error.code === 'PHOTO_INPUT_INVALID') throw error;
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    } finally {
      // A timed-out PUT may still be reading the buffer; it is discarded rather than overwritten.
      if (sent !== 'maybe') encrypted.fill(0);
    }
  }

  private async markPublishStarted(id: string): Promise<void> {
    await this.db.$transaction(async tx => {
      const row = await this.locked(tx, id);
      this.validStage(row);
      if (row.cipherSha256 !== null || row.publishStartedAt !== null
        || row.leaseUntil.getTime() - Date.now() < LEASE_MARGIN) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
      await tx.photoStorageObject.update({ where: { id }, data: { publishStartedAt: new Date() } });
    }, { timeout: 5000 });
  }

  private async recordPublished(id: string, cipherSha256: string, cipherByteSize: number): Promise<void> {
    await this.db.$transaction(async tx => {
      const row = await this.locked(tx, id);
      this.validStage(row);
      if (row.cipherSha256 !== null || row.publishStartedAt === null) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
      await tx.photoStorageObject.update({ where: { id }, data: { cipherSha256, cipherByteSize } });
    }, { timeout: 5000 });
  }

  // The PUT succeeded but the record did not: remove the object unless the record turns out to exist.
  private async compensate(id: string): Promise<void> {
    try {
      await this.db.$transaction(async tx => {
        const row = await this.locked(tx, id);
        if (row?.cipherSha256) return;
        await this.store.delete(this.objectKey(id), AbortSignal.timeout(DELETE_TIMEOUT));
      }, { timeout: 5000 });
    } catch {
      this.log('PHOTO_COMPENSATION_PENDING', 'PHOTO_STORAGE_UNAVAILABLE', id);
    }
  }

  override async read(row: PhotoStorageObject): Promise<Buffer> {
    try {
      const config = this.requireReady();
      if (!row.cipherSha256 || !row.cipherByteSize) throw new Error();
      const data = await this.store.get(this.objectKey(row.id), AbortSignal.timeout(READ_TIMEOUT));
      if (data.length !== row.cipherByteSize || data.length > MAX_OBJECT
        || createHash('sha256').update(data).digest('hex') !== row.cipherSha256) throw new Error();
      return unsealPhoto(config, row.id, data, row.keyId);
    } catch {
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    }
  }

  private async deleteObject(row: PhotoStorageObject): Promise<void> {
    // No publish attempt was ever committed, so no object can exist.
    if (row.publishStartedAt === null && row.cipherSha256 === null) return;
    await this.store.delete(this.objectKey(row.id), AbortSignal.timeout(DELETE_TIMEOUT));
  }

  private async journalBatch(): Promise<void> {
    for (let index = 0; index < 10; index++) {
      const found = await this.db.$transaction(async tx => {
        const rows = await tx.$queryRaw<PhotoStorageObject[]>`
          SELECT * FROM app.photo_storage_objects
          WHERE (state='STAGED' AND "leaseUntil"<=clock_timestamp() OR state='DELETE_PENDING')
            AND "retryAt"<=clock_timestamp() AND attempts<5
          ORDER BY "retryAt",id FOR UPDATE SKIP LOCKED LIMIT 1`;
        const row = rows[0];
        if (!row) return false;
        if (await tx.spacePhoto.count({ where: { storageObjectId: row.id } })) throw new Error();
        try {
          await this.deleteObject(row);
          await tx.photoStorageObject.delete({ where: { id: row.id } });
        } catch {
          const attempts = row.attempts + 1;
          await tx.photoStorageObject.update({
            where: { id: row.id },
            data: {
              state: attempts === 5 ? 'DELETE_FAILED' : 'DELETE_PENDING', attempts,
              retryAt: new Date(Date.now() + (delays[attempts] ?? 0)), lastErrorCode: 'FILE_CLEANUP_FAILED'
            }
          });
          this.log('PHOTO_CLEANUP_FAILED', 'FILE_CLEANUP_FAILED', row.id);
        }
        return true;
      }, { timeout: 5000 });
      if (!found) break;
    }
  }

  // DELETE_FAILED rows go back to the normal retry path, ten per hour, once no reference exists.
  private async retryFailed(): Promise<void> {
    await this.db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM app.photo_storage_objects
        WHERE state='DELETE_FAILED' AND "retryAt"<=clock_timestamp()-interval '1 hour'
        ORDER BY "retryAt",id FOR UPDATE SKIP LOCKED LIMIT 10`;
      for (const { id } of rows) {
        if (await tx.spacePhoto.count({ where: { storageObjectId: id } })) continue;
        await tx.photoStorageObject.update({ where: { id }, data: { state: 'DELETE_PENDING', attempts: 0, retryAt: new Date() } });
      }
    }, { timeout: 5000 });
  }

  // One listing page per call. Only objects older than ten minutes with no journal row and no reference are removed.
  private async scanObjectOrphans(): Promise<void> {
    const page = await this.store.list('photos/', this.scanToken, 100, AbortSignal.timeout(LIST_TIMEOUT));
    this.scanToken = page.next;
    this.scanNextAt = Date.now() + (page.next ? 30_000 : ORPHAN_AGE);
    for (const item of page.items) {
      const match = OBJECT_KEY.exec(item.key);
      if (!match || Date.now() - item.lastModified.getTime() < ORPHAN_AGE) continue;
      const id = match[1]!;
      await this.db.$transaction(async tx => {
        if (await this.locked(tx, id)) return;
        if (await tx.spacePhoto.count({ where: { storageObjectId: id } })) return;
        await this.store.delete(item.key, AbortSignal.timeout(DELETE_TIMEOUT));
        this.log('PHOTO_ORPHAN_REMOVED', 'ORPHAN_OBJECT', id);
      }, { timeout: 5000 });
    }
  }

  private async probe(): Promise<void> {
    if (Date.now() < this.probeAt) return;
    this.probeAt = Date.now() + 60_000;
    try {
      await this.store.list('photos/', undefined, 1, AbortSignal.timeout(LIST_TIMEOUT));
      await this.db.photoStorageObject.count({ take: 1 });
      this.unavailableFailures = 0;
      this.log('PHOTO_STORAGE_RECOVERED', 'RECOVERED');
    } catch {
      this.log('PHOTO_STORAGE_PROBE_FAILED', 'PHOTO_STORAGE_UNAVAILABLE');
    }
  }

  override async cleanupBatch(): Promise<void> {
    if (!this.config.enabled || this.running || this.stopping) return;
    this.running = true;
    try {
      if (this.unavailableFailures >= 5) {
        await this.probe();
        return;
      }
      try {
        await this.journalBatch();
        if (Date.now() >= this.failedRetryAt) {
          this.failedRetryAt = Date.now() + 3_600_000;
          await this.retryFailed();
        }
        if (Date.now() >= this.scanNextAt) await this.scanObjectOrphans();
        this.unavailableFailures = 0;
      } catch {
        this.unavailableFailures++;
        this.log('PHOTO_CLEANUP_UNAVAILABLE', 'PHOTO_STORAGE_UNAVAILABLE');
      }
    } finally {
      this.running = false;
    }
  }

  override onModuleInit(): void {
    const tick = () => { if (!this.running) this.work = this.cleanupBatch(); };
    this.timer = setInterval(tick, 5000);
    this.timer.unref();
    tick();
  }

  override async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.work;
  }
}
