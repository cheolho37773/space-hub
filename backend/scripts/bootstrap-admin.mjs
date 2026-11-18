import { prepareBootstrapFile, readBootstrapInput, createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { targetOf } from './settings.mjs';
import { bootstrapAdmin, BootstrapError } from '../dist/src/modules/bootstrap/bootstrap.js';

const args = process.argv.slice(2).filter(a => a !== '--');
try {
  const [command, target] = args;
  if (args.length !== 2 || !['prepare', 'run'].includes(command)) throw new Error();
  targetOf(target);
  if (command === 'prepare') {
    prepareBootstrapFile(target);
    console.log(JSON.stringify({ event: 'BOOTSTRAP_INPUT_PREPARED', target, mode: '0600', values: 'hidden' }));
  } else {
    const input = readBootstrapInput(target);
    const client = createTargetClient('migrate', target);
    try {
      await client.connect();
      await assertDatabaseIdentity(client, target);
      await bootstrapAdmin(client, input);
      console.log(JSON.stringify({ event: 'INITIAL_ADMIN_CREATED', target, values: 'hidden' }));
    } finally { await client.end().catch(() => {}); }
  }
} catch (error) {
  console.error(JSON.stringify({ event: 'BOOTSTRAP_REJECTED', code: error instanceof BootstrapError ? error.code : 'BOOTSTRAP_INPUT_OR_ENVIRONMENT', values: 'hidden', state: 'preserved' }));
  process.exitCode = 1;
}
