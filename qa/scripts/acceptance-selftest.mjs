// qa/acceptance 스크립트를 일회용 B8 환경에서 처음부터 끝까지 돌려 본다. port-forward처럼 평문 http NGINX를 앞에 둔다.
// 사용: node qa/scripts/acceptance-selftest.mjs [--backend 이미지] [--frontend 이미지]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, hex, key43, shutdown, startEnvironment } from './lib/b8-env.mjs';
import { bootstrap, newAdmin } from './lib/b8-api.mjs';
import { docker, hardened } from './lib/b7-containers.mjs';
import { freePort } from './lib/b7-platform-infra.mjs';

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const frontend = arg('frontend', 'space-hub-frontend:b8');
const script = join(ROOT, 'qa/acceptance/cluster-acceptance.mjs');
const outside = mkdtempSync(join(tmpdir(), 'space-hub-acceptance-'));
const stateDir = join(outside, 'state'), operatorFile = join(outside, 'operator.env');
let output = '';

const run = (...args) => new Promise(resolve => {
  const child = spawn(process.execPath, [script, ...args]);
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { text += chunk; });
  child.on('close', code => { output += text; process.stdout.write(text); resolve({ code, text }); });
});
const config = realIp => `worker_processes 1;
pid /tmp/nginx.pid;
error_log /dev/stderr warn;
events { worker_connections 256; }
http {
  access_log off;
  client_body_temp_path /tmp/c; proxy_temp_path /tmp/p; fastcgi_temp_path /tmp/f; uwsgi_temp_path /tmp/u; scgi_temp_path /tmp/s;
  server {
    listen 8080;
    server_name space-hub.jsnspace.com;
    client_max_body_size 8m;
    location /api { proxy_pass http://api:8080; proxy_set_header Host $host; proxy_set_header X-Real-IP ${realIp}; proxy_set_header X-Forwarded-Proto http; }
  }
  server { listen 8080 default_server; return 404; }
}
`;

