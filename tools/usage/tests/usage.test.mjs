import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import {
  mkdirSync,
  writeFileSync,
  appendFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  statSync,
  existsSync
} from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { counters, difference, parseArgs } from '../core.mjs';
import { under, featureDirectory, writeNew } from '../paths.mjs';
import { openSource, snapshot } from '../source.mjs';
import { execute } from '../service.mjs';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sentinel = 'OPS01_PRIVATE_BODY_SENTINEL';
let sequence = 0;
const totals = value => ({
  input_tokens: value,
  cached_input_tokens: Math.floor(value / 2),
  cache_write_input_tokens: 0,
  output_tokens: value,
  reasoning_output_tokens: Math.floor(value / 2),
  total_tokens: value * 2
});
function fixture(t) {
  const home = join(project, '.cache', 'usage-tests', randomUUID());
  const codex = join(home, 'codex');
  mkdirSync(join(codex, 'sessions'), { recursive: true });
  const db = new DatabaseSync(join(codex, 'state_5.sqlite'));
  db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY, rollout_path TEXT, cwd TEXT, agent_path TEXT, model TEXT, reasoning_effort TEXT); CREATE TABLE thread_spawn_edges(parent_thread_id TEXT, child_thread_id TEXT);');
  const handles = [];
  t.after(() => {
    for (const source of handles) source.close();
    db.close();
    rmSync(home, {
      recursive: true,
      force: true
    });
  });
  function add({ parent, cwd = project, model = 'gpt-6.1-sol', agentPath = null, value = 10 } = {}) {
    const id = randomUUID(), path = join(codex, 'sessions', `${id}.jsonl`);
    db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(id, path, cwd, agentPath, model, 'high');
    if (parent)
      db.prepare('INSERT INTO thread_spawn_edges VALUES(?,?)').run(parent, id);
    const events = [
      {
        type: 'session_meta',
        payload: {
          id,
          cwd,
          base_instructions: sentinel,
          creator_account_id: sentinel
        }
      },
      {
        type: 'response_item',
        payload: { text: sentinel }
      }
    ];
    if (value !== null)
      events.push({
        type: 'event_msg',
        timestamp: new Date().toISOString(),
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: totals(value),
            last_token_usage: totals(9999)
          }
        }
      });
    events.push({
      type: 'event_msg',
      payload: {
        type: 'task_complete',
        last_agent_message: sentinel
      }
    });
    writeFileSync(path, events.map(row => JSON.stringify(row)).join('\n') + '\n');
    return {
      id,
      path
    };
  }
  function increment(thread, value, complete = true) {
    appendFileSync(
      thread.path,
      JSON.stringify({
        type: 'event_msg',
        timestamp: new Date().toISOString(),
        payload: {
          type: 'token_count',
          info: { total_token_usage: totals(value) }
        }
      }) + '\n'
    );
    appendFileSync(
      thread.path,
      JSON.stringify({
        type: 'event_msg',
        payload: { type: complete ? 'task_complete' : 'task_started' }
      }) + '\n'
    );
  }
  const source = openSource(codex, project);
  handles.push(source);
  return {
    home,
    codex,
    db,
    add,
    increment,
    source
  };
}

function feature(t) {
  const id = `OPS${process.pid}${++sequence}`;
  const directory = featureDirectory(project, id);
  assert.equal(existsSync(directory), false, 'test feature must be exclusively owned');
  t.after(() => rmSync(directory, {
    recursive: true,
    force: true
  }));
  return {
    id,
    directory
  };
}

