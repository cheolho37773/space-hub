import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';
import { loadTargetEnv } from './settings.mjs';
import { loadPhotoSettings } from './photo-settings.mjs';
const [id, mode] = process.argv.slice(2);
let db, activeTx;
const send = value => process.send?.({ ...value, at: new Date().toISOString() });
try {
  if (!/^[0-9a-f-]{36}$/.test(id ?? '') || !['open-clean', 'open-crash', 'write-delay'].includes(mode)) throw new Error();
  db = new PrismaService(readRuntimeConfig(loadTargetEnv('app', 'test')));
  const originalTransaction = db.$transaction.bind(db);
  db.$transaction = (callback, ...args) => originalTransaction(async tx => {
    activeTx = tx;
    return callback(tx);
  }, ...args).catch(error => {
    send({ event: 'DB_TX_FAILED', code: /^[A-Z0-9_]{1,30}$/.test(error.code ?? '') ? error.code : 'DRIVER_ERROR' });
    throw error;
  });
  const storage = new PhotoStorageService(db, loadPhotoSettings('test'));
  let resume;
  const wait = new Promise(resolve => { resume = resolve; });
  process.on('message', message => { if (message === 'release') resume(); });
  const verifyExpired = async () => {
    try {
      await activeTx.$queryRaw`SELECT 1`;
      send({ event: 'TX_PROBE', code: 'UNEXPECTED_OPEN' });
    } catch (error) {
      send({ event: 'TX_PROBE', code: /^[A-Z0-9_]{1,30}$/.test(error.code ?? '') ? error.code : 'DRIVER_ERROR' });
    }
  };
  const originalOpen = storage.openTemporary.bind(storage);
  storage.openTemporary = async path => {
    if (mode !== 'write-delay') {
      send({ event: 'OPEN_WAITING' });
      await wait;
      await verifyExpired();
    }
    const handle = await originalOpen(path);
    if (mode === 'open-crash') {
      process.send?.({ event: 'LATE_CREATED', at: new Date().toISOString() }, () => process.exit(74));
      await new Promise(() => { });
    }
    if (mode !== 'write-delay') return handle;
    return {
      writeFile: async data => {
        const digest = createHash('sha256').update(data).digest('hex');
        send({ event: 'WRITE_WAITING' });
        await wait;
        await verifyExpired();
        send({ event: 'CIPHER_OWNERSHIP', intact: digest === createHash('sha256').update(data).digest('hex') });
        await handle.writeFile(data);
      },
      sync: handle.sync.bind(handle), close: handle.close.bind(handle)
    };
  };
  try {
    await storage.write(id, Buffer.from('synthetic transformed bytes for late IO'));
    send({ event: 'WRITE_RESULT', code: 'UNEXPECTED_SUCCESS' });
  } catch (error) {
    send({ event: 'WRITE_RESULT', code: error.code === 'PHOTO_STORAGE_UNAVAILABLE' ? error.code : 'UNEXPECTED_ERROR' });
  }
} catch {
  send({ event: 'CHILD_SETUP_FAILED' });
  process.exitCode = 1;
} finally {
  await db?.$disconnect();
  process.disconnect?.();
}
