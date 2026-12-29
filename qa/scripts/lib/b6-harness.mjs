// B6 QA support: programmable loopback Slack front (wraps the B5 fake) and small helpers. Synthetic data only.
import http from 'node:http';
import { FAKE_TOKEN } from './b5-harness.mjs';

// Front server: chat.postMessage / conversations.open are handled here (scripted), every other method is forwarded to the B5 fake.
export async function createFront(upstreamBase) {
  const state = {
    requests: [], posts: [], opens: [], authHeaders: new Set(), queue: [], onOpen: null, onPost: null, postCalls: 0
  };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', async () => {
      const method = req.url.replace(/^\//, '').split('?')[0];
      const params = Object.fromEntries(new URLSearchParams(raw));
      state.requests.push({ method, at: Date.now() });
      state.authHeaders.add(req.headers.authorization ?? '');
      const send = (status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
      try {
        if (method === 'conversations.open') {
          state.opens.push(params.users);
          if (state.onOpen) await state.onOpen(params.users);
          return send(200, { ok: true, channel: { id: 'D' + params.users.slice(1) } });
        }
        if (method === 'chat.postMessage') {
          state.postCalls++;
          const step = state.queue.length ? state.queue.shift() : { ok: true };
          if (state.onPost) await state.onPost(params);
          if (step.http) return send(step.http, {}, step.retryAfter ? { 'retry-after': String(step.retryAfter) } : {});
          if (step.error) return send(200, { ok: false, error: step.error });
          state.posts.push({ channel: params.channel, text: params.text, at: Date.now() });
          return send(200, { ok: true });
        }
        const upstream = await fetch(upstreamBase + '/' + method, {
          method: 'POST', body: raw, headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: req.headers.authorization ?? '' }
        });
        const text = await upstream.text();
        const headers = { 'content-type': 'application/json' };
        const scopes = upstream.headers.get('x-oauth-scopes');
        if (scopes) headers['x-oauth-scopes'] = scopes;
        res.writeHead(upstream.status, headers);
        res.end(text);
      } catch { res.writeHead(500); res.end('{}'); }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base, state,
    reset() { state.posts.length = 0; state.opens.length = 0; state.requests.length = 0; state.queue.length = 0; state.onOpen = null; state.onPost = null; state.postCalls = 0; },
    script(...steps) { state.queue.push(...steps); },
    close: () => new Promise(r => server.close(() => r()))
  };
}
export { FAKE_TOKEN };

// Seoul calendar helpers (D-72). dayOffset counts Seoul days from today.
export function seoulDay(dayOffset) {
  const now = new Date(Date.now() + 9 * 3600000 + dayOffset * 86400000);
  return now.toISOString().slice(0, 10);
}
export const at = (dayOffset, hh, mm = '00') => `${seoulDay(dayOffset)}T${String(hh).padStart(2, '0')}:${mm}:00+09:00`;
