import { createOperatingFixture } from './f22-qa-fixture.mjs';

// Real app/auth gate on the shared dev DB; all writes/cleanup remain fixture-owned.
export async function createReservationDetailFixture({ port = 0 } = {}) {
  return createOperatingFixture({ floorExceptions: true, discovery: true, timetable: true, reservations: true, reservationDetails: true, port });
}
