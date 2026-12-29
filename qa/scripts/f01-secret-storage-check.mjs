import assert from 'node:assert/strict';
import { readFileSync, lstatSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const actualEnv = new URL('../../backend/.env', import.meta.url);
const stat = lstatSync(actualEnv);
assert.ok(stat.isFile() && !stat.isSymbolicLink());
assert.equal(stat.mode & 0o777, 0o600);
const settings = parseEnv(readFileSync(actualEnv, 'utf8'));
const secrets = ['POSTGRES_DEV_PASSWORD', 'POSTGRES_TEST_PASSWORD'].map(k => settings[k]);
assert.ok(secrets.every(v => v && v.length >= 24));
assert.ok(secrets[0] !== secrets[1], 'Passwords must differ; values hidden');
// Inspect the actual tree before constructing rg inputs. Missing optional docs
// are not test inputs. Include ignored logs; exclude dependencies and .git.
const candidates = ['AGENTS.md', 'README.md', 'frontend', 'backend', 'qa', 'docs', 'workflows', 'tools'];
const inputs = candidates.filter(path => existsSync(new URL(`../../${path}`, import.meta.url)));
const list = spawnSync('rg',
  ['--files', '--hidden', '--no-ignore', '-g', '!**/node_modules/**', '-g', '!**/.git/**', ...inputs],
  { cwd: root, encoding: 'utf8' });
assert.equal(list.status, 0, 'Repository file enumeration failed; raw output withheld');
const files = [...new Set([...list.stdout.trim().split('\n'), '.gitignore', 'backend/.env.example'])].filter(path => {
  const name = basename(path);
  return !(name === '.env' || (name.startsWith('.env.') && !name.endsWith('.example')));
});
const leaks = files.filter(path => secrets.some(secret => readFileSync(new URL(`../../${path}`, import.meta.url)).includes(Buffer.from(secret))));
assert.equal(leaks.length, 0, 'Actual password found in ordinary repository file; paths withheld');
const example = parseEnv(readFileSync(new URL('../../backend/.env.example', import.meta.url), 'utf8'));
assert.ok(Object.values(example).every(v => v.startsWith('REPLACE_WITH_')));
console.log(JSON.stringify({
  scope: 'F01-AC08-secret-storage',
  mode: '0600',
  distinctPasswords: true,
  ordinaryFilesScanned: files.length,
  logFilesScanned: files.filter(p => p.endsWith('.log')).length,
  actualPasswordMatches: leaks.length,
  examplePlaceholdersOnly: true,
  gitInitialized: existsSync(new URL('../../.git', import.meta.url)),
  gitTrackingVerified: false,
  imageBuild: 'none in F01'
}));
