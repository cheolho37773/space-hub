import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prodSettings } from './prod-settings.mjs';
import { BACKEND, readPrivateEnv, targetOf } from './settings.mjs';

export function validateGoogleSettings(values, target, inherited = {}) {
  targetOf(target);
  const keys = ['GOOGLE_OAUTH_ENABLED', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'GOOGLE_FLOW_ENCRYPTION_KEY'];
  if (Object.keys(values).some(key => !keys.includes(key)) || keys.some(key => inherited[key] !== undefined && inherited[key] !== values[key])) throw new Error('Invalid or conflicting Google settings; values hidden');
  const enabled = values.GOOGLE_OAUTH_ENABLED ?? 'false';
  if (!['true', 'false'].includes(enabled)) throw new Error('Invalid GOOGLE_OAUTH_ENABLED');
  const redirectUri = `http://127.0.0.1:${target === 'dev' ? '43122' : '5174'}/api/auth/google/callback`;
  if (values.GOOGLE_REDIRECT_URI !== undefined && values.GOOGLE_REDIRECT_URI !== redirectUri) throw new Error('Invalid GOOGLE_REDIRECT_URI');
  const key = values.GOOGLE_FLOW_ENCRYPTION_KEY;
  if (key !== undefined && (!/^[A-Za-z0-9_-]{43}$/.test(key) || Buffer.from(key, 'base64url').toString('base64url') !== key)) throw new Error('Invalid GOOGLE_FLOW_ENCRYPTION_KEY');
  if (enabled === 'true' && (!/^[A-Za-z0-9._-]{1,200}\.apps\.googleusercontent\.com$/.test(values.GOOGLE_CLIENT_ID ?? '')
    || !/^[\x21-\x7e]{8,512}$/.test(values.GOOGLE_CLIENT_SECRET ?? '') || !key)) throw new Error('Missing or invalid Google enabled settings; values hidden');
  return Object.freeze({
    target,
    enabled: enabled === 'true',
    clientId: values.GOOGLE_CLIENT_ID ?? '',
    clientSecret: values.GOOGLE_CLIENT_SECRET ?? '',
    redirectUri,
    encryptionKey: key ?? ''
  });
}
export function loadGoogleSettings(target, inherited = process.env) {
  if (target === 'prod') return prodSettings(inherited).google;
  const path = join(BACKEND, `.env.google.${target}`);
  return validateGoogleSettings(existsSync(path) ? readPrivateEnv(path) : {}, target, inherited);
}
export function prepareGoogleSettings(target) {
  targetOf(target);
  const path = join(BACKEND, `.env.google.${target}`);
  if (existsSync(path)) {
    loadGoogleSettings(target);
    return false;
  }
  const values = {
    GOOGLE_OAUTH_ENABLED: 'false',
    GOOGLE_REDIRECT_URI: `http://127.0.0.1:${target === 'dev' ? '43122' : '5174'}/api/auth/google/callback`,
    GOOGLE_FLOW_ENCRYPTION_KEY: randomBytes(32).toString('base64url')
  };
  validateGoogleSettings(values, target);
  writeFileSync(path, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(''), { flag: 'wx', mode: 0o600 });
  return true;
}
