import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { constants, type Dir } from 'node:fs';
import { link, lstat, open, opendir, realpath, unlink, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Inject, Injectable, type OnModuleInit, type OnApplicationShutdown } from '@nestjs/common';
import type { PhotoStorageObject, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { PhotoWork } from './photo-image.js';
import { AuthError } from '../auth/auth-security.js';

export const PHOTO_CONFIG = Symbol('PHOTO_CONFIG');
export type FilePhotoConfig = Readonly<{
  enabled: true; target: 'dev' | 'test'; root: string; keyId: string; encryptionKey: string
}>;
export type S3Credentials = Readonly<{ accessKeyId: string; secretAccessKey: string }>;
export type S3PhotoConfig = Readonly<{
  enabled: true; target: 'prod'; keyId: string; encryptionKey: string; readKeys: Readonly<Record<string, string>>;
  s3: Readonly<{ endpoint: string; region: string; bucket: string; writer: S3Credentials; reader: S3Credentials }>
}>;
export type ReadyPhotoConfig = FilePhotoConfig | S3PhotoConfig;
export type PhotoConfig = Readonly<{ enabled: false }> | ReadyPhotoConfig;
export const DISABLED_PHOTOS: PhotoConfig = Object.freeze({ enabled: false });
type Tx = Prisma.TransactionClient;
export async function settledPhotoTransaction<T>(
  db: PrismaService,
  callback: (tx: Tx) => Promise<T>,
  options: { timeout: number },
  failed?: () => void
): Promise<T> {
  let actual: Promise<T> | undefined;
  try {
    return await db.$transaction(tx => {
      actual = callback(tx);
      return actual;
    }, options);
  } catch (error) {
    failed?.();
    throw error;
  } finally {
    // Interactive transaction timeout does not settle a callback's FS/native awaits.
    if (actual) await actual.catch(() => { });
  }
}

const delays = [0, 10_000, 60_000, 300_000, 1_800_000];

// The active key seals new photos; rows written under an older key id are opened with a read-only key.
function photoKey(config: ReadyPhotoConfig, keyId: string): Buffer {
  if (keyId === config.keyId) return Buffer.from(config.encryptionKey, 'base64url');
  const other = 'readKeys' in config && Object.hasOwn(config.readKeys, keyId) ? config.readKeys[keyId] : undefined;
  if (!other) throw new Error('PHOTO_KEY_UNKNOWN');
  return Buffer.from(other, 'base64url');
}

export function sealPhoto(config: ReadyPhotoConfig, id: string, data: Buffer): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', photoKey(config, config.keyId), nonce);
  cipher.setAAD(Buffer.from(JSON.stringify(['space-photo-v1', config.target, config.keyId, id])));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
}

export function unsealPhoto(config: ReadyPhotoConfig, id: string, data: Buffer, keyId: string = config.keyId): Buffer {
  const cipher = createDecipheriv('aes-256-gcm', photoKey(config, keyId), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(JSON.stringify(['space-photo-v1', config.target, keyId, id])));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
}

@Injectable()
export class PhotoStorageService implements OnModuleInit, OnApplicationShutdown {
  protected timer?: ReturnType<typeof setInterval>;
  protected running = false;
  protected stopping = false;
  protected unavailableFailures = 0;
  protected work?: Promise<void>;
  private orphanDirectory?: Dir;

  constructor(
    @Inject(PrismaService) protected readonly db: PrismaService,
    @Inject(PHOTO_CONFIG) readonly config: PhotoConfig
  ) { }

  requireReady(): ReadyPhotoConfig {
    if (!this.config.enabled || this.unavailableFailures >= 5) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    return this.config;
  }

