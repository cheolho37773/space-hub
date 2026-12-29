// Starts the B8 environment and leaves it running (hold). Usage: node qa/scripts/b8-env-up.mjs [--backend img] [--frontend img]
import { startEnvironment, writeHoldState } from './lib/b8-env.mjs';
const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const env = await startEnvironment({ backend: arg('backend', 'space-hub-backend:b8'), frontend: arg('frontend', 'space-hub-frontend:b8'), log: text => console.log(text) });
console.log('hold state:', writeHoldState(env));
