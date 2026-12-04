import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError, AuthSecurity } from '../src/modules/auth/auth-security.js';
import { spaceInput, spaceQuery, reservationDetailDefault } from '../src/modules/buildings/space-policy.js';
import { confirmationInput, deletionImpact, issueConfirmation, verifyConfirmation } from '../src/modules/buildings/deletion-policy.js';

const invalid = (error: unknown) => error instanceof AuthError && error.code === 'VALIDATION_FAILED';
const stale = (error: unknown) => error instanceof AuthError && error.code === 'DELETE_PREVIEW_STALE';
const security = new AuthSecurity({ target: 'test', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false });
const id = '10000000-0000-4000-8000-000000000001';
const base = {
  name: '  Room\u3000 A  ',
  type: 'MEETING_ROOM',
  capacity: 1,
  guide: '  Plain\n\ttext  ',
  amenityIds: [id]
};

test('F20 space fields canonical set and privacy boundary are explicit', () => {
  const value = spaceInput(base);
  assert.equal(value.name, 'Room A');
  assert.equal(value.nameKey, 'room a');
  assert.equal(value.guide, 'Plain\n\ttext');
  assert.equal(spaceInput({ ...base, capacity: 1000, guide: ' ' }).guide, null);
  assert.deepEqual(spaceInput({ ...base, amenityIds: [] }).amenityIds, []);
  assert.equal(spaceInput({ ...base, name: '😀'.repeat(100) }).name.length, 200);
  assert.equal(reservationDetailDefault('CONSULTATION_ROOM'), 'PRIVATE');
  assert.equal(reservationDetailDefault('MEETING_ROOM'), 'UNDECIDED');
});

test('F20 unknown authorities invalid range guide type and duplicate equipment are rejected', () => {
  for (const value of [
    { ...base, type: 'OTHER' }, { ...base, capacity: 0 }, { ...base, capacity: 1001 }, { ...base, capacity: 1.5 },
    { ...base, guide: '\0' }, { ...base, guide: 'a'.repeat(1001) }, { ...base, amenityIds: [id, id.toUpperCase()] },
    { ...base, amenityIds: ['bad'] }, { ...base, name: 'Room\nA' },
    ...['floorId', 'buildingId', 'status', 'version', 'amenitySet', 'id'].map(key => ({ ...base, [key]: 'injected' }))
  ]) assert.throws(() => spaceInput(value), invalid);
  assert.throws(() => spaceInput(base, true), invalid);
  assert.throws(() => spaceQuery({ status: 'ALL' }, false), invalid);
});

test('F20 deletion impact includes the target/history and four operating dependency counts', () => {
  const counts = {
    buildings: 1,
    floors: 0,
    spaces: 0,
    spaceAmenityLinks: 0,
    spacePhotos: 0,
    buildingEvents: 0,
    floorEvents: 0,
    spaceEvents: 0,
    operatingPolicies: 0,
    operatingWindows: 0,
    operatingClosures: 0,
    operatingPolicyEvents: 0
  };
  assert.equal(deletionImpact(counts).hasRelatedData, false);
  assert.equal(deletionImpact({ ...counts, buildingEvents: 1 }).hasRelatedData, true);
  assert.equal(Object.keys(deletionImpact(counts)).length, 19);
  for (const kind of ['reservationParticipants', 'spaceOccupancies', 'reservationChanges', 'outboxEvents']) {
    assert.equal(deletionImpact({ ...counts, [kind]: 1 }).hasRelatedData, true);
  }
  assert.equal(deletionImpact({ ...counts, buildings: 0, floors: 1 }).hasRelatedData, false);
});

test('F20 confirmation binds session target full snapshot purpose and exact five minute lifetime', () => {
  const now = 1800000000000;
  const digest = security.hmac('deletion-snapshot', JSON.stringify({ children: [{ id: 'a', version: 1 }], events: ['event-a'], links: ['link-a'] }));
  const other = security.hmac('deletion-snapshot', JSON.stringify({ children: [{ id: 'b', version: 1 }], events: ['event-a'], links: ['link-a'] }));
  const issued = issueConfirmation('actor-session-target', digest, security, now);
  verifyConfirmation(issued.confirmationToken, 'actor-session-target', digest, security, now + 299999);
  assert.throws(() => verifyConfirmation(issued.confirmationToken, 'actor-session-target', digest, security, now + 300000), stale);
  assert.throws(() => verifyConfirmation(issued.confirmationToken, 'actor-session-target', other, security, now), stale);
  assert.throws(() => verifyConfirmation(issued.confirmationToken, 'other-session-target', digest, security, now), invalid);
  assert.throws(() => verifyConfirmation(issued.confirmationToken, 'actor-session-target', digest, security, now - 1), invalid);
  assert.throws(() => verifyConfirmation(issued.confirmationToken + '!', 'actor-session-target', digest, security, now), invalid);
  assert.throws(() => confirmationInput({ confirmationToken: issued.confirmationToken, confirmed: true }), invalid);
});
