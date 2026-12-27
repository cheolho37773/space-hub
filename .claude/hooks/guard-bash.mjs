#!/usr/bin/env node
// PreToolUse hook for Bash: blocks destructive DB commands and unsafe git push forms
// regardless of letter case or argument order. Complements the glob deny rules in settings.json.
// Exit 2 = block. Unparseable input blocks (fail closed).

import { readFileSync } from 'node:fs';

function deny(reason) {
  process.stderr.write(`[guard-bash] blocked: ${reason}\n`);
  process.exit(2);
}

const SQL_RULES = [
  [/\bdrop\s+(database|schema|table|owned)\b/i, 'DROP DATABASE/SCHEMA/TABLE/OWNED'],
  [/\btruncate\b/i, 'TRUNCATE'],
  [/\bdelete\s+from\s+[\w."]+\s*(;|'|"|$)/i, 'DELETE without WHERE'],
  [/\bprisma\s+migrate\s+reset\b/i, 'prisma migrate reset'],
  [/\bprisma\s+db\s+push\b/i, 'prisma db push']
];

const PROTECTED = new Set(['main', 'dev', 'refs/heads/main', 'refs/heads/dev']);

function checkPush(segment) {
  const tokens = segment.trim().split(/\s+/);
  const pushAt = tokens.findIndex((token, i) => token === 'push' && tokens.slice(0, i).includes('git'));

  if (pushAt < 0) {
    return;
  }

  const args = tokens.slice(pushAt + 1);

  for (const arg of args) {
    if (/^(-f|--force.*|-d|--delete|--mirror|--prune)$/.test(arg) || /^-[a-z]*[fd][a-z]*$/.test(arg)) {
      deny(`git push option ${arg}`);
    }

    if (arg.startsWith('+')) {
      deny(`forced refspec ${arg}`);
    }

    if (arg.startsWith(':')) {
      deny(`branch deletion refspec ${arg}`);
    }
  }

  const positional = args.filter(arg => !arg.startsWith('-'));

  for (const ref of positional.slice(1)) {
    const destination = ref.includes(':') ? ref.split(':').pop() : ref;

    if (PROTECTED.has(destination)) {
      deny(`push to protected branch ${destination}`);
    }
  }
}

try {
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  const command = payload?.tool_input?.command;

  if (typeof command !== 'string') {
    deny('command missing');
  }

  for (const [pattern, label] of SQL_RULES) {
    if (pattern.test(command)) {
      deny(label);
    }
  }

  for (const segment of command.split(/&&|\|\||;|\||\n/)) {
    checkPush(segment);
  }

  process.exit(0);
} catch (error) {
  deny(`hook error (${error?.name ?? 'unknown'})`);
}
