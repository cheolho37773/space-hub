import { createOperatingFixture } from './f22-qa-fixture.mjs';
// Existing owned-only fixture: no alternate DB, seed/reset or default port takeover.
export async function createReservationFixture({ port = 0 } = {}) {
  return createOperatingFixture({ floorExceptions: true, discovery: true, timetable: true, reservations: true, port });
}
