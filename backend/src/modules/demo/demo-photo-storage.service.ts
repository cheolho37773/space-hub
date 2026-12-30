import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { PhotoStorageObject } from '../../generated/prisma/client.js';
import { AuthError } from '../auth/auth-security.js';
import { DISABLED_PHOTOS, PhotoStorageService, type ReadyPhotoConfig } from '../buildings/photo-storage.service.js';
import { samplePhoto } from './demo-photos.js';

// Demo profile: photos are the bundled drawings, read-only. No bucket, key or file is ever touched.
export class DemoPhotoStorageService extends PhotoStorageService {
  constructor(db: PrismaService) {
    super(db, DISABLED_PHOTOS);
  }

  // Callers use this only as a readiness check; every method that would use the settings is replaced below.
  override requireReady(): ReadyPhotoConfig {
    return DISABLED_PHOTOS as unknown as ReadyPhotoConfig;
  }

  override async read(row: PhotoStorageObject): Promise<Buffer> {
    const image = await samplePhoto(row.id).catch(() => null);
    if (!image) throw new AuthError('PHOTO_STORAGE_UNAVAILABLE', 503);
    return image;
  }

  override async stage(): Promise<PhotoStorageObject> { throw new AuthError('DEMO_DISABLED', 403); }
  override async write(): Promise<void> { throw new AuthError('DEMO_DISABLED', 403); }
  override async cleanupBatch(): Promise<void> { /* the hourly reset removes the rows */ }
  override onModuleInit(): void { /* no cleanup timer */ }
}
