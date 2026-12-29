// 수용 시험 공통 도구. Node 내장 모듈만 쓴다. 비밀값·쿠키·응답 본문은 상태 파일에만 두고 화면에 내지 않는다.
import { createHmac, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const REPO = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '../..'));
export const hex = bytes => randomBytes(bytes).toString('hex');

// 화면에 그대로 내도 되는 오류. 다른 예외의 원문은 출력하지 않는다.
export class Stop extends Error { }

// ---- 상태 파일 ----------------------------------------------------------------------------------------------------
export function openState(dir) {
  if (!isAbsolute(dir)) throw new Stop('--state는 절대 경로여야 합니다.');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const inside = relative(REPO, realpathSync(dir));
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) throw new Stop('--state는 저장소 밖의 폴더여야 합니다.');
  chmodSync(dir, 0o700);

  const file = join(dir, 'state.json');
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { runId: hex(4), operator: {}, members: {}, ids: {}, done: {} };
  const save = () => {
    writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 1), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };
  save();
  return { data, save };
}

// 최초 운영자 Job에 넣은 것과 같은 `이름=값` 파일에서 필요한 두 값만 읽는다.
export function readOperatorFile(path) {
  if (!path || !isAbsolute(path)) throw new Stop('--operator-file에 절대 경로를 넣어 주세요.');
  if (!existsSync(path)) throw new Stop('--operator-file을 찾을 수 없습니다.');
  if (lstatSync(path).mode & 0o077) throw new Stop('--operator-file 권한을 600으로 바꿔 주세요.');
  const values = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const at = line.indexOf('=');
    if (at > 0) values[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  if (!values.BOOTSTRAP_EMAIL || !values.BOOTSTRAP_PASSWORD) throw new Stop('--operator-file에 BOOTSTRAP_EMAIL과 BOOTSTRAP_PASSWORD가 필요합니다.');
  return { email: values.BOOTSTRAP_EMAIL, password: values.BOOTSTRAP_PASSWORD };
}

// ---- TOTP(RFC 6238, SHA-1, 6자리, 30초) ----------------------------------------------------------------------------
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(text) {
  let bits = '';
  for (const char of text.replace(/=+$/, '').toUpperCase()) bits += BASE32.indexOf(char).toString(2).padStart(5, '0');
  const bytes = [];
  for (let at = 0; at + 8 <= bits.length; at += 8) bytes.push(parseInt(bits.slice(at, at + 8), 2));
  return Buffer.from(bytes);
}

export function totp(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

// 서버는 같은 코드를 두 번 받지 않는다. 마지막으로 쓴 30초 구간보다 뒤의 구간이 될 때까지 기다린다.
export async function freshCode(state) {
  const operator = state.data.operator;
  for (;;) {
    const step = Math.floor(Date.now() / 30_000);
    if (step > (operator.lastStep ?? -1)) {
      operator.lastStep = step;
      state.save();
      return totp(operator.mfaSecret, step);
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

// ---- HTTP ---------------------------------------------------------------------------------------------------------
export function target(options) {
  const url = new URL(options.base);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || !url.port || url.pathname !== '/' || url.search || url.username) {
    throw new Stop('--base는 http://127.0.0.1:<포트> 형식의 port-forward 주소만 받습니다.');
  }
  return { port: Number(url.port), host: options.host, origin: `https://${options.host}`, ipHeader: options['ip-header'] };
}

function send(options, body) {
  return new Promise((resolve, reject) => {
    let answered = false;
    const request = http.request(options, response => {
      answered = true;
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, raw: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    request.setTimeout(40_000, () => request.destroy(new Error('TIMEOUT')));
    // 한도를 넘은 업로드는 서버가 응답한 뒤 연결을 끊는다. 응답을 이미 받기 시작했으면 쓰기 오류는 무시한다.
    request.on('error', error => { if (!answered) reject(error); });
    request.end(body);
  });
}

export const cookies = [];

// session은 상태 파일에 저장되는 { cookies, csrf } 객체다. port-forward는 http라서 Secure 쿠키를 Cookie 헤더로 직접 보낸다.
export function makeClient(to, ip, session = { cookies: {}, csrf: null }) {
  async function raw(path, method = 'GET', body, headers = {}) {
    const cookie = Object.entries(session.cookies).map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await send({
      host: '127.0.0.1', port: to.port, method, path: `/api/${path}`,
      headers: {
        Host: to.host, Origin: to.origin, Connection: 'close', [to.ipHeader]: ip,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(session.csrf ? { 'X-CSRF-Token': session.csrf } : {}),
        ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
        ...headers
      }
    }, body);
    for (const line of [].concat(response.headers['set-cookie'] ?? [])) {
      const pair = line.split(';')[0], at = pair.indexOf('='), name = pair.slice(0, at), value = pair.slice(at + 1);
      cookies.push({ secure: /;\s*Secure/i.test(line), httpOnly: /;\s*HttpOnly/i.test(line), lax: /;\s*SameSite=Lax/i.test(line) });
      if (value) session.cookies[name] = value; else delete session.cookies[name];
    }
    return response;
  }

  async function request(path, method = 'GET', body, headers = {}) {
    const response = await raw(path, method, body === undefined ? undefined : JSON.stringify(body), {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers
    });
    let value = null;
    try { value = JSON.parse(response.raw.toString('utf8')); } catch { /* 본문이 없거나 JSON이 아님 */ }
    const csrf = value?.auth?.csrfToken ?? value?.csrfToken;
    if (csrf) session.csrf = csrf;
    return { status: response.status, headers: response.headers, body: value, code: value?.error?.code };
  }

  return { session, raw, request };
}

export function multipart(fields, file) {
  const boundary = `----acceptance${hex(8)}`;
  const parts = Object.entries(fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`),
    file.bytes, Buffer.from(`\r\n--${boundary}--\r\n`)
  );
  return { body: Buffer.concat(parts), headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` } };
}

// ---- 합성 PNG(외부 파일 없이 만든다) --------------------------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = CRC[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function syntheticPng(width = 640, height = 480) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([x & 255, y & 255, (x + y) & 255], y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- 결과 출력: 항목 이름, 통과·실패, HTTP 상태 코드만 -------------------------------------------------------------------
export function makeReport() {
  const counts = { PASS: 0, FAIL: 0, UNVERIFIED: 0 };
  const line = (result, id, name, statuses, note = '') => {
    counts[result]++;
    console.log(`${{ PASS: '통과', FAIL: '실패', UNVERIFIED: '확인 불가' }[result]}  ${id}  ${name}  [${statuses.join(' ') || '-'}]${note ? `  ${note}` : ''}`);
  };
  return {
    counts,
    // fn은 see(응답, 기대 상태, 기대 오류 코드)로 확인한다. 어긋나면 그 자리에서 실패로 끝난다.
    async check(id, name, fn) {
      const statuses = [];
      const see = (response, status, code) => {
        statuses.push(response.status);
        if (response.status !== status) throw new Stop(`기대한 상태는 ${status}`);
        if (code && response.code !== code) throw new Stop('상태는 맞지만 오류 종류가 다름');
        return response;
      };
      const must = (condition, message) => { if (!condition) throw new Stop(message); };
      try {
        const outcome = await fn(see, must);
        if (outcome?.unverified) { line('UNVERIFIED', id, name, statuses, outcome.unverified); return false; }
        line('PASS', id, name, statuses);
        return true;
      } catch (error) {
        const note = error instanceof Stop ? error.message : /^E[A-Z]+$/.test(error?.code ?? '') ? `연결 오류 ${error.code}` : error?.message === 'TIMEOUT' ? '시간 초과' : '스크립트 오류';
        line('FAIL', id, name, statuses, note);
        return false;
      }
    }
  };
}
