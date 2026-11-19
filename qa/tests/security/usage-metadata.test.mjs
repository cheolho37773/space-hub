import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, appendFileSync, rmSync, symlinkSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { openSource, snapshot } from '../../../tools/usage/source.mjs';
import { difference, FIELDS } from '../../../tools/usage/core.mjs';
import { execute, publicReport } from '../../../tools/usage/service.mjs';

const artifacts = resolve('qa/artifacts/OPS01');
const marker = 'QA_SYNTHETIC_PRIVATE_BODY';
const iso = '2026-11-17T00:00:00.000Z';
const counts = value => Object.fromEntries(FIELDS.map(key => [key, value]));
function fixture(t) {
  const home = join(artifacts, randomUUID()), project = join(home, 'project'), codex = join(home, 'codex');
  mkdirSync(project, { recursive: true });
  mkdirSync(join(codex, 'sessions'), { recursive: true });
  const db = new DatabaseSync(join(codex, 'state_5.sqlite'));
  db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY, rollout_path TEXT, cwd TEXT, agent_path TEXT, model TEXT, reasoning_effort TEXT); CREATE TABLE thread_spawn_edges(parent_thread_id TEXT, child_thread_id TEXT);');
  const handles = [];
  t.after(() => {
    for (const source of handles) source.close();
    db.close();
    rmSync(home, { recursive: true, force: true });
  });
  function add({ parent, cwd = project, agentPath = null } = {}) {
    const id = randomUUID(), path = join(codex, 'sessions', `${id}.jsonl`);
    db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(id, path, cwd, agentPath, 'gpt-6.1-sol', 'high');
    if (parent) db.prepare('INSERT INTO thread_spawn_edges VALUES(?,?)').run(parent, id);
    writeFileSync(path, `${JSON.stringify({ type: 'session_meta', payload: { id, cwd, base_instructions: marker } })}\n`);
    event({ path }, { type: 'token_count', info: { total_token_usage: counts(10) } });
    event({ path }, { type: 'task_complete', last_agent_message: marker });
    return { id, path };
  }
  function event(thread,
    payload,
    timestamp = iso) { appendFileSync(thread.path, `${JSON.stringify({ type: 'event_msg', timestamp, payload })}\n`); }
  function source() {
    const value = openSource(codex, project);
    handles.push(value);
    return value;
  }
  return { home, codex, project, db, add, event, source };
}
const start = (feature, id, env) => execute({ command: 'start', feature, 'root-thread-id': id }, env);
const register = (feature, id, env) => execute({ command: 'register', feature, 'thread-id': id, role: 'qa' }, env);

test('QA time metadata cannot carry unvalidated body text into snapshots or reports',
  async t => {
    const f = fixture(t), root = f.add(), source = f.source();
    const unvalidatedTime = `2026-11-18 (${marker})`;
    assert.equal(Number.isFinite(Date.parse(unvalidatedTime)), true, 'fixture must exercise permissive date parsing');
    f.event(root, { type: 'token_count', info: { total_token_usage: counts(20) } }, unvalidatedTime);
    const value = await snapshot(source.row(root.id), f.project);
    assert.equal(JSON.stringify(value).includes(marker), false, 'snapshot must not retain non-time input');
    let result;
    try { result = publicReport({ feature: 'OPS11', startedAt: unvalidatedTime, finishedAt: iso, entries: [] }); }
    catch (error) { assert.equal(error.code, 'INVALID_RECORD', 'only sanitized record rejection is acceptable'); }
    if (result) assert.equal(JSON.stringify(result).includes(marker), false, 'report must reject or canonicalize stored time fields');
  });

test('QA skipped invalid-time usage cannot be presented as measured completeness',
  async t => {
    const f = fixture(t), root = f.add(), source = f.source();
    const baseline = await snapshot(source.row(root.id), f.project);
    f.event(root, { type: 'token_count', info: { total_token_usage: counts(100) } }, 'invalid-time');
    f.event(root, { type: 'task_complete' });
    const ending = await snapshot(source.row(root.id), f.project);
    assert.ok(ending.warnings.includes('invalid_event_time'));
    assert.notEqual(difference(baseline, ending).status, 'measured', 'discarded usage event must reduce completeness');
  });

test('QA concurrent starts cannot assign one root to overlapping active features',
  async t => {
    const f = fixture(t), root = f.add(), env = { project: f.project, source: f.source() };
    const results = await Promise.allSettled([start('OPS21', root.id, env), start('OPS22', root.id, env)]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1, 'exclusive root ownership is required');
  });

test('QA overlapping root and child registrations cannot duplicate one thread across features',
  async t => {
    const f = fixture(t), root = f.add(), child = f.add({ parent: root.id, agentPath: '/root' });
    const env = { project: f.project, source: f.source() };
    await start('OPS31', root.id, env);
    await start('OPS32', child.id, env);
    await assert.rejects(() => register('OPS31', child.id, env), undefined, 'already active root cannot be registered elsewhere');
  });

test('QA source symlinks and cross-project graph bridges are excluded',
  async t => {
    const f = fixture(t), root = f.add(), bridge = f.add({ parent: root.id, cwd: '/synthetic-other-project' });
    const child = f.add({ parent: bridge.id, agentPath: '/root/qa' }), source = f.source();
    assert.equal(source.related(root.id, child.id), false);
    const alias = join(f.codex, 'sessions', 'alias.jsonl');
    symlinkSync(root.path, alias);
    f.db.prepare('UPDATE threads SET rollout_path=? WHERE id=?').run(alias, root.id);
    assert.throws(() => source.row(root.id), /SYMLINK_REJECTED/);
  });

test('QA finish refuses preexisting final evidence before writing any final artifacts',
  async t => {
    const f = fixture(t), root = f.add(), env = { project: f.project, source: f.source() };
    await start('OPS41', root.id, env);
    const directory = join(f.project, '.cache/usage/OPS41'), path = join(directory, 'analysis.md');
    writeFileSync(path, 'synthetic prior evidence');
    await assert.rejects(() => execute({ command: 'finish', feature: 'OPS41' }, env), /RECORD_EXISTS/);
    assert.equal(readFileSync(path, 'utf8'), 'synthetic prior evidence');
    assert.equal(existsSync(join(directory, 'finish.json')), false);
    assert.equal(existsSync(join(directory, 'report.json')), false);
    assert.equal(existsSync(join(directory, '.lock')), false);
    assert.equal(existsSync(join(f.project, '.cache/usage/.lock')), false);
  });