let env;
try {
  env = await startEnvironment({ backend: arg('backend', 'space-hub-backend:b8'), frontend, log: text => console.log(text) });
  const forward = async (label, realIp) => {
    const name = env.run.name(label), port = await freePort();
    writeFileSync(join(env.work, `${label}.conf`), config(realIp), { mode: 0o644 });
    env.run.track(name);
    docker(['create', '--name', name, '--network', env.EDGE, '-p', `127.0.0.1:${port}:8080`, ...hardened, '-v', `${env.work}:/qa:ro`, '--entrypoint', 'nginx', frontend, '-c', `/qa/${label}.conf`, '-g', 'daemon off;']);
    docker(['network', 'connect', env.NET, name]);
    docker(['start', name]);
    return `http://127.0.0.1:${port}`;
  };
  const passing = await forward('pf-pass', '$http_x_real_ip');
  const overwriting = await forward('pf-over', '$remote_addr');
  await new Promise(resolve => setTimeout(resolve, 1500));

  const admin = newAdmin(env);
  const writeOperator = () => { writeFileSync(operatorFile, `BOOTSTRAP_EMAIL=${admin.email}\nBOOTSTRAP_PASSWORD=${admin.temp}\n`); chmodSync(operatorFile, 0o600); };
  bootstrap(env, admin);
  writeOperator();
  const base = ['--base', passing, '--state', stateDir];
  const file = ['--operator-file', operatorFile];

  console.log('--- 잘못된 사용은 요청 없이 거부');
  assert.equal((await run('login', '--base', 'https://space-hub.jsnspace.com', '--state', stateDir, ...file)).code, 2);
  assert.equal((await run('login', '--base', passing, '--state', join(ROOT, '.cache/runs/B8/inside'), ...file)).code, 2);
  assert.equal((await run('unknown', ...base)).code, 2);
  assert.equal((await run('booking', ...base)).code, 2);
  chmodSync(operatorFile, 0o644);
  assert.equal((await run('login', ...base, ...file)).code, 2);
  chmodSync(operatorFile, 0o600);

  console.log('--- 정상 순서');
  assert.equal((await run('login', ...base, ...file)).code, 0);
  assert.equal((await run('password', ...base)).code, 0);
  assert.equal((await run('session', ...base)).code, 0);

  console.log('--- 재발급하지 않았는데 reissued를 돌리면 실패해야 함(대조 시험)');
  const old = admin.temp;
  admin.temp = env.run.remember(key43());
  writeOperator();
  assert.equal((await run('reissued', ...base, ...file)).code, 1);
  bootstrap(env, admin, true);
  assert.notEqual(old, admin.temp);
  assert.equal((await run('session', ...base)).code, 1);
  const state = JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8'));
  state.done.session = true;
  writeFileSync(join(stateDir, 'state.json'), JSON.stringify(state), { mode: 0o600 });
  assert.equal((await run('reissued', ...base, ...file)).code, 0);

  assert.equal((await run('mfa', ...base)).code, 0, 'mfa');

  // 5분을 기다리는 대신 운영자 세션의 MFA 확인 시각을 과거로 옮긴다. 단계가 끝난 뒤 시각이 다시 최신이면 재인증한 것이다.
  const operatorSessions = `"userId" = (SELECT id FROM app.users WHERE role = 'SUPER_ADMIN') AND "revokedAt" IS NULL AND "mfaVerifiedAt" IS NOT NULL`;
  const reauthenticates = async stage => {
    const aged = env.ownerSql(`UPDATE app.sessions SET "mfaVerifiedAt" = "mfaVerifiedAt" - interval '6 minutes' WHERE ${operatorSessions} RETURNING 'aged'`);
    assert.ok(aged.includes('aged'), `${stage}: 운영자 세션을 찾지 못함`);
    assert.equal((await run(stage, ...base)).code, 0, `${stage}: 재인증 실패`);
  };
  const freshSessions = () => env.ownerSql(`SELECT count(*) FROM app.sessions WHERE ${operatorSessions} AND "mfaVerifiedAt" > now() - interval '4 minutes'`).trim();

  console.log('--- MFA 확인 뒤 5분이 지나면 재인증하고 이어 감');
  for (const stage of ['booking', 'photos']) {
    await reauthenticates(stage);
    assert.equal(freshSessions(), '1', `${stage}: 재인증하지 않음`);
  }
  assert.equal((await run('limits', ...base)).code, 0, 'limits');

  console.log('--- IP 헤더를 덮어쓰는 앞단에서는 통과가 아니라 확인 불가(3)');
  const over = await run('limits', '--base', overwriting, '--state', stateDir);
  assert.equal(over.code, 3);
  assert.ok(over.text.includes('다른 IP도 막힘'), 'IP 덮어쓰기를 구분하지 못함');

  console.log('--- 정리는 이 실행이 만든 건물만 지움');
  const before = env.ownerSql(`INSERT INTO app.buildings(id,name,"nameKey","updatedAt") SELECT gen_random_uuid(),v,lower(v),now() FROM (SELECT 'KEEP-${hex(3)}' AS v) AS x RETURNING name`).trim().split('\n')[0];
  await reauthenticates('cleanup');
  const left = env.ownerSql('SELECT name FROM app.buildings').trim().split('\n');
  assert.deepEqual(left, [before]);

  const saved = readFileSync(join(stateDir, 'state.json'), 'utf8');
  const secrets = [...saved.matchAll(/"(?:password|temporary|mfaSecret|email)": "([^"]+)"/g)].map(match => match[1]);
  assert.ok(secrets.length >= 6);
  for (const secret of [...secrets, admin.email, admin.temp, old]) assert.ok(!output.includes(secret), '화면에 비밀값이나 계정이 나옴');
  assert.equal(statSync(join(stateDir, 'state.json')).mode & 0o777, 0o600);
  console.log('자체 시험 통과');
} catch (error) {
  console.error('자체 시험 실패:', env ? env.run.scrub(String(error?.message ?? error)) : error?.message);
  process.exitCode = 1;
} finally {
  rmSync(outside, { recursive: true, force: true });
  if (env) console.log('남은 컨테이너:', JSON.stringify(await shutdown(env, { keep: false })));
}
