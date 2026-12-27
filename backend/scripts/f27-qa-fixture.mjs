import { createOperatingFixture } from './f22-qa-fixture.mjs';

// Existing shared-DB ownership and cleanup gates; no reset, migration, seed or external service.
export async function createMemberParticipantFixture({ port = 0 } = {}) {
  return createOperatingFixture({
    floorExceptions: true, discovery: true, timetable: true, reservations: true,
    reservationDetails: true, reservationEdit: true, myReservations: true, participantSearch: true, port
  });
}
