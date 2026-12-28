import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prodSettings } from './prod-settings.mjs';
import { BACKEND, readPrivateEnv, targetOf } from './settings.mjs';

const keys = ['PHOTO_TARGET', 'PHOTO_ROOT', 'PHOTO_KEY_ID', 'PHOTO_ENCRYPTION_KEY'];
export const photoRoot = target => join(BACKEND, '.private', 'photos', target);

export function validatePhotoSettings(values, target, inherited = {}) {
  targetOf(target);
  const secret = values.PHOTO_ENCRYPTION_KEY;
  if (Object.keys(values).length !== keys.length || Object.keys(values).some(key => !keys.includes(key))
    || values.PHOTO_TARGET !== target || values.PHOTO_ROOT !== photoRoot(target)
    || values.PHOTO_KEY_ID !== `photos-${target}-v1`
    || !/^[A-Za-z0-9_-]{43}$/.test(secret ?? '')
    || Buffer.from(secret, 'base64url').toString('base64url') !== secret
    || keys.some(key => inherited[key] !== undefined && inherited[key] !== values[key])) {
    throw new Error('Invalid or conflicting photo settings; values hidden');
  }
  return Object.freeze({ enabled: true, target, root: values.PHOTO_ROOT, keyId: values.PHOTO_KEY_ID, encryptionKey: secret });
}

export function checkPhotoRoot(target) {
  for (const path of [join(BACKEND, '.private'), join(BACKEND, '.private/photos'), photoRoot(target)]) {
    const stat = lstatSync(path);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o700 || realpathSync(path) !== path) {
      throw new Error('Photo directory requires private non-symlink mode 0700; values hidden');
    }
  }
}

export function loadPhotoSettings(target, inherited = process.env) {
  if (target === 'prod') return prodSettings(inherited).photo;
  const path = join(BACKEND, `.env.photos.${target}`);
  if (lstatSync(path).size > 2048) throw new Error('Photo settings too large');
  const config = validatePhotoSettings(readPrivateEnv(path), target, inherited);
  for (const candidateTarget of ['dev', 'test']) {
    for (const purpose of ['photos', 'auth', 'mfa', 'google']) {
      if (purpose === 'photos' && candidateTarget === target) continue;
      const candidate = join(BACKEND, `.env.${purpose}.${candidateTarget}`);
      if (existsSync(candidate) && Object.values(readPrivateEnv(candidate)).includes(config.encryptionKey)) {
        throw new Error('Photo key must be separate by purpose and target; values hidden');
      }
    }
  }
  checkPhotoRoot(target);
  return config;
}

export function preparePhotoSettings(target) {
  targetOf(target);
  const path = join(BACKEND, `.env.photos.${target}`);
  if (existsSync(path)) {
    loadPhotoSettings(target);
    return false;
  }
  if (keys.some(key => process.env[key] !== undefined)) throw new Error('Inherited photo settings conflict');
  for (const directory of [join(BACKEND, '.private'), join(BACKEND, '.private/photos'), photoRoot(target)]) {
    if (!existsSync(directory)) mkdirSync(directory, { mode: 0o700 });
    const stat = lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o700 || realpathSync(directory) !== directory) {
      throw new Error('Existing photo directory is not private; unchanged');
    }
  }
  const values = {
    PHOTO_TARGET: target,
    PHOTO_ROOT: photoRoot(target),
    PHOTO_KEY_ID: `photos-${target}-v1`,
    PHOTO_ENCRYPTION_KEY: randomBytes(32).toString('base64url')
  };
  validatePhotoSettings(values, target);
  writeFileSync(path, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(''), { flag: 'wx', mode: 0o600 });
  loadPhotoSettings(target);
  return true;
}