test(
  'counter differences do not add cached/reasoning subsets or invent missing zeros',
  () => {
    const at = new Date().toISOString();
    const result = difference({
      at,
      counters: totals(10)
    }, {
      at,
      counters: totals(25),
      complete: true
    });
    assert.equal(result.counters.total_tokens, 30);
    assert.equal(result.counters.cached_input_tokens, 7);
    assert.equal(result.status, 'measured');
    assert.equal(difference(null, {
      at,
      counters: totals(25)
    }).status, 'unavailable');
    assert.ok(Object.values(difference({ counters: totals(25) }, { counters: totals(10) }).counters).every(value => value === null));
    assert.throws(() => counters({ total_tokens: Number.MAX_SAFE_INTEGER + 1 }), /INVALID_COUNTER/);
    assert.throws(() => counters({ total_tokens: -1 }), /INVALID_COUNTER/);
    assert.equal(
      difference({ counters: totals(10) }, {
        counters: totals(10),
        complete: false
      }).status,
      'provisional'
    );
  }
);

test(
  'CLI rejects extra/duplicate/path options without exposing inputs',
  () => {
    for (const args of [
      ['finish', '--feature', '../F05'],
      ['report', '--feature', 'F05', '--output', sentinel],
      ['finish', '--feature', 'F05', '--feature', 'F06'],
      ['start', '--feature', 'F05', '--root-thread-id', 'bad']
    ]) assert.throws(() => parseArgs(args));
    const result = spawnSync(
      process.execPath,
      [join(project, 'tools/usage/cli.mjs'), 'report', '--feature', sentinel],
      { encoding: 'utf8' }
    );
    assert.equal(result.status, 1);
    assert.equal(result.stderr.includes(sentinel), false);
    assert.deepEqual(JSON.parse(result.stderr), {
      status: 'blocked',
      code: 'INVALID_FEATURE'
    });
  }
);

test(
  'source is read-only, scoped by project/graph and excludes system threads',
  async t => {
    const f = fixture(t), root = f.add(), child = f.add({
      parent: root.id,
      agentPath: '/root/backend'
    });
    const other = f.add({ cwd: '/unrelated' }),
      system = f.add({
        parent: root.id,
        model: 'codex-auto-review'
      });
    assert.equal(f.source.related(root.id, child.id), true);
    assert.equal(f.source.related(root.id, other.id), false);
    assert.throws(() => f.source.row(other.id), /THREAD_OUT_OF_SCOPE/);
    assert.throws(() => f.source.row(system.id), /SYSTEM_OR_UNKNOWN_THREAD/);
    const before = createHash('sha256').update(readFileSync(join(f.codex, 'state_5.sqlite'))).digest('hex');
    const result = await snapshot(f.source.row(root.id), project);
    assert.equal(result.counters.total_tokens, 20);
    assert.equal(JSON.stringify(result).includes(sentinel), false);
    assert.equal(JSON.stringify(f.source.row(root.id)).includes(sentinel), false);
    assert.equal(createHash('sha256').update(readFileSync(join(f.codex, 'state_5.sqlite'))).digest('hex'), before);
  }
);

test(
  'JSONL identity, duplicate totals, decrease, unsafe counters and partial lines are explicit',
  async t => {
    const f = fixture(t), root = f.add();
    f.increment(root, 20);
    f.increment(root, 20);
    assert.equal((await snapshot(f.source.row(root.id), project)).counters.total_tokens, 40);
    f.increment(root, 5);
    const decreased = await snapshot(f.source.row(root.id), project);
    assert.ok(decreased.warnings.includes('counter_decreased'));
    assert.equal(difference({ counters: totals(1) }, decreased).status, 'unavailable');
    appendFileSync(
      root.path,
      JSON.stringify({
        type: 'event_msg',
        timestamp: new Date().toISOString(),
        payload: {
          type: 'token_count',
          info: { total_token_usage: { total_tokens: Number.MAX_SAFE_INTEGER + 1 } }
        }
      }) + '\n{'
    );
    const unsafe = await snapshot(f.source.row(root.id), project);
    assert.equal(unsafe.counters, null);
    assert.ok(unsafe.warnings.includes('partial_line'));
    writeFileSync(
      root.path,
      JSON.stringify({
        type: 'session_meta',
        payload: {
          id: randomUUID(),
          cwd: project
        }
      })
    );
    await assert.rejects(() => snapshot(f.source.row(root.id), project), /SOURCE_IDENTITY_MISMATCH/);
  }
);

