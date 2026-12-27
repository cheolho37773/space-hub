import { createBlockAdminFixture } from './f27-qa-fixture.mjs';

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
      console.log(JSON.stringify({ event: 'B4_QA_SERVER_CLOSED', cleanupComplete: true, syntheticOnly: true }));
    } catch {
      failed = true;
      console.error(JSON.stringify({ event: 'B4_QA_SERVER_CLEANUP_FAILED', values: 'hidden' }));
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
  for (const line of value.split(/\r?\n/).filter(line => line.trim())) {
    if (line.trim() === 'close') {
      void close();
      continue;
    }
    try {
      const command = JSON.parse(line);
      if (fixture && !closing && command.command === 'moveReservationToPast') {
        // Fixture-owned reservations only; optional ISO startAt/endAt (default: started one hour ago).
        void fixture.moveReservationToPast(command.reservationId, command.startAt, command.endAt)
          .then(moved => console.log(JSON.stringify({ event: 'F29_QA_RESERVATION_MOVED', reservationId: command.reservationId, ...moved, syntheticOnly: true })))
          .catch(() => console.error(JSON.stringify({ event: 'B4_QA_COMMAND_REJECTED', values: 'hidden' })));
        continue;
      }
      if (fixture && !closing && command.command === 'suspendUser') {
        void fixture.suspendFixtureUser(command.label)
          .then(() => console.log(JSON.stringify({ event: 'B4_QA_USER_SUSPENDED', label: command.label, syntheticOnly: true })))
          .catch(() => console.error(JSON.stringify({ event: 'B4_QA_COMMAND_REJECTED', values: 'hidden' })));
        continue;
      }
      if (fixture && !closing && command.command === 'moveBlockToPast') {
        void fixture.moveBlockToPast(command.blockId)
          .then(() => console.log(JSON.stringify({ event: 'B4_QA_BLOCK_MOVED', blockId: command.blockId, syntheticOnly: true })))
          .catch(() => console.error(JSON.stringify({ event: 'B4_QA_COMMAND_REJECTED', values: 'hidden' })));
        continue;
      }
      if (!fixture || command.command !== 'fault' || closing) throw new Error('Invalid command');
      fixture.failNextReservationWrite(command.spaceId, command.stage);
      console.log(JSON.stringify({ event: 'B4_QA_FAULT_ARMED', stage: command.stage, syntheticOnly: true }));
    } catch {
      console.error(JSON.stringify({ event: 'B4_QA_COMMAND_REJECTED', values: 'hidden' }));
    }
  }
});
process.stdin.on('end', () => { void close(); });
process.stdin.resume();
try {
  fixture = await createBlockAdminFixture({ port: 0 });
  if (closeRequested) await close();
  else console.log(JSON.stringify({ event: 'B4_QA_SERVER_READY', manifestPath: fixture.manifestPath, syntheticOnly: true }));
} catch (error) {
  console.error(JSON.stringify({ event: 'B4_QA_START_DIAGNOSTIC', name: error?.name, code: /^[A-Z0-9_]+$/.test(error?.code ?? '') ? error.code : undefined, actual: typeof error?.actual === 'number' ? error.actual : undefined, expected: typeof error?.expected === 'number' ? error.expected : undefined, frames: error?.stack?.split('\n').filter(line => /^\s+at /.test(line)).slice(0, 5) }));
  failed = true;
  console.error(JSON.stringify({ event: 'B4_QA_SERVER_START_FAILED', values: 'hidden', state: 'preserved' }));
  await close();
  process.stdin.pause();
  process.exitCode = 1;
}
