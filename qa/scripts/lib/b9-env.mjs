// Disposable environment for the demo service (B9): one PostgreSQL per profile, the same backend image started as demo and as live.
// Only space-hub-b9-* containers and networks are created, and only those are removed.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeClient } from '../../acceptance/lib.mjs';
import { ORIGIN, PG_ALIAS, createRun, docker, dockerRun, envFlags, hardened, hex, newKeys, newSecrets, prodEnv, psql, startPostgres, until } from './b7-containers.mjs';
import { HOST, freePort, ingressConfig, makeCertificates } from './b7-platform-infra.mjs';

export const DEMO_ORIGIN = 'https://space-hub-demo.jsnspace.com';
export const DEMO_PG = 'space-hub-demo-postgres';

export function createB9(backend) {
  const run = createRun('space-hub-b9-');
  const NET = run.name('net'), EDGE = run.name('edge');
  const sides = {};
  for (const [profile, alias] of [['live', PG_ALIAS], ['demo', DEMO_PG]]) {
    const secrets = newSecrets(), keys = newKeys();
    for (const value of [...Object.values(secrets), ...Object.values(keys)]) run.remember(value);
    const url = user => `postgres://${user}:${user === 'space_hub_owner' ? secrets.ownerPw : secrets.appPw}@${alias}:5432/space_hub?schema=app`;
    sides[profile] = { profile, alias, secrets, keys, pg: run.name(`pg-${profile}`), api: run.name(`api-${profile}`), ownerUrl: url('space_hub_owner'), appUrl: url('space_hub_app') };
  }

  const apiEnv = side => side.profile === 'live' ? { ...prodEnv(side.secrets, side.keys), APP_PROFILE: 'live' } : {
    NODE_ENV: 'production', PORT: '8080', APP_PROFILE: 'demo', APP_ORIGIN: DEMO_ORIGIN, RETENTION_CLEANUP_ENABLED: 'true', DATABASE_URL: side.appUrl,
    AUTH_SECRET: side.keys.auth, MFA_KEY_ID: 'prod-v1', MFA_ENCRYPTION_KEY: side.keys.mfa, MFA_RECOVERY_SECRET: side.keys.recovery,
    // The chart injects these without keys even though the demo never uses them.
    S3_ENDPOINT: 'http://garage.storage.svc.cluster.local:3900', S3_REGION: 'garage', S3_BUCKET: 'space-hub-demo-media'
  };

  return {
    run, sides,
    network() { run.network(NET, true); run.network(EDGE, false); },
    startDatabase: side => startPostgres(run, NET, side.secrets, side.pg, { aliases: [side.alias] }),
    sql: (side, text) => psql(side.pg, text, 'space_hub_owner').trim(),
    job: (command, env) => dockerRun(['run', '--rm', '--name', run.name(`job-${hex(4)}`), '--network', NET, ...hardened, ...envFlags(env), '--entrypoint', 'node', backend, command]),
    // Same Job without blocking the event loop, so requests can run at the same time.
    jobAsync: (command, env) => new Promise(resolve => {
      const child = spawn('docker', ['run', '--rm', '--name', run.name(`job-${hex(4)}`), '--network', NET, ...hardened, ...envFlags(env), '--entrypoint', 'node', backend, command]);
      let stdout = '';
      child.stdout.on('data', chunk => { stdout += chunk; });
      child.on('close', status => resolve({ status, stdout }));
    }),
    async startApi(side) {
      const port = await freePort();
      run.track(side.api);
      docker(['create', '--name', side.api, '--network', EDGE, '-p', `127.0.0.1:${port}:8080`, ...hardened, ...envFlags(apiEnv(side)), backend]);
      docker(['network', 'connect', '--alias', `api-${side.profile}`, NET, side.api]);
      docker(['start', side.api]);
      const origin = side.profile === 'live' ? ORIGIN : DEMO_ORIGIN;
      side.target = { port, host: new URL(origin).host, origin, ipHeader: 'X-Real-IP' };
      await until(`API_${side.profile}`, async () => (await makeClient(side.target, '203.0.113.1').request('health/ready')).status === 200, 40);
    },
    // HTTPS front (stand-in for Cloudflare and the ingress) with the real frontend image, for browser checks.
    async startEdge(side, frontend, work) {
      const { spki } = makeCertificates(work), host = new URL(DEMO_ORIGIN).host, web = run.name('web'), edge = run.name('ingress');
      writeFileSync(join(work, 'ingress.conf'), ingressConfig.replaceAll(HOST, host).replace('http://api:8080', `http://api-${side.profile}:8080`), { mode: 0o644 });
      for (const name of [web, edge]) run.track(name);
      docker(['run', '-d', '--name', web, '--network', NET, '--network-alias', 'web', ...hardened, frontend]);
      const port = await freePort();
      docker(['create', '--name', edge, '--network', EDGE, '-p', `127.0.0.1:${port}:8443`, ...hardened, '-v', `${work}:/qa:ro`, '--entrypoint', 'nginx', frontend, '-c', '/qa/ingress.conf', '-g', 'daemon off;']);
      docker(['network', 'connect', NET, edge]);
      docker(['start', edge]);
      return { port, spki, host };
    },
    // Plain HTTP front like a port-forward to the cluster ingress: it overwrites X-Real-IP.
    async startIngress(side, frontend, work) {
      const host = new URL(side.profile === 'live' ? ORIGIN : DEMO_ORIGIN).host, name = run.name(`pf-${side.profile}`), web = run.name('web-pf');
      if (!run.names.containers.has(web)) { run.track(web); docker(['run', '-d', '--name', web, '--network', NET, '--network-alias', 'web-pf', ...hardened, frontend]); }
      writeFileSync(join(work, `${name}.conf`), ingressConfig.replaceAll(HOST, host).replace('http://api:8080', `http://api-${side.profile}:8080`).replace('http://web:8080', 'http://web-pf:8080')
        .replace('listen 8443 ssl;', 'listen 8080;').replace(/ +ssl_certificate(_key)? .*\n/g, ''), { mode: 0o644 });
      const port = await freePort();
      run.track(name);
      docker(['create', '--name', name, '--network', EDGE, '-p', `127.0.0.1:${port}:8080`, ...hardened, '-v', `${work}:/qa:ro`, '--entrypoint', 'nginx', frontend, '-c', `/qa/${name}.conf`, '-g', 'daemon off;']);
      docker(['network', 'connect', NET, name]);
      docker(['start', name]);
      return `http://127.0.0.1:${port}`;
    },
    client: (side, ip, session) => makeClient(side.target, ip, session),
    logs: side => { const out = dockerRun(['logs', side.api]); return out.stdout + out.stderr; }
  };
}
