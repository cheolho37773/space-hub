import 'reflect-metadata';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadTargetEnv, targetOf } from './settings.mjs';
import { loadPhotoSettings } from './photo-settings.mjs';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';
const [command, target, confirm] = process.argv.slice(2);
let client, prisma, storage;
try {
  targetOf(target);
  if (!['status', 'run', 'retry-failed'].includes(command) || (command === 'retry-failed' ? confirm !== '--confirm' : confirm !== undefined)) throw new Error();
  const config = loadPhotoSettings(target);
  client = createTargetClient('app', target);
  await client.connect();
  const identity = (await client.query("SELECT current_database() AS db,current_user AS role")).rows[0];
  if (identity.db !== `space_hub_${target}` || identity.role !== 'space_hub_app') throw new Error();
  if (command === 'retry-failed') await client.query("UPDATE app.photo_storage_objects SET state='DELETE_PENDING',attempts=0,\"retryAt\"=clock_timestamp(),\"lastErrorCode\"=NULL WHERE state='DELETE_FAILED'");
  if (command !== 'status') {
    prisma = new PrismaService(readRuntimeConfig(loadTargetEnv('app', target)));
    storage = new PhotoStorageService(prisma, config);
    await storage.cleanupBatch();
  }
  const states = (await client.query('SELECT state,count(*)::int AS count FROM app.photo_storage_objects GROUP BY state ORDER BY state')).rows;
  console.log(JSON.stringify({ event: 'PHOTO_CLEANUP_STATUS', target, states }));
} catch {
  console.error(JSON.stringify({ event: 'PHOTO_CLEANUP_COMMAND_FAILED', code: 'PHOTO_STORAGE_UNAVAILABLE' }));
  process.exitCode = 1;
} finally {
  await storage?.onApplicationShutdown();
  await prisma?.$disconnect();
  await client?.end();
}
