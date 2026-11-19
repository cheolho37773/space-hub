import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, symlinkSync, rmSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { MembersService } from '../../../backend/dist/src/modules/members/members.service.js';
import { normalizeEmail } from '../../../backend/dist/src/modules/members/member-policy.js';
import { verifyPassword } from '../../../backend/dist/src/modules/auth/password.service.js';
import { readPrivateEnv } from '../../../backend/scripts/settings.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL'].filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
env.NODE_DISABLE_COMPILE_CACHE = '1';

test('F05 independent: malformed signup never reaches the persistence boundary',
  async () => {
    let writes = 0;
    const service = new MembersService({
      $transaction: async () => {
        writes++;
        throw new Error('PERSISTENCE_MUST_NOT_BE_REACHED');
      }
    });
    const base = { email: 'safe@space-hub.invalid', name: 'Synthetic fixture' };
    const cases = [
      { ...base, credential: { passwordHash: 'QA_PRIVATE_SENTINEL' } },
      { ...base, constructor: { role: 'SUPER_ADMIN' } },
      { ...base, email: 'safe@space-hub.invalid\r\nBcc:other@space-hub.invalid' },
      { ...base, email: 'safe\u0000@space-hub.invalid' },
      { ...base, department: 'Department\u007f' },
      JSON.parse('{"email":"safe@space-hub.invalid","name":"fixture","__proto__":{"role":"SUPER_ADMIN"}}'),
    ];
    for (const input of cases) await assert.rejects(service.createPendingMember(input), { message: 'Invalid member input' });
    assert.equal(writes, 0);
    assert.equal(normalizeEmail(`${'a'.repeat(64)}@space-hub.invalid`), `${'a'.repeat(64)}@space-hub.invalid`);
    assert.throws(() => normalizeEmail(`${'a'.repeat(65)}@space-hub.invalid`));
  });

test('F05 independent: PHC padding aliases and multibyte resource overflow fail closed',
  async () => {
    const header = '$argon2id$v=19$m=19456,t=2,p=1$';
    const salt = Buffer.alloc(16).toString('base64').replace(/=+$/, '');
    const tag = Buffer.alloc(32).toString('base64').replace(/=+$/, '');
    // Base64 trailing-bit aliases decode to the same bytes but are noncanonical.
    for (const phc of [`${header}${salt.slice(0, -1)}B$${tag}`,
    `${header}${salt}$${tag.slice(0, -1)}B`,
    `${header}${salt}==$${tag}`,
    `${header}${salt}$${tag}=`,
    `${header}${salt}$${tag}\n`]) {
      assert.equal(await verifyPassword('synthetic fixture', phc), false);
    }
    assert.equal(await verifyPassword('가'.repeat(342), `${header}${salt}$${tag}`), false);
    assert.equal(await verifyPassword({ toString() { throw new Error('MUST_NOT_COERCE'); } }, `${header}${salt}$${tag}`),
      false);
  });

test('F05 independent: private loader rejects weak permissions and symbolic links',
  () => {
    const directory = mkdtempSync(join(root, 'qa/fixtures/f05-private-'));
    const file = join(directory, '.env.synthetic');
    const link = join(directory, '.env.link');
    try {
      writeFileSync(file, 'SYNTHETIC_TEST_ONLY=fixture\n', { mode: 0o600, flag: 'wx' });
      assert.equal(readPrivateEnv(file).SYNTHETIC_TEST_ONLY, 'fixture');
      chmodSync(file, 0o644);
      assert.throws(() => readPrivateEnv(file), { message: 'Environment file requires regular-file mode 0600' });
      chmodSync(file, 0o600);
      symlinkSync(file, link);
      assert.throws(() => readPrivateEnv(link), { message: 'Environment file requires regular-file mode 0600' });
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });

test('F05 independent: CLI rejects unknown targets and extra paths without reflecting input',
  () => {
    const sentinel = 'QA_PRIVATE_SENTINEL';
    for (const args of [[],
    ['reset', 'test'],
    ['run', sentinel],
    ['run', 'test', `--input=${sentinel}`],
    ['prepare', 'constructor'],
    ['run', '../dev']]) {
      const result = spawnSync(process.execPath,
        [join(root, 'backend/scripts/bootstrap-admin.mjs'), ...args],
        { cwd: root, env, encoding: 'utf8', timeout: 5000 });
      assert.equal(result.error, undefined);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.deepEqual(JSON.parse(result.stderr),
        { event: 'BOOTSTRAP_REJECTED', code: 'BOOTSTRAP_INPUT_OR_ENVIRONMENT', values: 'hidden', state: 'preserved' });
      assert.equal(result.stderr.includes(sentinel), false);
      assert.equal(result.stderr.includes('$argon2'), false);
    }
    assert.equal(lstatSync(join(root, 'backend/.env.bootstrap.test')).mode & 0o777, 0o600);
  });
