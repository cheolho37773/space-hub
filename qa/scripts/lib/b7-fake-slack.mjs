// Fake Slack for the B7 platform check. Runs inside a disposable container whose network alias is `slack.com`,
// so the product keeps its fixed https://slack.com/api address. Every chat.postMessage is logged as one JSON line.
import https from 'node:https';
import { readFileSync } from 'node:fs';

const TEAM = process.env.FAKE_TEAM;
const CHANNEL = { id: 'CQAB7ADMIN1', name: 'qa-b7-admin', is_archived: false, is_member: true, is_ext_shared: false };
const server = https.createServer({ key: readFileSync('/qa/slack.key'), cert: readFileSync('/qa/slack.pem') }, (req, res) => {
  let raw = '';
  req.on('data', chunk => { raw += chunk; });
  req.on('end', () => {
    const method = req.url.replace(/^\/api\//, '').split('?')[0];
    const params = Object.fromEntries(new URLSearchParams(raw));
    const send = (body, headers = {}) => { res.writeHead(200, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    if (method === 'auth.test') return send({ ok: true, team_id: TEAM, team: 'qa-b7', user_id: 'UQAB7BOT001' }, { 'x-oauth-scopes': 'chat:write,im:write,users:read,users:read.email,channels:read,groups:read' });
    if (method === 'conversations.info') return send(params.channel === CHANNEL.id ? { ok: true, channel: CHANNEL } : { ok: false, error: 'channel_not_found' });
    if (method === 'chat.postMessage') { console.log(JSON.stringify({ post: { channel: params.channel } })); return send({ ok: true }); }
    console.log(JSON.stringify({ other: method }));
    return send({ ok: false, error: 'unknown_method' });
  });
});
server.listen(443, '0.0.0.0', () => console.log(JSON.stringify({ listening: true })));
