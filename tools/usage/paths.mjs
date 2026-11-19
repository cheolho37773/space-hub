import {
  lstatSync,
  realpathSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  openSync,
  closeSync,
  unlinkSync,
  chmodSync
} from 'node:fs';
import { resolve, relative, isAbsolute, sep, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { featureId, fail } from './core.mjs';

export function under(base, target) {
  const root = resolve(base), path = resolve(target), local = relative(root, path);
  if (local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local))
    fail('PATH_REJECTED');
  if (realpathSync(root) !== root)
    fail('SYMLINK_REJECTED');
  let current = root;
  for (const part of local.split(sep).filter(Boolean)) {
    current = join(current, part);
    try {
      if (lstatSync(current).isSymbolicLink())
        fail('SYMLINK_REJECTED');
    }
    catch (error) {
      if (error.code !== 'ENOENT')
        throw error;
    }
  }
  return path;
}

export function ignored(project, path) {
  const check = spawnSync(
    'git',
    ['check-ignore', '--quiet', '--no-index', '--', relative(project, path)],
    {
      cwd: project,
      encoding: 'utf8'
    }
  );
  const tracked = spawnSync(
    'git',
    ['ls-files', '--error-unmatch', '--', relative(project, path)],
    {
      cwd: project,
      encoding: 'utf8'
    }
  );
  if (check.status !== 0 || tracked.status !== 1)
    fail('OUTPUT_NOT_IGNORED');
}

export function makeDirectory(project, path) {
  under(project, path);
  mkdirSync(path, {
    recursive: true,
    mode: 0o700
  });
  under(project, path);
  chmodSync(path, 0o700);
}

export function featureDirectory(project, feature) {
  const path = under(project, join(project, '.cache', 'usage', featureId(feature)));
  ignored(project, join(path, 'report.json'));
  return path;
}

export function writeNew(project, path, value, json = true) {
  under(project, path);
  ignored(project, path);
  writeFileSync(path, json ? `${JSON.stringify(value, null, 2)}\n` : value, {
    flag: 'wx',
    mode: 0o600
  });
}

export function readJson(project, path) {
  under(project, path);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024)
    fail('INVALID_RECORD');
  return JSON.parse(readFileSync(path, 'utf8'));
}

export async function locked(project, directory, run) {
  const path = under(project, join(directory, '.lock'));
  ignored(project, path);
  const fd = openSync(path, 'wx', 0o600);
  try {
    return await run();
  }
  finally {
    closeSync(fd);
    unlinkSync(path);
  }
}
