// Removes the held B8 environment (containers with anonymous volumes, networks). Usage: node qa/scripts/b8-env-down.mjs
import { attachEnvironment, shutdown } from './lib/b8-env.mjs';
const env = attachEnvironment();
console.log('leftovers:', await shutdown(env, { keep: false }));
