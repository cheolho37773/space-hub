import { prepareBootstrapFile, readBootstrapInput, createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { targetOf } from './settings.mjs';
import { bootstrapAdmin, BootstrapError } from '../dist/src/modules/bootstrap/bootstrap.js';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LocalBootstrapError,
  readLocalBootstrapInput,
  loadLocalMigrationSettings,
  createLocalBootstrapClient,
  assertLocalBootstrapReady
} from './bootstrap-local-settings.mjs';

export async function runBootstrapCli(rawArgs, overrides = {}) {
  const dependencies = {
    prepareBootstrapFile,
    readBootstrapInput,
    createTargetClient,
    assertDatabaseIdentity,
    bootstrapAdmin,
    readLocalBootstrapInput,
    loadLocalMigrationSettings,
    createLocalBootstrapClient,
    assertLocalBootstrapReady,
    output: value => console.log(JSON.stringify(value)),
    error: value => console.error(JSON.stringify(value)),
    ...overrides
  };
  const args = rawArgs.filter(arg => arg !== '--');
  let phase = 'arguments';
  try {
    const [command, target] = args;
    if (args.length !== 2 || !['prepare', 'run', 'check'].includes(command)
      || (command === 'check' && target !== 'dev')) throw new Error();
    targetOf(target);
    phase = 'input';
    if (command === 'prepare') {
      dependencies.prepareBootstrapFile(target);
      dependencies.output({ event: 'BOOTSTRAP_INPUT_PREPARED', target, mode: '0600', values: 'hidden' });
    } else if (target === 'dev') {
      const input = dependencies.readLocalBootstrapInput();
      phase = 'migration-environment';
      const values = dependencies.loadLocalMigrationSettings();
      const client = dependencies.createLocalBootstrapClient(values, { readOnly: command === 'check' });
      try {
        phase = 'database-connection';
        try {
          await client.connect();
        } catch {
          throw new LocalBootstrapError(phase, 'BOOTSTRAP_DATABASE_CONNECTION_FAILED');
        }
        phase = 'database-readiness';
        await dependencies.assertLocalBootstrapReady(client);
        if (command === 'check') {
          dependencies.output({ event: 'BOOTSTRAP_CHECK_PASSED', phase: 'ready', ready: true, values: 'hidden' });
        } else {
          phase = 'bootstrap';
          await dependencies.bootstrapAdmin(client, input);
          dependencies.output({ event: 'INITIAL_ADMIN_CREATED', target, values: 'hidden' });
        }
      } finally {
        await client.end().catch(() => {});
      }
    } else {
      // Preserve the existing test-target path and its shared identity safeguards.
      const input = dependencies.readBootstrapInput(target);
      const client = dependencies.createTargetClient('migrate', target);
      try {
        await client.connect();
        await dependencies.assertDatabaseIdentity(client, target);
        await dependencies.bootstrapAdmin(client, input);
        dependencies.output({ event: 'INITIAL_ADMIN_CREATED', target, values: 'hidden' });
      } finally {
        await client.end().catch(() => {});
      }
    }
    return 0;
  } catch (error) {
    dependencies.error({
      event: 'BOOTSTRAP_REJECTED',
      phase: error instanceof LocalBootstrapError ? error.phase : phase,
      code: error instanceof BootstrapError || error instanceof LocalBootstrapError
        ? error.code
        : 'BOOTSTRAP_INPUT_OR_ENVIRONMENT',
      values: 'hidden',
      state: 'preserved'
    });
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runBootstrapCli(process.argv.slice(2));
}
