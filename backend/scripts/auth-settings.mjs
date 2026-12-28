import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isProduction, prodSettings } from './prod-settings.mjs';
import { BACKEND, readPrivateEnv, targetOf } from './settings.mjs';

export function validateAuthSettings(values, target, inherited = {}) {
  targetOf(target);
  if (Object.keys(values).length !== 2 || values.AUTH_TARGET !== target
    || !/^[A-Za-z0-9_-]{43}$/.test(values.AUTH_SECRET ?? '')
    || Buffer.from(values.AUTH_SECRET, 'base64url').toString('base64url') !== values.AUTH_SECRET
    || ['AUTH_SECRET', 'AUTH_TARGET'].some(k => inherited[k] !== undefined && inherited[k] !== values[k])) throw new Error('Invalid or conflicting authentication settings; values hidden');
  return Object.freeze({
    target,
    secret: values.AUTH_SECRET,
    origin: `http://127.0.0.1:${target === 'dev' ? '43122' : '5174'}`,
    secure: false
  });
}
export function loadAuthSettings(target, inherited = process.env) {
  if (target === 'prod') return prodSettings(inherited).auth;
  const path = join(BACKEND, `.env.auth.${target}`);
  if (lstatSync(path).size > 1024) throw new Error('Authentication settings too large');
  const settings = validateAuthSettings(readPrivateEnv(path), target, inherited);
  const other = join(BACKEND, `.env.auth.${target === 'dev' ? 'test' : 'dev'}`);
  if (existsSync(other) && readPrivateEnv(other).AUTH_SECRET === settings.secret) throw new Error('Authentication secrets must be distinct');
  return settings;
}
export function prepareAuthSettings(target) {
  targetOf(target);
  const path = join(BACKEND, `.env.auth.${target}`);
  if (existsSync(path)) {
    loadAuthSettings(target);
    return false;

  }
  if (process.env.AUTH_SECRET !== undefined || process.env.AUTH_TARGET !== undefined) throw new Error('Conflicting authentication settings');
  const other = join(BACKEND, `.env.auth.${target === 'dev' ? 'test' : 'dev'}`);
  const secret = randomBytes(32).toString('base64url');
  if (existsSync(other) && readPrivateEnv(other).AUTH_SECRET === secret) throw new Error('Authentication secrets must be distinct');
  writeFileSync(path, `AUTH_TARGET=${target}\nAUTH_SECRET=${secret}\n`, { flag: 'wx', mode: 0o600 });
  return true;
}
