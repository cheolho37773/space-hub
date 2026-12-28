import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prodSettings } from './prod-settings.mjs';
import { BACKEND, readPrivateEnv, targetOf } from './settings.mjs';
const keys = ['MFA_TARGET', 'MFA_KEY_ID', 'MFA_ENCRYPTION_KEY', 'MFA_RECOVERY_SECRET'];
export function validateMfaSettings(values, target, inherited = {}) {
  targetOf(target);
  if (Object.keys(values).length !== keys.length || Object.keys(values).some(key => !keys.includes(key))
    || values.MFA_TARGET !== target
    || values.MFA_KEY_ID !== `local-${target}-v1`
    || keys.some(key => inherited[key] !== undefined && inherited[key] !== values[key])) throw new Error('Invalid or conflicting MFA settings; values hidden');
  for (const key of ['MFA_ENCRYPTION_KEY', 'MFA_RECOVERY_SECRET']) if (!/^[A-Za-z0-9_-]{43}$/.test(values[key] ?? '')
    || Buffer.from(values[key], 'base64url').toString('base64url') !== values[key]) throw new Error('Invalid MFA key; values hidden');
  if (values.MFA_ENCRYPTION_KEY === values.MFA_RECOVERY_SECRET) throw new Error('MFA keys must be separate');
  return Object.freeze({
    target,
    keyId: values.MFA_KEY_ID,
    encryptionKey: values.MFA_ENCRYPTION_KEY,
    recoverySecret: values.MFA_RECOVERY_SECRET
  });
}
export function loadMfaSettings(target, inherited = process.env) {
  if (target === 'prod') return prodSettings(inherited).mfa;
  const path = join(BACKEND, `.env.mfa.${target}`);
  if (lstatSync(path).size > 2048) throw new Error('MFA settings too large');
  const config = validateMfaSettings(readPrivateEnv(path), target, inherited), values = readPrivateEnv(path);
  for (const candidate of [`.env.mfa.${target==='dev'?'test':'dev'}`, `.env.auth.${target}`]) {
    const other = join(BACKEND, candidate);
    if (existsSync(other)) {
      const data = readPrivateEnv(other);
      if (Object.values(data).some(value => [values.MFA_ENCRYPTION_KEY, values.MFA_RECOVERY_SECRET].includes(value))) throw new Error('MFA keys must be separated by target and purpose');
    }
  }
  return config;
}
export function prepareMfaSettings(target) {
  targetOf(target);
  const path = join(BACKEND, `.env.mfa.${target}`);
  if (existsSync(path)) {
    loadMfaSettings(target);
    return false;
  }
  if (keys.some(key => process.env[key] !== undefined)) throw new Error('Inherited MFA settings conflict');
  const values = {
    MFA_TARGET: target,
    MFA_KEY_ID: `local-${target}-v1`,
    MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64url'),
    MFA_RECOVERY_SECRET: randomBytes(32).toString('base64url')
  };
  validateMfaSettings(values, target);
  writeFileSync(path, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  loadMfaSettings(target);
  return true;
}
