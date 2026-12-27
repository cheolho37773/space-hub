import { createOperatingFixture } from './f22-qa-fixture.mjs';

// Existing shared-DB ownership and cleanup gates; no reset, migration, seed or external service.
export async function createMemberParticipantFixture({ port = 0 } = {}) {
  return createOperatingFixture({
    floorExceptions: true, discovery: true, timetable: true, reservations: true,
    reservationDetails: true, reservationEdit: true, myReservations: true, participantSearch: true, port
  });
}

// B4 operator reservation management and space blocks: F27 scope plus fixture-scoped /api/admin/reservations and /api/admin/space-blocks.
export async function createBlockAdminFixture({ port = 0 } = {}) {
  return createOperatingFixture({
    floorExceptions: true, discovery: true, timetable: true, reservations: true,
    reservationDetails: true, reservationEdit: true, myReservations: true, participantSearch: true, adminReservations: true, port
  });
}
