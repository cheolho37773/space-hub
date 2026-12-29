import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

// Read-only filesystem/log check. Never import tools that create backend caches.
function check(condition, message) { if (!condition) throw new Error(message); }
const root = fileURLToPath(new URL('../../', import.meta.url));
const [flag, logArgument, ...extra] = process.argv.slice(2);
check(flag === '--log-file' && Boolean(logArgument) && extra.length === 0, 'Provide the owner-prepared API log file');
const resultFile = new URL('../reports/F02/security-result.json', import.meta.url);
check(!existsSync(resultFile), 'Existing security evidence preserved; review counters before another execution');
const logPath = realpathSync(resolve(root, logArgument));
check(logPath.startsWith(join(root, 'backend', '.cache') + sep) && lstatSync(logPath).isFile(),
  'Use only an owner-prepared backend cache log');
const secretValues = new Set();
const privatePaths = ['backend/.env',
  'backend/.env.app.dev',
  'backend/.env.app.test',
  'backend/.env.migrate.dev',
  'backend/.env.migrate.test'];
for (const path of privatePaths) {
  const full = join(root, path);
  const stat = lstatSync(full);
  check(stat.isFile() && !stat.isSymbolicLink() && (stat.mode & 0o777) === 0o600,
    'Private files must be regular files with exact mode 0600');
  const settings = parseEnv(readFileSync(full, 'utf8'));
  for (const [key, value] of Object.entries(settings)) {
    if (key.endsWith('_PASSWORD')) secretValues.add(value);
    if (key.endsWith('DATABASE_URL')) {
      secretValues.add(value);
      try { secretValues.add(decodeURIComponent(new URL(value).password)); }
      catch { throw new Error('Invalid owner-prepared URL; value hidden'); }
    }
  }
}
check([...secretValues].every(value => value.length >= 24),
  'Expected nonempty private credential values; values hidden');
const candidates = ['AGENTS.md', 'README.md', '.gitignore', 'frontend', 'backend', 'qa', 'docs', 'workflows', 'tools', 'ci'];
const inputs = candidates.filter(path => existsSync(join(root, path)));
const list = spawnSync('rg',
  ['--files',
    '--hidden',
    '--no-ignore',
    '-g',
    '!**/node_modules/**',
    '-g',
    '!**/.git/**',
    '-g',
    '!**/.cache/**',
    ...inputs],
  { cwd: root, encoding: 'utf8' });
check(list.status === 0, 'File enumeration failed; no scan success inferred');
const ordinaryFiles = [...new Set(list.stdout.trim().split('\n'))].filter(path => {
  const name = basename(path);
  return name !== '.env' && !(name.startsWith('.env.') && !name.endsWith('.example'));
});
for (const path of ordinaryFiles) {
  const bytes = readFileSync(join(root, path));
  check(![...secretValues].some(secret => bytes.includes(Buffer.from(secret))),
    'Actual credential found in ordinary file; values withheld');
}
const logText = readFileSync(logPath, 'utf8');
check(![...secretValues].some(secret => logText.includes(secret)),
  'Actual credential found in API log; values withheld');
check(!/F02_SYNTHETIC_|SENSITIVE_|ATTACKER_VALUE|attacker-controlled|Bearer\s|postgres(?:ql)?:\/\//i.test(logText),
  'Sensitive or synthetic request input found in API log; content withheld');
const lines = logText.split(/\r?\n/).filter(line => line.trim());
const records = lines.map(line => {
  try { return JSON.parse(line); } catch { throw new Error('Expected structured API log; content withheld'); }
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const requestLogs = [];
const allowed = ['timestamp', 'requestId', 'method', 'route', 'status', 'durationMs', 'errorCode'];
const codes = ['VALIDATION_FAILED', 'INVALID_JSON', 'NOT_FOUND', 'PAYLOAD_TOO_LARGE', 'INTERNAL_ERROR', 'SERVICE_NOT_READY'];
for (const record of records) {
  check(record && typeof record === 'object' && !Array.isArray(record), 'Log records must be objects');
  if (record.event === 'API_STARTED') {
    check(Object.keys(record).every(key => ['event', 'host', 'port', 'target'].includes(key)),
      'Unexpected startup log fields');
    continue;
  }
  check(Object.keys(record).every(key => allowed.includes(key)), 'Unexpected request log fields');
  check(uuid.test(record.requestId ?? '') && Number.isFinite(Date.parse(record.timestamp)),
    'Invalid server request ID or timestamp');
  check(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'OTHER'].includes(record.method),
    'Unsafe request method in log');
  check(['UNMATCHED', '/api/health/live', '/api/health/ready'].includes(record.route),
    'Expected fixed route template in product log');
  check(Number.isInteger(record.status) && record.status >= 100 && record.status <= 599 && Number.isFinite(record.durationMs)
    && record.durationMs >= 0,
    'Invalid status or timing in request log');
  check(record.errorCode === undefined || codes.includes(record.errorCode), 'Unexpected error code in log');
  check(record.status < 400 || codes.includes(record.errorCode), 'Error log must include a safe error code');
  requestLogs.push(record);
}
const http = JSON.parse(readFileSync(new URL('../reports/F02/http-result.json', import.meta.url), 'utf8'));
check(http.passed === true, 'Finish the authorized HTTP scope before checking its logs');
for (const response of http.results) {
  const matched = requestLogs.filter(row => row.requestId === response.requestId);
  check(matched.length === 1 && matched[0].status === response.status,
    'Each response must match exactly one safe request log');
}
const result = {
  scope: 'F02-storage-and-request-logs',
  at: new Date().toISOString(),
  passed: true,
  privateFiles0600: privatePaths.length,
  ordinaryFilesScanned: ordinaryFiles.length,
  actualCredentialMatches: 0,
  syntheticInputLogMatches: 0,
  requestLogsChecked: requestLogs.length,
  linkedHTTPResponses: http.results.length,
  rawLogCopied: false
};
writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify(result));
