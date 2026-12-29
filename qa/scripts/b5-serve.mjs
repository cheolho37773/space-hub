// B5 browser fixture server: real backend on 43121 + fake Slack on 43199. Stops (cleans + restores shared rows) on stdin "close" or SIGTERM.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFakeSlack, createHarness, snapshotShared, snapshotAfter, verifyRestored, RUN_DIR } from './lib/b5-harness.mjs';
const slack = createFakeSlack();
const base = await slack.listen(43199);
const h = await createHarness({ port: 43121, slackBase: base });
const snap = await snapshotShared(h.client);
let closing = false;
async function stop() {
  if (closing) return; closing = true;
  const c = await h.close(snap);
  await slack.close();
  const ok = verifyRestored(snap, c.after);
  console.log(JSON.stringify({ event: 'B5_SERVE_CLOSED', problems: c.problems, restored: ok }));
  process.exit(c.problems.length || !ok ? 1 : 0);
}
process.on('SIGTERM', stop); process.on('SIGINT', stop);
process.stdin.setEncoding('utf8'); process.stdin.on('data', d => { if (d.includes('close')) void stop(); });
const admin = await h.createUser('admin', 'ACTIVE', 'SUPER_ADMIN');
const member = await h.createUser('member');
const pending = await h.createUser('pending', 'PENDING');
const bldg = await h.createBuilding('browser-bldg', await h.createSession(admin));
slack.addChannel('CQAB5PUB01', 'qa-b5-public'); slack.addChannel('CQAB5ADM01', 'qa-b5-admin');
slack.addUser('UQAB5BRWS1', member.email);
const member2 = await h.createUser('member2');
slack.addUser('UQAB5BRWS2', null);
import('node:http').then(({ default: http }) => http.createServer(async (req, res) => {
  if (req.url === '/backdate') await h.client.query(`UPDATE app.slack_link_challenges SET "createdAt"=now()-interval '2 minutes' WHERE "userId"=ANY($1::uuid[])`, [h.owned.userIds]);
  res.writeHead(200); res.end('{}');
}).listen(43198, '127.0.0.1'));
writeFileSync(join(RUN_DIR, 'serve.json'), JSON.stringify({ ready: true, base: h.baseUrl, slackBase: base, namespace: h.namespace, buildingId: bldg.id, buildingName: `${h.namespace} browser-bldg`,
  admin: await h.createSession(admin), member: await h.createSession(member), member2: await h.createSession(member2), pending: await h.createSession(pending) }), { mode: 0o600 });
console.log(JSON.stringify({ event: 'B5_SERVE_READY', namespace: h.namespace }));
