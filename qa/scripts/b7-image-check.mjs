// B7-d image check (CI and local). Usage: node qa/scripts/b7-image-check.mjs --backend <image> --frontend <image>
// docker CLI + node built-ins only. All objects use the space-hub-b7-img- prefix; credentials are random and never printed.
import assert from 'node:assert/strict';
import {
  ORIGIN, createRun, dbUrl, docker, dockerRun, envFlags, hardened, hex, lastJson, newKeys, newSecrets, pause, probe, prodEnv, psql, startPostgres, until
} from './lib/b7-containers.mjs';

const arg = name => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : undefined; };
const BACKEND = arg('backend'), FRONTEND = arg('frontend');
if (!BACKEND || !FRONTEND) { console.error('usage: b7-image-check.mjs --backend <image> --frontend <image>'); process.exit(2); }

const started = Date.now();
const run = createRun('space-hub-b7-img-');
const secrets = newSecrets(), keys = newKeys();
for (const value of [...Object.values(secrets), ...Object.values(keys)]) run.remember(value);
const NET = run.name('net'), PG = run.name('pg'), API = run.name('api'), WEB = run.name('web');
const results = [];
const note = (name, detail = '') => { results.push(name); console.log(JSON.stringify({ check: name, result: 'PASS', ...(detail ? { detail } : {}) })); };
const ownerUrl = dbUrl('space_hub_owner', secrets.ownerPw);

// A probe that prints one JSON line: node -e with fetch, run from the backend image on the internal network.
const fetchScript = (url, init = {}) => `
  const r = await fetch(${JSON.stringify(url)}, ${JSON.stringify({ redirect: 'manual', ...init })});
  const body = await r.text();
  console.log(JSON.stringify({ status: r.status, headers: Object.fromEntries(r.headers), body: body.slice(0, 6000) }));`;
const http = (url, init) => {
  const result = probe(BACKEND, NET, `(async()=>{${fetchScript(url, init)}})().catch(e=>{console.log(JSON.stringify({error:String(e.cause?.code||e.message)}))})`);
  return lastJson(result.stdout);
};

