import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { PhotoProcessor } from '../dist/src/modules/buildings/photo-image.js';
import { sealPhoto, unsealPhoto, PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';
import { validatePhotoSettings, photoRoot, loadPhotoSettings } from '../scripts/photo-settings.mjs';
import { photoOrder, photoVersion } from '../dist/src/modules/buildings/photo.service.js';

const processor = new PhotoProcessor();
const fixture = format => sharp({ create: { width: 40, height: 20, channels: 3, background: '#336699' } })[format]().toBuffer();
const file = (buffer, format) => ({ buffer, originalname: `synthetic.${format === 'jpeg' ? 'jpg' : format}`, mimetype: `image/${format}`, size: buffer.length });
const code = expected => error => error?.code === expected;

test('F21 settings separate target/root/key, reject overrides, and disabled DI has no work', async () => {
  const key = randomBytes(32).toString('base64url');
  const values = { PHOTO_TARGET: 'test', PHOTO_ROOT: photoRoot('test'), PHOTO_KEY_ID: 'photos-test-v1', PHOTO_ENCRYPTION_KEY: key };
  assert.ok(validatePhotoSettings(values, 'test').enabled);
  for (const candidate of [{ ...values, PHOTO_TARGET: 'dev' }, { ...values, PHOTO_ROOT: '/tmp/public' }, { ...values, unexpected: 'x' }, { ...values, PHOTO_ENCRYPTION_KEY: key + '=' }]) {
    assert.throws(() => validatePhotoSettings(candidate, 'test'));
  }
  assert.throws(() => validatePhotoSettings(values, 'test', { PHOTO_ROOT: '/tmp/public' }));
  assert.ok(loadPhotoSettings('test').enabled);
  const disabled = new PhotoStorageService({}, { enabled: false });
  disabled.onModuleInit();
  await disabled.onApplicationShutdown();
  assert.throws(() => disabled.requireReady(), code('PHOTO_STORAGE_UNAVAILABLE'));
});

test('F21 real JPEG PNG WebP are reencoded without enlargement or EXIF/GPS', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const output = await processor.encode(file(await fixture(format), format));
    const metadata = await sharp(output.buffer).metadata();
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.width, 40);
    assert.equal(metadata.height, 20);
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.xmp, undefined);
  }
  const input = await sharp({ create: { width: 20, height: 40, channels: 3, background: '#775533' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const output = await processor.encode(file(input, 'jpeg'));
  const metadata = await sharp(output.buffer).metadata();
  assert.equal(metadata.width, 40);
  assert.equal(metadata.height, 20);
  assert.equal(metadata.orientation, undefined);
  assert.equal(metadata.exif, undefined);
  const large = await sharp({ create: { width: 2200, height: 1100, channels: 3, background: '#775533' } }).png().toBuffer();
  assert.equal((await processor.encode(file(large, 'png'))).width, 2048);
});

test('F21 bad signatures, unsupported formats, corruption, animation, bytes and pixels fail closed', async () => {
  const png = await fixture('png');
  await assert.rejects(() => processor.encode(file(png, 'jpeg')), code('PHOTO_TYPE_UNSUPPORTED'));
  await assert.rejects(() => processor.encode(file(Buffer.from('<svg/>'), 'png')), code('PHOTO_TYPE_UNSUPPORTED'));
  await assert.rejects(() => processor.encode(file(Buffer.from('GIF89a'), 'png')), code('PHOTO_TYPE_UNSUPPORTED'));
  await assert.rejects(() => processor.encode(file(png.subarray(0, 16), 'png')), code('PHOTO_INPUT_INVALID'));
  const animation = Buffer.concat([png.subarray(0, 8), Buffer.from([0, 0, 0, 8]), Buffer.from('acTL'), Buffer.alloc(12), png.subarray(8)]);
  await assert.rejects(() => processor.encode(file(animation, 'png')), code('PHOTO_INPUT_INVALID'));
  await assert.rejects(() => processor.encode(file(Buffer.alloc(5_000_001), 'png')), code('PHOTO_TOO_LARGE'));
  const oversized = await sharp({ create: { width: 5001, height: 4000, channels: 3, background: '#775533' } }).png().toBuffer();
  await assert.rejects(() => processor.encode(file(oversized, 'png')), code('PHOTO_INPUT_INVALID'));
  const a = processor.acquire(), b = processor.acquire();
  assert.throws(() => processor.acquire(), code('PHOTO_PROCESSING_BUSY'));
  a(); b(); a();
  processor.acquire()();
});

test('F21 GCM authenticates full bytes, target, purpose key and object identity', () => {
  const config = { enabled: true, target: 'test', root: photoRoot('test'), keyId: 'photos-test-v1', encryptionKey: randomBytes(32).toString('base64url') };
  const id = randomUUID(), data = Buffer.from('synthetic transformed image');
  const encrypted = sealPhoto(config, id, data);
  assert.ok(unsealPhoto(config, id, encrypted).equals(data));
  assert.ok(!encrypted.equals(sealPhoto(config, id, data)));
  const tampered = Buffer.from(encrypted); tampered[tampered.length - 1] ^= 1;
  for (const [candidate, object, bytes] of [[config, id, tampered], [config, randomUUID(), encrypted], [{ ...config, target: 'dev' }, id, encrypted], [{ ...config, keyId: 'other' }, id, encrypted]]) {
    assert.throws(() => unsealPhoto(candidate, object, bytes));
  }
});

test('F21 exact version and ordered UUID input reject additional or duplicate fields', () => {
  assert.equal(photoVersion('1', true), 1);
  for (const value of ['01', ' 1', '+1', '1.0', '0', '9007199254740992']) assert.throws(() => photoVersion(value, true));
  const id = randomUUID();
  assert.equal(photoOrder({ expectedVersion: 1, photoIds: [id] }).photoIds[0], id);
  assert.throws(() => photoOrder({ expectedVersion: 1, photoIds: [id, id] }));
  assert.throws(() => photoOrder({ expectedVersion: 1, photoIds: [], photoSet: '' }));
});
