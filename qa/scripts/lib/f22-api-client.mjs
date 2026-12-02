import assert from 'node:assert/strict';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const ensure = (value, reason = 'SAFE_ASSERTION') => {
  if (!value) throw new Error(reason);
};
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function loadManifest(path, expectedApi) {
  const absolute = resolve(path);
  const directory = dirname(absolute);
  const cache = join(ROOT, 'backend/.cache/F22');
  ensure(dirname(directory) === cache && absolute === join(directory, 'manifest.json'), 'MANIFEST_PATH');
  ensure(/^[A-Za-z0-9_-]{8,100}$/.test(directory.slice(cache.length + 1)), 'MANIFEST_PATH');
  for (const parent of [join(ROOT, 'backend'), join(ROOT, 'backend/.cache'), cache, directory]) {
    ensure(!lstatSync(parent).isSymbolicLink() && realpathSync(parent) === parent, 'MANIFEST_SYMLINK');
  }
  const stat = lstatSync(absolute);
  ensure(stat.isFile() && !stat.isSymbolicLink() && (stat.mode & 0o777) === 0o600
    && (lstatSync(directory).mode & 0o777) === 0o700 && stat.size <= 65536, 'MANIFEST_PRIVATE_FILE');
  if (typeof process.getuid === 'function') ensure(stat.uid === process.getuid(), 'MANIFEST_OWNER');
  const manifest = JSON.parse(readFileSync(absolute, 'utf8'));
  const base = new URL(expectedApi);
  ensure(base.protocol === 'http:' && base.hostname === '127.0.0.1' && /^\d+$/.test(base.port)
    && !base.username && !base.password && base.pathname === '/' && !base.search && !base.hash, 'API_ORIGIN');
  ensure(manifest.version === 1 && manifest.baseUrl === base.origin
    && manifest.origin === 'http://127.0.0.1:43122', 'MANIFEST_IDENTITY');
  ensure(manifest.syntheticOnly === true && manifest.realAuthGate === true
    && manifest.cleanupOwnedOnly === true && manifest.resourceRateOptIn === true, 'MANIFEST_SAFETY');
  const requiredTargets = ['primary', 'secondary', 'deletion', 'inactiveBuilding', 'inactiveFloor', 'inactiveSpace'];
  for (const name of requiredTargets) {
    const target = manifest.targets?.[name];
    ensure(target && ['buildingId', 'floorId', 'spaceId'].every(key => uuid.test(target[key])), 'MANIFEST_TARGET');
  }
  ensure(uuid.test(manifest.targets.primary.secondSpaceId), 'MANIFEST_TARGET');
  ensure(new Set(['primary', 'secondary', 'deletion'].map(name => manifest.targets[name].buildingId)).size === 3, 'TARGET_ISOLATION');
  ensure(manifest.targets.primary.spaceId !== manifest.targets.primary.secondSpaceId, 'TARGET_ISOLATION');
  const roles = ['admin', 'member', 'noMfa', 'recovery', 'suspended', 'pending', 'expired'];
  for (const name of roles) {
    const role = manifest.roles?.[name];
    ensure(role && typeof role.cookie === 'string' && role.cookie.length > 10
      && role.cookie.length <= 2048 && !/[\r\n]/.test(role.cookie)
      && typeof role.csrf === 'string' && role.csrf.length > 10
      && role.csrf.length <= 200 && !/[\r\n]/.test(role.csrf), 'MANIFEST_ROLE');
  }
  return manifest;
}

export function targetPath(manifest, name, admin = true, space = true, second = false) {
  const target = manifest.targets[name];
  ensure(target, 'TARGET_NAME');
  return `/api/${admin ? 'admin/' : ''}buildings/${target.buildingId}`
    + (space ? `/floors/${target.floorId}/spaces/${second ? target.secondSpaceId : target.spaceId}` : '');
}