  private async root(): Promise<string> {
    const config = this.requireReady();
    if (!('root' in config)) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    for (const path of [dirname(dirname(config.root)), dirname(config.root), config.root]) {
      const stat = await lstat(path);
      if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o700 || await realpath(path) !== path) {
        throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
      }
    }
    return config.root;
  }

  private async path(id: string, temporary = false): Promise<string> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    }
    return join(await this.root(), id + (temporary ? '.tmp' : '.enc'));
  }

  async stage(): Promise<PhotoStorageObject> {
    try {
      const config = this.requireReady();
      await this.root();
      return await this.db.photoStorageObject.create({
        data: { id: randomUUID(), keyId: config.keyId, leaseUntil: new Date(Date.now() + 300_000) }
      });
    } catch {
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    }
  }

  async locked(tx: Tx, id: string): Promise<PhotoStorageObject | null> {
    const rows = await tx.$queryRaw<PhotoStorageObject[]>`SELECT * FROM app.photo_storage_objects WHERE id=${id}::uuid FOR UPDATE`;
    return rows[0] ?? null;
  }

  validStage(row: PhotoStorageObject | null): asserts row is PhotoStorageObject {
    if (!row || row.state !== 'STAGED' || row.leaseUntil.getTime() <= Date.now() || row.keyId !== this.requireReady().keyId) {
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    }
  }

  protected openTemporary(path: string): Promise<FileHandle> {
    return open(path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  }

  private async cleanupUnattached(id: string, files: { temporary: boolean; final: boolean }, existing?: Tx): Promise<void> {
    const remove = async (tx: Tx) => {
      const row = await this.locked(tx, id);
      if (row && row.state !== 'STAGED') return;
      if (await tx.spacePhoto.count({ where: { storageObjectId: id } })) return;
      if (files.temporary && files.final) await this.removePublicationPair(id);
      else if (files.temporary) await this.removeFile(id, true);
      else if (files.final) await this.removeFile(id, false);
    };
    try {
      if (existing) {
        try { await remove(existing); return; } catch { /* A timed-out transaction cannot perform its own cleanup. */ }
      }
      await this.db.$transaction(remove, { timeout: 5000 });
    } catch {
      console.error(JSON.stringify({ event: 'PHOTO_WRITE_CLEANUP_PENDING', code: 'PHOTO_STORAGE_UNAVAILABLE' }));
    }
  }

  async write(id: string, plaintext: Buffer, work?: PhotoWork): Promise<void> {
    work?.check();
    const encrypted = sealPhoto(this.requireReady(), id, plaintext);
    const deadline = Date.now() + 5000;
    let invalidated = false;
    let entered = false;
    const files = { temporary: false, final: false };
    const check = (row?: PhotoStorageObject) => {
      work?.check();
      if (invalidated || Date.now() >= deadline) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
      if (row) this.validStage(row);
    };
    try {
      await settledPhotoTransaction(this.db, async tx => {
        entered = true;
        let completed = false;
        try {
          check();
          const row = await this.locked(tx, id);
          this.validStage(row);
          check(row);
          if (row.cipherSha256 !== null) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
          const temporary = await this.path(id, true);
          check(row);
          const final = await this.path(id);
          check(row);
          const file = await this.openTemporary(temporary);
          files.temporary = true;
          try {
            check(row);
            await file.writeFile(encrypted);
            check(row);
            await file.sync();
            check(row);
          } finally {
            await file.close();
          }
          check(row);
          await link(temporary, final);
          files.final = true;
          check(row);
          await unlink(temporary);
          check(row);
          await tx.photoStorageObject.update({
            where: { id }, data: { cipherSha256: createHash('sha256').update(encrypted).digest('hex'), cipherByteSize: encrypted.length }
          });
          check(row);
          completed = true;
        } finally {
          // This finally belongs to the actual callback, including late open/write completion.
          encrypted.fill(0);
          if (!completed && files.temporary) await this.cleanupUnattached(id, files, tx);
        }
      }, { timeout: 5000 }, () => { invalidated = true; });
    } catch (error) {
      if (files.temporary) await this.cleanupUnattached(id, files);
      if (error instanceof AuthError && error.code === 'PHOTO_INPUT_INVALID') throw error;
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    } finally {
      if (!entered) encrypted.fill(0);
    }
  }

  async read(row: PhotoStorageObject): Promise<Buffer> {
    try {
      if (!row.cipherSha256 || !row.cipherByteSize || row.keyId !== this.requireReady().keyId) throw new Error();
      const file = await open(await this.path(row.id), constants.O_RDONLY | constants.O_NOFOLLOW);
      let data: Buffer;
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600
          || stat.size !== row.cipherByteSize || stat.size > 5_000_028) throw new Error();
        data = await file.readFile();
      } finally {
        await file.close();
      }
      if (createHash('sha256').update(data).digest('hex') !== row.cipherSha256) throw new Error();
      return unsealPhoto(this.requireReady(), row.id, data);
    } catch {
      throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    }
  }

  private async removePublicationPair(id: string): Promise<void> {
    const temporary = await this.path(id, true), final = await this.path(id);
    const inspect = async (path: string) => lstat(path).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    });
    const [a, b] = await Promise.all([inspect(temporary), inspect(final)]);
    if (a && b && a.isFile() && b.isFile() && !a.isSymbolicLink() && !b.isSymbolicLink()
      && a.dev === b.dev && a.ino === b.ino && a.nlink === 2 && b.nlink === 2
      && (a.mode & 0o777) === 0o600 && (b.mode & 0o777) === 0o600) await unlink(temporary);
    await this.removeFile(id, true);
    await this.removeFile(id, false);
  }

  private async removeFile(id: string, temporary: boolean): Promise<void> {
    const path = await this.path(id, temporary);
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600) throw new Error();
      const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const current = await handle.stat();
        if (current.ino !== stat.ino || current.dev !== stat.dev || current.nlink !== 1
          || !current.isFile() || (current.mode & 0o777) !== 0o600) throw new Error();
      } finally {
        await handle.close();
      }
      const current = await lstat(path);
      if (current.ino !== stat.ino || current.dev !== stat.dev || current.nlink !== 1
        || current.isSymbolicLink() || (current.mode & 0o777) !== 0o600) throw new Error();
      await unlink(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private async scanOrphans(): Promise<void> {
    const root = await this.root();
    this.orphanDirectory ??= await opendir(root);
    let removed = 0;
    for (let visited = 0; visited < 10; visited++) {
      const entry = await this.orphanDirectory.read();
      if (!entry) {
        await this.orphanDirectory.close();
        this.orphanDirectory = undefined;
        break;
      }
      const match = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(tmp|enc)$/.exec(entry.name);
      if (!match || !entry.isFile() || entry.isSymbolicLink()) continue;
      const id = match[1]!, temporary = match[2] === 'tmp';
      const path = await this.path(id, temporary);
      const stat = await lstat(path).catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      });
      if (!stat || !stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600
        || ![1, 2].includes(stat.nlink) || removed + stat.nlink > 10) continue;
      const count = await this.db.$transaction(async tx => {
        if (await this.locked(tx, id)) return 0;
        if (await tx.spacePhoto.count({ where: { storageObjectId: id } })) return 0;
        if (stat.nlink === 2) {
          const other = await lstat(await this.path(id, !temporary)).catch(error => {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
            throw error;
          });
          if (!other || !other.isFile() || other.isSymbolicLink() || other.ino !== stat.ino
            || other.dev !== stat.dev || other.nlink !== 2 || (other.mode & 0o777) !== 0o600) return 0;
          await this.removePublicationPair(id);
          return 2;
        }
        await this.removeFile(id, temporary);
        return 1;
      }, { timeout: 5000 });
      removed += count;
    }
  }

  async cleanupBatch(): Promise<void> {
    if (!this.config.enabled || this.running || this.stopping || this.unavailableFailures >= 5) return;
    this.running = true;
    try {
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
            await this.removePublicationPair(row.id);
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
            console.error(JSON.stringify({ event: 'PHOTO_CLEANUP_FAILED', code: 'FILE_CLEANUP_FAILED', attempts, terminal: attempts === 5 }));
          }
          return true;
        }, { timeout: 5000 });
        if (!found) break;
      }
      await this.scanOrphans();
      this.unavailableFailures = 0;
    } catch {
      this.unavailableFailures++;
      if (this.unavailableFailures >= 5 && this.timer) clearInterval(this.timer);
      console.error(JSON.stringify({ event: 'PHOTO_CLEANUP_UNAVAILABLE', code: 'PHOTO_STORAGE_UNAVAILABLE', attempts: this.unavailableFailures, terminal: this.unavailableFailures >= 5 }));
    } finally {
      this.running = false;
    }
  }

  onModuleInit(): void {
    if (!this.config.enabled) return;
    const tick = () => { if (!this.running) this.work = this.cleanupBatch(); };
    this.timer = setInterval(tick, 1000);
    this.timer.unref();
    tick();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.work;
    if (this.orphanDirectory) {
      await this.orphanDirectory.close();
      this.orphanDirectory = undefined;
    }
  }
}
