import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

export const QA_ROOT = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
export const TARGETS = Object.freeze({ api: 'http://127.0.0.1:3001', web: 'http://127.0.0.1:5174', dbPort: 15433 });
const artifactRoot = join(QA_ROOT, 'artifacts', 'F04');
export function validateTargets({ api = TARGETS.api, web = TARGETS.web } = {}) {
  // Exact strings reject user info, query, fragments, aliases and URL normalization tricks.
  if (api !== TARGETS.api || web !== TARGETS.web) throw new Error('QA_TARGET_REJECTED');
  return TARGETS;
}
export function assertQaPath(path) {
  if (!isAbsolute(path) || path.split(sep).includes('..')) throw new Error('QA_OUTPUT_REJECTED');
  const absolute = resolve(path);
  const local = relative(QA_ROOT, absolute);
  if (!local || local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error('QA_OUTPUT_REJECTED');
  if (realpathSync(QA_ROOT) !== QA_ROOT) throw new Error('QA_SYMLINK_REJECTED');
  let cursor = QA_ROOT;
  for (const part of local.split(sep)) {
    cursor = join(cursor, part);
    try { if (lstatSync(cursor).isSymbolicLink()) throw new Error('QA_SYMLINK_REJECTED'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return absolute;
}
export function validateOutput(path) {
  const absolute = assertQaPath(path);
  if (dirname(absolute) !== artifactRoot || !/^[A-Za-z0-9][A-Za-z0-9_-]{5,100}$/.test(absolute.slice(artifactRoot.length + 1))) throw new Error('QA_OUTPUT_REJECTED');
  try {
    lstatSync(absolute);
    throw new Error('QA_OUTPUT_EXISTS');
  }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return absolute;
}
export function parseOptions(args) {
  const options = {};
  for (const arg of args) {
    const match = /^--(api|web|output)=(.+)$/.exec(arg);
    if (!match || Object.hasOwn(options, match[1])) throw new Error('QA_OPTION_REJECTED');
    options[match[1]] = match[2];
  }
  validateTargets(options);
  if (options.output) validateOutput(options.output);
  return options;
}
export function createRunDirectory(output) {
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}_${randomUUID()}`;
  const directory = validateOutput(output ?? join(artifactRoot, runId));
  mkdirSync(artifactRoot, { recursive: true, mode: 0o700 });
  assertQaPath(directory);
  mkdirSync(directory, { mode: 0o700 }); // exclusive creation; existing evidence is never reused
  return { runId, directory };
}