export function createClient(manifest) {
  const records = [];
  const buildings = new Set();
  const floors = new Set();
  const spaces = new Set();
  for (const target of Object.values(manifest.targets)) {
    buildings.add(target.buildingId);
    floors.add(target.floorId);
    spaces.add(target.spaceId);
    if (target.secondSpaceId) spaces.add(target.secondSpaceId);
    if (target.secondFloorId) floors.add(target.secondFloorId);
    if (target.otherFloorSpaceId) spaces.add(target.otherFloorSpaceId);
  }
  const deletionPath = targetPath(manifest, 'deletion');
  function assertPath(path, method) {
    const url = new URL(path, manifest.baseUrl);
    ensure(url.origin === manifest.baseUrl && path.startsWith('/api/') && !url.hash, 'REQUEST_ORIGIN');
    const match = /^\/api\/(admin\/)?buildings\/([^/]+)(?:\/floors\/([^/]+)(?:\/spaces\/([^/]+))?)?(?:\/(operating-policy|closures|operating-availability|deletion-preview)(?:\/(\d{4}-\d{2}-\d{2}))?)?$/.exec(url.pathname);
    ensure(match && buildings.has(match[2]) && (!match[3] || floors.has(match[3]))
      && (!match[4] || spaces.has(match[4])), 'REQUEST_NOT_OWNED');
    const suffix = match[5];
    if (!suffix) ensure(method === 'GET' && match[3] && !match[4] && !url.search || method === 'DELETE' && [deletionPath, `/api/admin/buildings/${manifest.targets.deletion.buildingId}/floors/${manifest.targets.deletion.floorId}`].includes(url.pathname) && !url.search, 'DELETE_NOT_OWNED');
    else if (method === 'GET') ensure(!match[6], 'REQUEST_METHOD');
    else ensure(match[1] && (method === 'PUT' && suffix === 'operating-policy' && !match[6]
      || ['PUT', 'DELETE'].includes(method) && suffix === 'closures' && match[6]), 'REQUEST_METHOD');
    return { url, kind: suffix ?? 'delete-space' };
  }
  async function request(role, path, method = 'GET', body, options = {}) {
    const { url, kind } = assertPath(path, method);
    const credentials = role === 'anonymous' ? null : manifest.roles[role];
    ensure(role === 'anonymous' || credentials, 'REQUEST_ROLE');
    const headers = { Accept: 'application/json' };
    if (credentials) headers.Cookie = credentials.cookie;
    if (method !== 'GET') {
      headers.Origin = options.origin ?? manifest.origin;
      if (options.csrf !== false) headers['X-CSRF-Token'] = credentials?.csrf ?? 'synthetic-invalid';
    }
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(data.length);
    }
    const record = { kind, method, role, status: null, errorCode: null, classification: null };
    records.push(record);
    return new Promise((resolvePromise, reject) => {
      const req = httpRequest(url, { method, headers, timeout: 10000 }, response => {
        const chunks = [];
        let length = 0;
        response.on('data', chunk => {
          length += chunk.length;
          if (length > 131072) req.destroy(new Error('SAFE_RESPONSE_SIZE'));
          else chunks.push(chunk);
        });
        response.on('error', () => {
          record.classification = 'RESPONSE_STREAM';
          reject(new Error('SAFE_TRANSPORT'));
        });
        response.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            const value = response.statusCode === 204 && raw === '' ? null : JSON.parse(raw);
            record.status = response.statusCode;
            const code = value?.error?.code;
            if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(code)) record.errorCode = code;
            const serialized = JSON.stringify(value);
            const credentials = Object.values(manifest.roles).flatMap(role => [role.cookie, role.csrf]);
            ensure(credentials.every(secret => !serialized.includes(secret)), 'SECRET_IN_RESPONSE');
            ensure(!/postgres(?:ql)?:\/\/|passwordHash|"stack"|MIGRATION_DATABASE_URL|AUTH_SECRET/.test(serialized), 'PRIVATE_RESPONSE');
            resolvePromise({ status: response.statusCode, body: value });
          } catch {
            record.classification = 'JSON_OR_PRIVATE_RESPONSE';
            reject(new Error('SAFE_RESPONSE'));
          }
        });
      });
      req.on('timeout', () => req.destroy(new Error('SAFE_TIMEOUT')));
      req.on('error', error => {
        record.classification = error.message === 'SAFE_TIMEOUT' ? 'TIMEOUT' : 'TRANSPORT';
        reject(new Error(record.classification === 'TIMEOUT' ? 'SAFE_TIMEOUT' : 'SAFE_TRANSPORT'));
      });
      if (data) req.write(data);
      req.end();
    });
  }
  return { request, records };
}

export function expectResponse(response, status, code) {
  ensure(response.status === status, 'SAFE_HTTP_STATUS');
  if (code) ensure(response.body?.error?.code === code, 'SAFE_ERROR_CODE');
  return response.body;
}

export function policy(value, targetId) {
  ensure(exact(value, ['scope', 'targetId', 'timeZone', 'version', 'mode', 'windows', 'buildingPolicy', ...(value?.scope === 'SPACE' ? ['floorPolicy'] : [])]), 'POLICY_DTO');
  ensure(value.targetId === targetId && value.timeZone === 'Asia/Seoul'
    && Number.isSafeInteger(value.version) && value.version >= 0
    && ['BUILDING', 'FLOOR', 'SPACE'].includes(value.scope) && ['WEEKLY', 'INHERIT'].includes(value.mode), 'POLICY_DTO');
  ensure(exact(value.buildingPolicy, ['version', 'windows'])
    && Number.isSafeInteger(value.buildingPolicy.version) && value.buildingPolicy.version >= 1, 'POLICY_DTO');
  for (const windows of [value.windows, value.buildingPolicy.windows]) {
    ensure(Array.isArray(windows), 'POLICY_DTO');
    for (const row of windows) ensure(exact(row, ['weekday', 'start', 'end'])
      && Number.isInteger(row.weekday) && row.weekday >= 0 && row.weekday <= 6
      && typeof row.start === 'string' && typeof row.end === 'string', 'POLICY_DTO');
  }
  return value;
}

export function availability(value, date, intervals, reason = null) {
  ensure(exact(value, ['timeZone', 'buildingVersion', 'policyVersion', 'days', ...(Object.hasOwn(value, 'floorVersion') ? ['floorVersion'] : [])])
    && value.timeZone === 'Asia/Seoul' && Array.isArray(value.days) && value.days.length === 1, 'AVAILABILITY_DTO');
  assert.deepEqual(value.days, [{ date, intervals, reason }]);
}

export const week = (start, end) => Array.from({ length: 7 }, (_, weekday) => ({ weekday, start, end }));
export const day = (offset = 0) => {
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  return new Date(Date.parse(today + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
};
