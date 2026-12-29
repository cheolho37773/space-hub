#!/usr/bin/env node
// PreToolUse hook: blocks Edit/Write/NotebookEdit outside the allowed project-relative patterns.
// Fails closed: any unreadable input or unexpected error blocks the write (exit 2).
// Patterns: "dir/" = prefix, "a/*/b.md" = one path segment wildcard, otherwise exact file.
// Usage (agent frontmatter): node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard-write-scope.mjs" backend/ .cache/runs/

import { readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

function deny(reason) {
  process.stderr.write(`[guard-write-scope] ${reason}\n`);
  process.exit(2);
}

function toRegExp(pattern) {
  const normalized = pattern.replace(/^\.\//, '');
  const escaped = normalized
    .split('*')
    .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]+');

  return normalized.endsWith('/')
    ? new RegExp(`^${escaped}`)
    : new RegExp(`^${escaped}$`);
}

try {
  const allowed = process.argv.slice(2);

  if (allowed.length === 0) {
    deny('no allowed write scope configured; write blocked');
  }

  const payload = JSON.parse(readFileSync(0, 'utf8'));

  if (!payload || typeof payload !== 'object') {
    deny('hook input is not an object; write blocked');
  }

  const input = payload.tool_input;

  if (!input || typeof input !== 'object') {
    deny('tool_input missing; write blocked');
  }

  const target = input.file_path ?? input.notebook_path;

  if (typeof target !== 'string' || target.trim() === '') {
    deny('target path missing or not a string; write blocked');
  }

  const root = process.env.CLAUDE_PROJECT_DIR;

  if (typeof root !== 'string' || !isAbsolute(root)) {
    deny('CLAUDE_PROJECT_DIR unavailable; write blocked');
  }

  const rel = relative(root, resolve(root, target)).split(sep).join('/');

  if (rel === '' || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) {
    deny(`outside project: ${target}`);
  }

  if (!allowed.some(pattern => toRegExp(pattern).test(rel))) {
    deny(`"${rel}" is outside this agent's write scope (${allowed.join(', ')}). Ask the PM instead.`);
  }

  process.exit(0);
} catch (error) {
  deny(`hook error (${error?.name ?? 'unknown'}); write blocked`);
}
