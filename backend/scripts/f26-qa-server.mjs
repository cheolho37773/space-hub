import { createReservationDetailFixture } from './f26-qa-fixture.mjs';

let fixture;
let closeRequested = false;
let closing;
let failed = false;
function close() {
  closeRequested = true;
  if (!fixture || closing) return closing;
  closing = (async () => {
    try {
      await fixture.close();
      console.log(JSON.stringify({ event: 'F26_QA_SERVER_CLOSED', cleanupComplete: true, syntheticOnly: true }));
    } catch {
      failed = true;
      console.error(JSON.stringify({ event: 'F26_QA_SERVER_CLEANUP_FAILED', values: 'hidden' }));
    } finally {
      process.stdin.pause();
      process.exitCode = failed ? 1 : 0;
    }
  })();
  return closing;
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { void close(); });
process.stdin.setEncoding('utf8');
process.stdin.on('data', value => {
  if (value.split(/\r?\n/).some(line => line.trim() === 'close')) void close();
});
process.stdin.on('end', () => { void close(); });
process.stdin.resume();
try {
  fixture = await createReservationDetailFixture({ port: 0 });
  if (closeRequested) await close();
  else console.log(JSON.stringify({ event: 'F26_QA_SERVER_READY', manifestPath: fixture.manifestPath, syntheticOnly: true }));
} catch {
  failed = true;
  console.error(JSON.stringify({ event: 'F26_QA_SERVER_START_FAILED', values: 'hidden', state: 'preserved' }));
  await close();
  process.stdin.pause();
  process.exitCode = 1;
}
