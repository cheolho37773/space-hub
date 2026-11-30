import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { BACKEND } from './settings.mjs';
import { createPhotoFixture } from './f21-qa-fixture.mjs';
let fixture;
let closing = false;
const ownFiles = [];
const runId = randomUUID();
const evidencePath = join(BACKEND, '.cache/F21/ui-fixture-' + runId + '.json');
async function close() {
  if (closing) return;
  closing = true;
  try {
    await fixture?.close();
    for (const file of ownFiles) await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    console.log(JSON.stringify({ event: 'F21_UI_FIXTURE_CLOSED', preserved: true }));
  } catch {
    console.error(JSON.stringify({ event: 'F21_UI_FIXTURE_CLEANUP_FAILED', values: 'hidden' }));
    process.exitCode = 1;
  }
}
try {
  if (process.argv.slice(2).join(' ') !== 'serve test') throw new Error();
  fixture = await createPhotoFixture({ port: 3001 });
  const admin = await fixture.create({ role: 'SUPER_ADMIN' }), member = await fixture.create();
  const staff = await fixture.login(admin);
  const gallery = await fixture.room(staff, 'gallery'), empty = await fixture.room(staff, 'empty');
  const directory = join(BACKEND, '.cache/F21/ui-images-' + runId);
  await mkdir(directory, { mode: 0o700 });
  const images = {};
  for (const [index, format] of ['png', 'jpeg', 'webp'].entries()) {
    const bytes = await sharp({ create: { width: 960, height: 540, channels: 3, background: ['#52736f', '#9a7450', '#606e92'][index] } })
      .composite([{ input: Buffer.from(`<svg width="960" height="540"><rect x="80" y="100" width="800" height="320" rx="28" fill="#dedbd2"/><rect x="160" y="180" width="640" height="140" rx="20" fill="#688986"/></svg>`) }])[format]().toBuffer();
    const file = join(directory, 'synthetic.' + (format === 'jpeg' ? 'jpg' : format));
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    ownFiles.push(file); images[format] = file;
    if (index < 2) {
      const uploaded = await fixture.upload(staff, gallery, bytes, index + 1, { filename: 'synthetic.' + (format === 'jpeg' ? 'jpg' : format), type: 'image/' + format });
      assert.equal(uploaded.status, 201);
    }
  }
  const state = {
    purpose: 'Synthetic F21 UI/QA fixture only; private credentials must never be printed or included in screenshots',
    target: 'test', pid: process.pid, startedAt: new Date().toISOString(), origin: fixture.origin,
    admin: { id: admin.id, email: admin.email, password: admin.password, syntheticMfaSeed: fixture.syntheticMfaSeed(admin) },
    member: { id: member.id, email: member.email, password: member.password },
    gallery, empty, images
  };
  await writeFile(evidencePath, JSON.stringify(state, null, 2), { flag: 'wx', mode: 0o600 });
  ownFiles.push(evidencePath);
  const ready = await fetch(fixture.origin + '/api/health/ready', { signal: AbortSignal.timeout(3000) });
  assert.equal(ready.status, 200);
  console.log(JSON.stringify({ event: 'F21_UI_FIXTURE_READY', pid: process.pid, port: 3001, ready: true, privateArtifact: evidencePath, imageDirectory: directory, credentials: 'private synthetic; do not print' }));
  process.once('SIGTERM', () => { void close(); });
  process.once('SIGINT', () => { void close(); });
} catch {
  console.error(JSON.stringify({ event: 'F21_UI_FIXTURE_START_FAILED', values: 'hidden' }));
  process.exitCode = 1;
  await close();
}