test(
  'path guards reject escape, symlinks, tracked output and evidence overwrite',
  t => {
    const f = fixture(t);
    assert.throws(() => under(project, '/outside'), /PATH_REJECTED/);
    const link = join(f.home, 'link');
    symlinkSync(f.codex, link);
    assert.throws(() => under(project, join(link, 'other')), /SYMLINK_REJECTED/);
    assert.throws(() => writeNew(project, join(project, 'AGENTS.md'), {}), /OUTPUT_NOT_IGNORED/);
    const path = join(f.home, 'test.json');
    writeNew(project, path, { synthetic: true });
    assert.throws(() => writeNew(project, path, {}), /EEXIST/);
    assert.equal(statSync(path).mode & 0o777, 0o600);
  }
);

test(
  'start/register/finish/report preserve boundaries, privacy, permissions and evidence',
  async t => {
    const f = fixture(t),
      run = feature(t),
      root = f.add(),
      child = f.add({
        parent: root.id,
        agentPath: '/root/qa'
      });
    const env = {
      project,
      source: f.source
    };
    await execute({
      command: 'start',
      feature: run.id,
      'root-thread-id': root.id
    }, env);
    await execute({
      command: 'register',
      feature: run.id,
      'thread-id': child.id,
      role: 'qa'
    }, env);
    f.increment(root, 30);
    f.increment(child, 40);
    const report = await execute({
      command: 'finish',
      feature: run.id
    }, env);
    assert.equal(report.entries.length, 2);
    assert.equal(report.overallTotal, null);
    assert.equal(report.entries.find(row => row.role === 'orchestrator').counters.total_tokens, 40);
    assert.equal(report.entries.find(row => row.role === 'qa').counters.total_tokens, 60);
    assert.equal(JSON.stringify(report).includes(root.id), false);
    assert.equal(JSON.stringify(report).includes(sentinel), false);
    assert.equal(
      report.entries.find(row => row.role === 'qa').registrationWarning,
      'pre_registration_usage_excluded_or_unknown'
    );
    const stored = readFileSync(join(run.directory, 'report.json'), 'utf8');
    assert.equal(stored.includes(sentinel), false);
    assert.equal(statSync(run.directory).mode & 0o777, 0o700);
    assert.equal(statSync(join(run.directory, 'report.json')).mode & 0o777, 0o600);
    assert.deepEqual(await execute({
      command: 'report',
      feature: run.id
    }, { project }), report);
    await assert.rejects(() => execute({
      command: 'finish',
      feature: run.id
    }, env), /FEATURE_FINISHED/);
    await assert.rejects(
      () => execute({
        command: 'start',
        feature: run.id,
        'root-thread-id': root.id
      }, env),
      /RECORD_EXISTS/
    );
    assert.equal(readFileSync(join(run.directory, 'report.json'), 'utf8'), stored);
  }
);

test(
  'missing baseline and overlapping feature scope are not replaced with zero or duplicated',
  async t => {
    const f = fixture(t), a = feature(t), b = feature(t), root = f.add({ value: null });
    const env = {
      project,
      source: f.source
    };
    await execute({
      command: 'start',
      feature: a.id,
      'root-thread-id': root.id
    }, env);
    await assert.rejects(
      () => execute({
        command: 'start',
        feature: b.id,
        'root-thread-id': root.id
      }, env),
      /FEATURE_ALREADY_ACTIVE/
    );
    f.increment(root, 30, false);
    const result = await execute({
      command: 'finish',
      feature: a.id
    }, env);
    assert.equal(result.entries[0].status, 'unavailable');
    assert.equal(result.entries[0].counters.total_tokens, null);
  }
);

test(
  'unsupported SQLite schema is blocked without modifying the source',
  t => {
    const f = fixture(t);
    f.db.exec('DROP TABLE thread_spawn_edges');
    assert.throws(() => openSource(f.codex, project), /UNSUPPORTED_SCHEMA/);
  }
);
