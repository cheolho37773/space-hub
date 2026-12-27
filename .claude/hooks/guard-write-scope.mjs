#!/usr/bin/env node
// PreToolUse hook: blocks Edit/Write/NotebookEdit outside the allowed project-relative prefixes.
// Usage (agent frontmatter): node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard-write-scope.mjs" backend/ .cache/runs/

import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';

const allowed = process.argv.slice(2);

function deny(reason) {
  process.stderr.write(`[guard-write-scope] ${reason}\n`);
  process.exit(2);
}

let payload;

try {
  payload = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  deny('hook input could not be parsed; write blocked');
}

const input = payload.tool_input ?? {};
const target = input.file_path ?? input.notebook_path ?? input.path;

if (!target) {
  process.exit(0);
}

const root = process.env.CLAUDE_PROJECT_DIR ?? payload.cwd ?? process.cwd();
const rel = relative(root, resolve(root, target)).split(sep).join('/');

if (rel.startsWith('../') || rel === '..') {
  deny(`outside project: ${target}`);
}

const ok = allowed.some(prefix => {
  const normalized = prefix.replace(/^\.\//, '');

  return normalized.endsWith('/')
    ? rel.startsWith(normalized)
    : rel === normalized;
});

if (!ok) {
  deny(`"${rel}" is outside this agent's write scope (${allowed.join(', ')}). Ask the PM instead.`);
}

process.exit(0);