async function main() {
  // --- 1. static facts of both images
  for (const [label, image] of [['backend', BACKEND], ['frontend', FRONTEND]]) {
    assert.equal(docker(['image', 'inspect', image, '--format', '{{.Config.User}}']).trim(), '10001', `${label}: Config.User`);
    const id = dockerRun(['run', '--rm', '--entrypoint', 'id', image, '-u']);
    assert.equal(id.stdout.trim(), '10001', `${label}: runs as 10001 without --user`);
  }
  note('Config.User is 10001 for both images, and 10001 is the effective user without --user');

  const forbidden = ['-name', '.env*', '-o', '-name', '.private', '-o', '-name', '*.test.*', '-o', '-name', '*.spec.*', '-o', '-name', 'qa', '-o', '-name', 'tests',
    '-o', '-name', '*.pem', '-o', '-name', 'id_rsa*', '-o', '-name', '.git', '-o', '-name', '*.sql'];
  const scan = (image, root, prune) => dockerRun(['run', '--rm', '--entrypoint', 'find', image, root, ...prune, '(', ...forbidden, ')', '-print']).stdout.trim();
  const backendHits = scan(BACKEND, '/app', ['-path', '/app/node_modules', '-prune', '-o']).split('\n').filter(line => line && !line.startsWith('/app/node_modules') && !/^\/app\/prisma\/migrations\/[^/]+\/migration\.sql$/.test(line));
  assert.deepEqual(backendHits, [], 'backend image holds secrets, tests or QA files');
  const frontendHits = scan(FRONTEND, '/usr/share/nginx/html', []).split('\n').filter(Boolean);
  assert.deepEqual(frontendHits, [], 'frontend image holds secrets, tests or QA files');
  const rootEnv = dockerRun(['run', '--rm', '--entrypoint', 'find', BACKEND, '/', '-xdev', '(', '-name', '.env*', '-o', '-name', '.private', ')', '-not', '-path', '*/node_modules/*', '-print']).stdout.trim();
  assert.equal(rootEnv, '', 'backend image has .env*/.private anywhere outside node_modules');
  const distScripts = dockerRun(['run', '--rm', '--entrypoint', 'ls', BACKEND, '/app/dist/scripts']).stdout.split('\n').filter(f => f && !f.endsWith('.map'));
  for (const file of distScripts) assert.match(file, /^(prod-(migrate|bootstrap|mfa-recovery)\.js|demo-(migrate|reset)\.js|(auth|google|mfa|photo|prod|settings|slack)[a-z-]*\.mjs)$/, `unexpected script in image: ${file}`);
  const distDirs = dockerRun(['run', '--rm', '--entrypoint', 'ls', BACKEND, '/app/dist']).stdout.split('\n').filter(Boolean);
  assert.ok(!distDirs.includes('tests') && !distDirs.includes('prisma'));
  note('no .env*, .private, tests, QA scripts, keys or git data in either image; dist holds only src and the prod-* Jobs', `${distScripts.length} script files`);

  // --- 2. hardened runtime (read-only root, /tmp only, all capabilities dropped)
  const ro = dockerRun(['run', '--rm', ...hardened, '--entrypoint', 'sh', BACKEND, '-c', 'touch /app/x 2>/dev/null && echo ROOT_WRITABLE; touch /tmp/ok && echo TMP_OK; grep -E "^Cap(Eff|Prm)" /proc/self/status']);
  assert.ok(!ro.stdout.includes('ROOT_WRITABLE') && ro.stdout.includes('TMP_OK'));
  assert.match(ro.stdout, /CapEff:\s+0{16}/);
  note('backend: root filesystem read-only, /tmp writable, CapEff 0 with cap-drop ALL');

  const sharp = dockerRun(['run', '--rm', ...hardened, '--entrypoint', 'node', BACKEND, '-e',
    `const sharp=require('sharp');sharp({create:{width:64,height:48,channels:3,background:'#336699'}}).webp().toBuffer().then(b=>sharp(b).resize(16,12).png().toBuffer()).then(b=>{const m=require('sharp')(b).metadata();return m}).then(m=>console.log('SHARP_OK',m.width,m.format))`]);
  assert.match(sharp.stdout, /SHARP_OK 16 png/, 'sharp: ' + sharp.stderr.slice(0, 200));
  note('sharp encodes and resizes inside the hardened container');

  // --- 3. platform database and the migration Job on an internal network
  run.network(NET, true);
  await startPostgres(run, NET, secrets, PG);
  const job = (command, env, extra = []) => dockerRun(['run', '--rm', '--name', run.name(`job-${hex(4)}`), '--network', NET, ...hardened, ...extra, ...envFlags(env), '--entrypoint', 'node', BACKEND, command]);
  const first = job('dist/scripts/prod-migrate.js', { DATABASE_URL: ownerUrl });
  assert.equal(first.status, 0, 'MIGRATE exit ' + run.scrub(first.stdout.slice(-300)));
  assert.equal(lastJson(first.stdout).code, 'MIGRATED');
  const applied = Number(psql(PG, 'SELECT count(*) FROM app._prisma_migrations WHERE finished_at IS NOT NULL', 'space_hub_owner').trim());
  assert.ok(applied > 20);
  assert.equal(psql(PG, "SELECT marker FROM app.foundation_probe WHERE id='F02-PROD'", 'space_hub_owner').trim(), 'F02-prod');
  assert.match(psql(PG, "SELECT extname FROM pg_extension WHERE extname='btree_gist'", 'space_hub_owner'), /btree_gist/);
  const second = job('dist/scripts/prod-migrate.js', { DATABASE_URL: ownerUrl });
  assert.equal(second.status, 0);
  assert.equal(lastJson(second.stdout).code, 'NO_CHANGE');
  const wrong = job('dist/scripts/prod-migrate.js', { DATABASE_URL: dbUrl('space_hub_app', secrets.appPw) });
  assert.equal(wrong.status, 2);
  note('migration Job on an internet-less network: empty DB -> MIGRATED, rerun NO_CHANGE, btree_gist and readiness row present, non-owner URL exit 2', `${applied} migrations`);

  // --- 4. backend start and health
  run.track(API);
  docker(['run', '-d', '--name', API, '--network', NET, '--network-alias', 'api', ...hardened, ...envFlags(prodEnv(secrets, keys)), BACKEND]);
  await until('API_READY', () => http('http://api:8080/api/health/ready').status === 200, 60);
  assert.equal(http('http://api:8080/api/health/live').status, 200);
  const noIp = http('http://api:8080/api/auth/session');
  assert.equal(noIp.status, 400, 'api request without X-Real-IP is refused');
  const withIp = http('http://api:8080/api/auth/session', { headers: { 'X-Real-IP': '203.0.113.7', Origin: ORIGIN } });
  assert.equal(withIp.status, 200);
  const state = JSON.parse(docker(['inspect', API, '--format', '{{json .State}}']));
  assert.equal(state.Running, true);
  note('backend (uid 10001, read-only root, no capabilities): live 200, ready 200, /api without X-Real-IP 400, with it 200');
  const log = docker(['logs', API]) + dockerRun(['logs', API]).stderr;
  for (const value of [...Object.values(secrets), ...Object.values(keys)]) assert.equal(log.includes(value), false, 'SECRET_IN_BACKEND_LOG');
  note('backend log holds no secret value');

  // --- 5. frontend
  run.track(WEB);
  docker(['run', '-d', '--name', WEB, '--network', NET, '--network-alias', 'web', ...hardened, FRONTEND]);
  await until('WEB', () => http('http://web:8080/').status === 200, 30);
  const index = http('http://web:8080/');
  assert.match(index.body, /<div id="root"/);
  assert.equal(index.headers['cache-control'], 'no-cache');
  const csp = index.headers['content-security-policy'] ?? '';
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /default-src 'self'/);
  assert.equal(index.headers['x-content-type-options'], 'nosniff');
  const deep = http('http://web:8080/spaces/abc/reservations');
  assert.equal(deep.status, 200);
  assert.match(deep.body, /<div id="root"/);
  const asset = /\/assets\/[^"']+\.js/.exec(index.body)?.[0];
  assert.ok(asset, 'index references a hashed script');
  const assetResponse = http(`http://web:8080${asset}`);
  assert.equal(assetResponse.status, 200);
  assert.match(assetResponse.headers['cache-control'], /immutable/);
  assert.match(assetResponse.headers['cache-control'], /max-age=31536000/);
  assert.equal(assetResponse.headers['x-content-type-options'], 'nosniff');
  assert.equal(http('http://web:8080/assets/missing-0000.js').status, 404);
  assert.equal(http('http://web:8080/api/health').status, 404);
  assert.equal(http('http://web:8080/api/auth/session').status, 404);
  assert.ok(!/Server: nginx\/\d/.test(JSON.stringify(index.headers)) && !/\d\.\d/.test(index.headers.server ?? ''));
  const webLog = dockerRun(['logs', WEB]);
  assert.equal(/\?|203\.0\.113/.test(webLog.stdout), false, 'access log must not hold queries or addresses');
  note('frontend (uid 10001, read-only root): SPA index no-cache, deep link falls back, hashed asset immutable, missing asset 404, /api 404, CSP/nosniff/frame-ancestors, no version leak');

  // --- 6. failed migration reports a Prisma error number only
  psql(PG, `INSERT INTO app._prisma_migrations(id,checksum,migration_name,started_at,applied_steps_count) VALUES('${hex(16)}','${hex(32)}','20990101000000_qa_failed',now(),0)`, 'space_hub_owner');
  const failed = job('dist/scripts/prod-migrate.js', { DATABASE_URL: ownerUrl });
  assert.equal(failed.status, 1);
  const report = failed.stdout.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return {}; } }).find(item => item.state === 'failed');
  assert.equal(report?.prismaCode, 'P3009');
  assert.ok(report.migrations.includes('20990101000000_qa_failed'));
  assert.equal(run.scrub(failed.stdout + failed.stderr).includes('<url>'), false, 'failure output holds no connection URL');
  note('failed migration state: exit 1 with prismaCode P3009 and the migration name, no connection details');

  const elapsed = Math.round((Date.now() - started) / 1000);
  assert.ok(elapsed < 300, `took ${elapsed}s`);
  note('finished within 5 minutes', `${elapsed}s`);
}

let failed = false;
try { await main(); }
catch (error) {
  failed = true;
  console.error(JSON.stringify({ check: 'FAILED', code: run.scrub(String(error?.message ?? error)).slice(0, 400) }));
  try { console.error(JSON.stringify({ apiTail: run.scrub(dockerRun(['logs', '--tail', '8', API]).stdout).split('\n').slice(-6) })); } catch { /* ignore */ }
} finally {
  run.cleanup();
  console.log(JSON.stringify({ summary: failed ? 'FAILED' : 'PASSED', checks: results.length, leftovers: run.leftovers() }));
  process.exitCode = failed ? 1 : 0;
}
