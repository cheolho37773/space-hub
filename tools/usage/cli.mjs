import { homedir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, UsageError } from './core.mjs';
import { openSource } from './source.mjs';
import { execute } from './service.mjs';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
let source;
try {
  const options = parseArgs(process.argv.slice(2));
  // Report reads derived records only; it does not reopen the Codex source.
  if (options.command !== 'report')
    source = openSource(join(homedir(), '.codex'), project);
  console.log(JSON.stringify(await execute(options, {
    project,
    source
  })));
} catch (error) {
  console.error(JSON.stringify({
    status: 'blocked',
    code: error instanceof UsageError ? error.code : 'LOCAL_USAGE_UNAVAILABLE'
  }));
  process.exitCode = 1;
} finally {
  source?.close();
}
