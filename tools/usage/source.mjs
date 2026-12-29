import { DatabaseSync } from 'node:sqlite';
import { createReadStream, lstatSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { counters, canonicalTime, fail, threadId, FIELDS } from './core.mjs';
import { under } from './paths.mjs';

const metadataKeys = 'id, rollout_path, cwd, agent_path, model, reasoning_effort';
export function openSource(codexRoot, project) {
  const root = resolve(codexRoot);
  const path = under(root, join(root, 'state_5.sqlite'));
  if (!lstatSync(path).isFile())
    fail('SOURCE_UNAVAILABLE');
  const db = new DatabaseSync(path, {
    readOnly: true,
    allowExtension: false,
    timeout: 1000
  });
  try {
    db.exec('PRAGMA query_only=ON');
    for (const [table, required] of [
      ['threads', ['id', 'rollout_path', 'cwd', 'agent_path', 'model', 'reasoning_effort']],
      ['thread_spawn_edges', ['parent_thread_id', 'child_thread_id']]
    ]) {
      const actual = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name));
      if (!required.every(key => actual.has(key)))
        fail('UNSUPPORTED_SCHEMA');
    }
    function row(id) {
      threadId(id);
      const value = db.prepare(`SELECT ${metadataKeys} FROM threads WHERE id=?`).get(id);
      if (!value || value.cwd !== project)
        fail('THREAD_OUT_OF_SCOPE');
      if (!/^[a-zA-Z0-9._:-]{1,100}$/.test(value.model ?? '') || /^codex-auto-review/.test(value.model))
        fail('SYSTEM_OR_UNKNOWN_THREAD');
      if (value.agent_path !== null && !/^\/root(?:\/[a-zA-Z0-9_-]+)*$/.test(value.agent_path))
        fail('THREAD_OUT_OF_SCOPE');
      const reasoning = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(value.reasoning_effort)
        ? value.reasoning_effort
        : null;
      const rollout = under(root, value.rollout_path);
      under(join(root, 'sessions'), rollout);
      if (!lstatSync(rollout).isFile())
        fail('SOURCE_UNAVAILABLE');
      return {
        id: value.id,
        path: rollout,
        agentPath: value.agent_path,
        model: value.model,
        reasoning
      };
    }
    function related(rootId, childId) {
      const seen = new Set();
      let queue = [rootId];
      while (queue.length) {
        const id = queue.shift();
        if (seen.has(id))
          continue;
        if (seen.size >= 1000)
          fail('RELATION_LIMIT');
        seen.add(id);
        const thread = db.prepare('SELECT cwd FROM threads WHERE id=?').get(id);
        if (thread?.cwd !== project)
          continue;
        if (id === childId)
          return true;
        queue.push(...db.prepare('SELECT child_thread_id FROM thread_spawn_edges WHERE parent_thread_id=?').all(id).map(row => row.child_thread_id));
      }
      return false;
    }
    return {
      row,
      related,
      close: () => db.close()
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function snapshot(thread, project) {
  const warnings = new Set();
  let identity = false, last = null, lastEventAt = null, complete = false, counterInvalid = false;
  let totalBytes = 0;
  const stream = createReadStream(thread.path, { encoding: 'utf8' });
  const lines = createInterface({
    input: stream,
    crlfDelay: Infinity
  });
  try {
    for await (const line of lines) {
      totalBytes += Buffer.byteLength(line);
      if (totalBytes > 512 * 1024 * 1024 || line.length > 32 * 1024 * 1024)
        fail('SOURCE_SIZE_LIMIT');
      let event;
      try {
        event = JSON.parse(line);
      }
      catch {
        warnings.add('partial_line');
        continue;
      }
      if (event.type === 'session_meta') {
        if (event.payload?.id !== thread.id || event.payload?.cwd !== project)
          fail('SOURCE_IDENTITY_MISMATCH');
        identity = true;
      }
      if (event.type !== 'event_msg')
        continue;
      // Lifecycle event names only; message/tool/reasoning bodies are never extracted.
      if (['task_started', 'turn_started'].includes(event.payload?.type))
        complete = false;
      if (['task_complete', 'turn_complete'].includes(event.payload?.type))
        complete = true;
      if (event.payload?.type !== 'token_count')
        continue;
      let timestamp;
      try {
        timestamp = canonicalTime(event.timestamp);
      }
      catch {
        warnings.add('invalid_event_time');
        continue;
      }
      let value;
      try {
        value = counters(event.payload?.info?.total_token_usage);
      }
      catch {
        counterInvalid = true;
        warnings.add('invalid_counter');
        continue;
      }
      if (!value)
        continue;
      if (lastEventAt && Date.parse(timestamp) < Date.parse(lastEventAt)) {
        warnings.add('invalid_event_time');
        counterInvalid = true;
        continue;
      }
      if (last && FIELDS.some(key => last[key] != null && value[key] != null && value[key] < last[key]))
        warnings.add('counter_decreased');
      last = value;
      lastEventAt = timestamp;
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  if (!identity)
    fail('SOURCE_IDENTITY_MISMATCH');
  return {
    at: new Date().toISOString(),
    lastEventAt,
    counters: counterInvalid ? null : last,
    complete,
    warnings: [...warnings]
  };
}
