import { lstatSync, readFileSync, realpathSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { isProduction, prodSettings } from './prod-settings.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const BACKEND = realpathSync(existsSync(join(here, '../package.json')) ? resolve(here, '..') : resolve(here, '../..'));
export const TARGETS = Object.freeze({
  dev: {
    db: 'space_hub_dev',
    dbPort: '15432',
    apiPort: '43121',
    nodeEnv: 'development',
    project: 'space-hub-local'
  },
  test: {
    db: 'space_hub_test',
    dbPort: '15433',
    apiPort: '3001',
    nodeEnv: 'test',
    project: 'space-hub-qa'
  },
});
export function targetOf(name) {
  if (!Object.hasOwn(TARGETS, name ?? '')) throw new Error('Explicit dev or test target required');
  return TARGETS[name];
}
export function readPrivateEnv(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600) throw new Error('Environment file requires regular-file mode 0600');
  return parseEnv(readFileSync(path, 'utf8'));
}
export function validateUrl(value, target, role, shadow = false) {
  const t = targetOf(target);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid database URL; value hidden');
  }
  let user, password, database;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error('Invalid database URL encoding; value hidden');
  }
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || url.port !== t.dbPort
    || database !== (shadow ? 'space_hub_shadow' : t.db)
    || user !== role
    || password.length < 24
    || /REPLACE_|CHANGE_ME|[\r\n\0]/i.test(password)
    || url.hash
    || url.searchParams.size !== 1
    || url.searchParams.get('schema') !== 'app'
    || (shadow && target !== 'dev')) throw new Error('Unapproved database URL target, role or schema; value hidden');
  return value;
}
export function databaseUrl(target, role, password, shadow = false) {
  const t = targetOf(target);
  const value = `postgresql://${encodeURIComponent(role)}:${encodeURIComponent(password)}@127.0.0.1:${t.dbPort}/${shadow ? 'space_hub_shadow' : t.db}?schema=app`;
  return validateUrl(value, target, role, shadow);
}
export function runtimeConfig(input) {
  if (isProduction(input)) return prodSettings(input).runtime;
  const target = input.NODE_ENV === 'development' ? 'dev' : input.NODE_ENV === 'test' ? 'test' : undefined;
  const t = targetOf(target);
  if (input.API_HOST !== '127.0.0.1' || input.API_PORT !== t.apiPort) throw new Error('Unapproved API host/port');
  validateUrl(input.DATABASE_URL, target, 'space_hub_app');
  const freshness = input.DEV_MFA_SESSION_FRESHNESS;
  if (freshness !== undefined && freshness !== 'true' && freshness !== 'false') {
    throw new Error('Invalid development MFA freshness setting; values hidden');
  }
  if (freshness === 'true' && target !== 'dev') {
    throw new Error('Session MFA freshness requires loopback development; values hidden');
  }
  const disableResourceRateLimit = input.DEV_DISABLE_RESOURCE_RATE_LIMIT;
  if (disableResourceRateLimit !== undefined && disableResourceRateLimit !== 'true' && disableResourceRateLimit !== 'false') {
    throw new Error('Invalid development resource rate setting; values hidden');
  }
  if (disableResourceRateLimit === 'true' && target !== 'dev') {
    throw new Error('Resource rate exemption requires loopback development; values hidden');
  }
  return Object.freeze({
    target,
    host: input.API_HOST,
    port: Number(input.API_PORT),
    databaseUrl: input.DATABASE_URL,
    marker: `F02-${target}`,
    mfaFreshnessPolicy: freshness === 'true' ? 'DEV_SESSION' : 'RECENT',
    disableResourceRateLimit: disableResourceRateLimit === 'true'
  });
}
export function loadTargetEnv(kind, target, inherited = process.env) {
  targetOf(target);
  if (!['app', 'migrate'].includes(kind)) throw new Error('Unknown environment kind');
  const values = readPrivateEnv(join(BACKEND, `.env.${kind}.${target}`));
  return validateTargetEnv(kind, target, values, inherited);
}
export function validateTargetEnv(kind, target, values, inherited = {}) {
  targetOf(target);
  if (!['app', 'migrate'].includes(kind)) throw new Error('Unknown environment kind');
  const keys = kind === 'app'
    ? ['DATABASE_URL', 'API_HOST', 'API_PORT', 'NODE_ENV']
    : ['MIGRATION_DATABASE_URL', ...(target === 'dev' ? ['SHADOW_DATABASE_URL'] : [])];
  const allowed = kind === 'app'
    ? [...keys, 'DEV_MFA_SESSION_FRESHNESS', 'DEV_DISABLE_RESOURCE_RATE_LIMIT']
    : keys;
  if (Object.keys(values).some(k => !allowed.includes(k))) throw new Error('Unexpected setting in selected environment file');
  for (const key of keys) {
    if (!values[key] || /REPLACE_|CHANGE_ME/.test(values[key])) throw new Error(`Missing setting: ${key}`);
    if (inherited[key] !== undefined && inherited[key] !== values[key]) throw new Error(`Conflicting inherited setting: ${key}`);
  }
  if (kind === 'app') {
    const inheritedFreshness = inherited.DEV_MFA_SESSION_FRESHNESS;
    if (inheritedFreshness !== undefined && inheritedFreshness !== (values.DEV_MFA_SESSION_FRESHNESS ?? 'false')) {
      throw new Error('Conflicting development MFA freshness setting; values hidden');
    }
    const inheritedResourceRate = inherited.DEV_DISABLE_RESOURCE_RATE_LIMIT;
    if (inheritedResourceRate !== undefined && inheritedResourceRate !== (values.DEV_DISABLE_RESOURCE_RATE_LIMIT ?? 'false')) {
      throw new Error('Conflicting development resource rate setting; values hidden');
    }
    if (runtimeConfig(values).target !== target) throw new Error('Selected app environment does not match the explicit target');
  }
  else {
    validateUrl(values.MIGRATION_DATABASE_URL, target, 'space_hub_migrator');
    if (target === 'dev') validateUrl(values.SHADOW_DATABASE_URL, target, 'space_hub_migrator', true);
    if (values.SHADOW_DATABASE_URL === values.MIGRATION_DATABASE_URL) throw new Error('Shadow must be a separate database');
  }
  return values;
}
export function toolEnvironment(values = {}, inherited = process.env) {
  const safe = Object.fromEntries(['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'DOCKER_CONFIG'].filter(k => inherited[k] !== undefined).map(k => [k, inherited[k]]));
  const cache = join(BACKEND, '.cache');
  for (const sub of ['tmp', 'pnpm', 'npm', 'xdg']) mkdirSync(join(cache, sub), { recursive: true, mode: 0o700 });
  return {
    ...safe,
    ...values,
    TMPDIR: join(cache, 'tmp'),
    TMP: join(cache, 'tmp'),
    TEMP: join(cache, 'tmp'),
    XDG_CACHE_HOME: join(cache, 'xdg'),
    XDG_DATA_HOME: join(cache, 'xdg/data'),
    XDG_CONFIG_HOME: join(cache, 'xdg/config'),
    npm_config_cache: join(cache, 'npm'),
    PNPM_HOME: join(cache, 'pnpm/home'),
    CHECKPOINT_DISABLE: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
    PRISMA_GENERATE_SKIP_AUTOINSTALL: '1'
  };
}
