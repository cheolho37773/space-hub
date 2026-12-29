// Fake Slack and fake Google for the B8 release check. One container, one test-CA certificate whose names are
// slack.com, accounts.google.com, oauth2.googleapis.com and www.googleapis.com (Docker network aliases point here).
// Control and inspection go through /__qa/* on the same HTTPS port (published on the host for the harness only).
// Google: authorization endpoint (auto-consent, identity picked by the harness), token endpoint (PKCE, one-time codes,
// RS256 id_token with variants for forgery tests) and JWKS. Every id_token is signed with a throw-away key.
import https from 'node:https';
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const TEAM = process.env.FAKE_TEAM, CLIENT_ID = process.env.FAKE_CLIENT_ID;
const CHANNELS = { CQAB8ADMIN1: 'qa-b8-admin', CQAB8PUBLIC1: 'qa-b8-public' };
const b64 = value => Buffer.from(value).toString('base64url');
const good = generateKeyPairSync('rsa', { modulusLength: 2048 });
const evil = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...good.publicKey.export({ format: 'jwk' }), kid: 'qa-good', use: 'sig', alg: 'RS256' };
const messages = [], events = [], usedCodes = new Set();
let postMode = 'ok';
let identity = { sub: 'qa-sub-default', email: 'qa@example.com', ev: true, variant: 'ok' };

function idToken(claims, key, kid) {
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = b64(JSON.stringify(claims));
  const sign = createSign('RSA-SHA256').update(`${head}.${body}`).sign(key.privateKey);
  return `${head}.${body}.${b64(sign)}`;
}
const slackUser = id => ({ id, team_id: TEAM, deleted: false, is_bot: false, is_restricted: /^UGUEST/.test(id) });
const userId = email => (/^guest/.test(email) ? 'UGUEST' : 'U') + createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 9).toUpperCase();

const server = https.createServer({ key: readFileSync('/qa/edge.key'), cert: readFileSync('/qa/edge.pem') }, (req, res) => {
  let raw = '';
  req.on('data', chunk => { raw += chunk; });
  req.on('end', () => {
    const url = new URL(req.url, 'https://fake.invalid');
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    const json = (body, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    const form = Object.fromEntries(new URLSearchParams(raw));

    if (url.pathname === '/__qa/identity' && req.method === 'POST') { identity = { ...identity, ...JSON.parse(raw) }; return json({ ok: true }); }
    if (url.pathname === '/__qa/mode' && req.method === 'POST') { postMode = JSON.parse(raw).post; return json({ ok: true, postMode }); }
    if (url.pathname === '/__qa/messages') return json(messages);
    if (url.pathname === '/__qa/events') return json(events);

    if (host === 'accounts.google.com' && url.pathname === '/o/oauth2/v2/auth') {
      const q = url.searchParams;
      const ok = q.get('client_id') === CLIENT_ID && q.get('response_type') === 'code' && q.get('code_challenge_method') === 'S256' && q.get('state') && q.get('nonce') && q.get('code_challenge')
        && q.get('redirect_uri') === 'https://space-hub.jsnspace.com/api/auth/google/callback' && /openid/.test(q.get('scope') ?? '');
      events.push({ at: 'auth', ok: Boolean(ok), scope: q.get('scope'), prompt: q.get('prompt') });
      if (!ok) return json({ error: 'invalid_request' }, 400);
      const code = b64(JSON.stringify({ n: q.get('nonce'), c: q.get('code_challenge'), id: identity, r: randomBytes(6).toString('hex') }));
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('state', q.get('state')); back.searchParams.set('code', code);
      res.writeHead(302, { location: back.href }); return res.end();
    }
    if (host === 'oauth2.googleapis.com' && url.pathname === '/token') {
      let grant;
      try { grant = JSON.parse(Buffer.from(form.code ?? '', 'base64url').toString()); } catch { grant = null; }
      if (!grant || form.grant_type !== 'authorization_code') { events.push({ at: 'token', result: 'bad_request' }); return json({ error: 'invalid_grant' }, 400); }
      if (usedCodes.has(form.code)) { events.push({ at: 'token', result: 'code_reuse' }); return json({ error: 'invalid_grant' }, 400); }
      usedCodes.add(form.code);
      const verifierOk = createHash('sha256').update(form.code_verifier ?? '').digest('base64url') === grant.c;
      events.push({ at: 'token', result: verifierOk ? 'ok' : 'pkce_mismatch', variant: grant.id.variant });
      if (!verifierOk) return json({ error: 'invalid_grant' }, 400);
      const now = Math.floor(Date.now() / 1000), who = grant.id;
      const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: who.sub, email: who.email, email_verified: who.ev, nonce: grant.n, iat: now, exp: now + 3600, azp: CLIENT_ID };
      if (who.variant === 'badnonce') claims.nonce = 'forged-nonce';
      if (who.variant === 'badaud') { claims.aud = 'someone-else.apps.googleusercontent.com'; delete claims.azp; }
      if (who.variant === 'badiss') claims.iss = 'https://evil.example';
      if (who.variant === 'expired') { claims.iat = now - 7200; claims.exp = now - 3600; }
      const token = who.variant === 'badsig' ? idToken(claims, evil, 'qa-good') : idToken(claims, good, 'qa-good');
      return json({ access_token: randomBytes(8).toString('hex'), token_type: 'Bearer', expires_in: 3600, id_token: token });
    }
    if (host === 'www.googleapis.com' && url.pathname === '/oauth2/v3/certs') return json({ keys: [jwk] });

    if (host === 'slack.com' && url.pathname.startsWith('/api/')) {
      const method = url.pathname.slice(5);
      const send = (body, headers = {}) => json(body, 200, headers);
      if (!/^Bearer xoxb-qa-/.test(String(req.headers.authorization ?? '')) && !/xoxb-qa-/.test(raw)) return send({ ok: false, error: 'invalid_auth' });
      if (method === 'auth.test') return send({ ok: true, team_id: TEAM, team: 'qa-b8', user_id: 'UQAB8BOT001' }, { 'x-oauth-scopes': 'chat:write,im:write,users:read,users:read.email,channels:read,groups:read' });
      if (method === 'conversations.info') return send(CHANNELS[form.channel] ? { ok: true, channel: { id: form.channel, name: CHANNELS[form.channel], is_archived: false, is_member: true, is_ext_shared: false } } : { ok: false, error: 'channel_not_found' });
      if (method === 'users.lookupByEmail') return send(/^nobody/.test(form.email ?? '') ? { ok: false, error: 'users_not_found' } : { ok: true, user: slackUser(userId(form.email)) });
      if (method === 'users.info') return send({ ok: true, user: slackUser(form.user) });
      if (method === 'conversations.open') return send({ ok: true, channel: { id: 'D' + String(form.users).slice(1) } });
      if (method === 'chat.postMessage' && postMode === 'fail') { events.push({ at: 'post', result: 'refused' }); return send({ ok: false, error: 'service_unavailable' }); }
      if (method === 'chat.postMessage') { messages.push({ channel: form.channel, text: form.text, unfurl: [form.unfurl_links, form.unfurl_media], at: Date.now() }); return send({ ok: true }); }
      return send({ ok: false, error: 'unknown_method' });
    }
    return json({ error: 'not_found' }, 404);
  });
});
server.listen(443, '0.0.0.0', () => console.log(JSON.stringify({ listening: true })));
