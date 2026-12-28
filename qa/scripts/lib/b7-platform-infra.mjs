// Certificates, HTTPS client and TOTP for the B7 platform check. node built-ins only.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { join } from 'node:path';
import { ORIGIN } from './b7-containers.mjs';

export const HOST = 'space-hub.jsnspace.com';
const openssl = (args, cwd) => execFileSync('openssl', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });

// One throw-away CA signs the ingress certificate (space-hub.jsnspace.com) and the fake Slack certificate (slack.com).
export function makeCertificates(dir) {
  openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=space-hub-b7-qa-ca'], dir);
  for (const [name, dns] of [['edge', HOST], ['slack', 'slack.com']]) {
    writeFileSync(join(dir, `${name}.ext`), `subjectAltName=DNS:${dns}\nbasicConstraints=CA:FALSE\n`);
    openssl(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${dns}`], dir);
    openssl(['x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', `${name}.pem`, '-days', '2', '-extfile', `${name}.ext`], dir);
  }
  for (const file of ['ca.pem', 'edge.pem', 'edge.key', 'slack.pem', 'slack.key']) chmodSync(join(dir, file), 0o644);
  const pubkey = openssl(['x509', '-pubkey', '-noout', '-in', 'edge.pem'], dir);
  const der = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'der'], { input: pubkey });
  const spki = execFileSync('openssl', ['dgst', '-sha256', '-binary'], { input: der }).toString('base64');
  return { ca: readFileSync(join(dir, 'ca.pem')), spki };
}

export const freePort = () => new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

export const ingressConfig = `worker_processes 1;
pid /tmp/nginx.pid;
error_log /dev/stderr warn;
events { worker_connections 256; }
http {
  include /etc/nginx/mime.types;
  access_log off;
  client_body_temp_path /tmp/c; proxy_temp_path /tmp/p; fastcgi_temp_path /tmp/f; uwsgi_temp_path /tmp/u; scgi_temp_path /tmp/s;
  # Test harness only: stands in for Cloudflare. The client address is taken from this header and is the only source of X-Real-IP.
  map $http_x_qa_client_ip $client { default $remote_addr; "~^[0-9a-f.:]+$" $http_x_qa_client_ip; }
  server {
    listen 8443 ssl;
    server_name ${HOST};
    ssl_certificate /qa/edge.pem;
    ssl_certificate_key /qa/edge.key;
    client_max_body_size 10m;
    resolver 127.0.0.11 valid=1s ipv6=off;
    set $api http://api:8080;
    set $web http://web:8080;
    location /api {
      proxy_pass $api;
      proxy_set_header Host $host;
      proxy_set_header X-Real-IP $client;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto http;
    }
    location / {
      proxy_pass $web;
      proxy_set_header Host $host;
      proxy_set_header X-Real-IP $client;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto http;
    }
  }
}
`;

// ---- TOTP (RFC 6238, SHA-1, 6 digits, 30 s) ---------------------------------------------------------------------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(text) {
  let bits = '';
  for (const char of text.replace(/=+$/, '').toUpperCase()) bits += B32.indexOf(char).toString(2).padStart(5, '0');
  const bytes = []; for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export const totp = (secret, step = Math.floor(Date.now() / 30000)) => {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest();
  const at = mac[19] & 15;
  return String(((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
};
// A code the server has not seen: wait for a step later than the last used one.
export async function freshCode(secret, state) {
  for (;;) {
    const step = Math.floor(Date.now() / 30000);
    if (step > (state.lastStep ?? -1)) { state.lastStep = step; return totp(secret, step); }
    await new Promise(r => setTimeout(r, 1000));
  }
}

// ---- HTTP clients -----------------------------------------------------------------------------------------------
export const cookieLog = [];
function send(options, body) {
  return new Promise((resolve, reject) => {
    const mod = options.protocol === 'http:' ? http : https;
    const req = mod.request(options, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }));
    });
    req.setTimeout(30000, () => req.destroy(new Error('REQUEST_TIMEOUT')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// via 'edge': HTTPS ingress (real TLS check against the QA CA); 'direct': backend port as with kubectl port-forward.
export function makeClient({ via, port, ca, ip, extraHeaders = {} }) {
  const jar = new Map();
  let csrf;
  const client = {
    jar,
    get csrf() { return csrf; },
    async raw(path, method = 'GET', body, headers = {}) {
      const base = via === 'edge'
        ? { protocol: 'https:', host: '127.0.0.1', port, servername: HOST, ca, headers: { Host: HOST, ...(ip ? { 'X-QA-Client-IP': ip } : {}) } }
        : { protocol: 'http:', host: '127.0.0.1', port, headers: {} };
      const response = await send({
        ...base, method, path: `/api/${path}`,
        headers: {
          ...base.headers, Connection: 'close', Origin: ORIGIN, ...extraHeaders,
          ...(jar.size ? { Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}), ...headers
        }
      }, body);
      const setCookies = [].concat(response.headers['set-cookie'] ?? []);
      for (const cookie of setCookies) {
        cookieLog.push({ via, cookie: cookie.replace(/=[^;]*/, '=<v>') });
        const pair = cookie.split(';')[0], at = pair.indexOf('=');
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1)); else jar.delete(pair.slice(0, at));
      }
      return { ...response, setCookies };
    },
    async request(path, method = 'GET', body, headers = {}) {
      const response = await client.raw(path, method, body === undefined ? undefined : JSON.stringify(body), { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers });
      const text = response.raw.toString('utf8');
      let value = null; try { value = text ? JSON.parse(text) : null; } catch { value = null; }
      const auth = value?.auth ?? value;
      if (auth?.csrfToken) csrf = auth.csrfToken;
      return { status: response.status, headers: response.headers, body: value, code: value?.error?.code, setCookies: response.setCookies };
    },
    withHeaders(extra) { const copy = makeClient({ via, port, ca, ip, extraHeaders: { ...extraHeaders, ...extra } }); for (const [name, value] of jar) copy.jar.set(name, value); copy.setCsrf(csrf); return copy; },
    setCsrf(value) { csrf = value; }
  };
  return client;
}

export function multipart(fields, file) {
  const boundary = `----qa${Math.random().toString(16).slice(2)}`;
  const parts = Object.entries(fields).map(([k, v]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`), file.bytes, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

// QA-only shim, used when defect D1 is present (the product hands frozen credential objects to the AWS SDK, which then
// throws "Cannot set properties of undefined (setting 'CREDENTIALS_CODE')"). It copies the credentials before the SDK sees them.
export const s3CredentialShim = `import { createRequire } from 'node:module';
const sdk = createRequire('/app/package.json')('@aws-sdk/client-s3');
const Original = sdk.S3Client;
class Patched extends Original { constructor(config) { super({ ...config, credentials: config?.credentials ? { ...config.credentials } : config?.credentials }); } }
Object.defineProperty(sdk, 'S3Client', { value: Patched, writable: true, configurable: true, enumerable: true });
`;
