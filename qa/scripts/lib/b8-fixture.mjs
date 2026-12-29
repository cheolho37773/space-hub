// Shared synthetic data for the B8 API checks (building with a meeting room and a counseling room, members, reservations).
import assert from 'node:assert/strict';
import { hex } from './b8-env.mjs';
import * as api from './b8-api.mjs';

export async function buildFixture(env, adm, prefix = 'fx', { slack = true } = {}) {
  const fx = { prefix, marks: {} };
  fx.building = await api.createBuilding(adm, `${prefix}-${hex(3)}`);
  fx.meeting = await api.createSpace(adm, fx.building, `MR-${hex(2)}`, 'MEETING_ROOM', 8);
  fx.counsel = await api.createSpace(adm, fx.building, `CR-${hex(2)}`, 'CONSULTATION_ROOM', 4);
  await api.openAllDay(adm, fx.building);
  if (slack) fx.slack = await api.setupSlack(adm);
  fx.m1 = await api.newMember(env, adm, 'm1');
  fx.m2 = await api.newMember(env, adm, 'm2');
  fx.m3 = await api.newMember(env, adm, 'm3');
  fx.marks = { crTitle: `SECRET-CR-${hex(4)}`, crDesc: `SECRET-DESC-${hex(4)}`, guest: `GuestSecret${hex(3)}`, guestAff: `GuestOrg${hex(3)}`, mrTitle: `PUBLIC-TITLE-${hex(4)}`, r3Title: `OTHER-${hex(4)}` };
  for (const value of Object.values(fx.marks)) env.run.remember(value, 'personal');
  fx.day = api.seoulDay(3);
  const r1 = await api.book(fx.m1.client, fx.meeting, { title: fx.marks.mrTitle, description: 'public one', ...api.slotOf(fx.day, '09:00', '09:30'), publicSummary: true, memberParticipantIds: [fx.m2.id], guestParticipants: [{ name: 'Visitor One', affiliation: 'Visitors Inc' }] });
  assert.equal(r1.status, 201, 'R1 ' + r1.status + ' ' + r1.code);
  fx.r1 = r1.body.reservationId;
  const r2 = await api.book(fx.m1.client, fx.counsel, { title: fx.marks.crTitle, description: fx.marks.crDesc, ...api.slotOf(fx.day, '10:00', '10:30'), memberParticipantIds: [fx.m2.id], guestParticipants: [{ name: fx.marks.guest, affiliation: fx.marks.guestAff }] });
  assert.equal(r2.status, 201, 'R2 ' + r2.status + ' ' + r2.code);
  fx.r2 = r2.body.reservationId;
  const r3 = await api.book(fx.m3.client, fx.meeting, { title: fx.marks.r3Title, ...api.slotOf(fx.day, '11:00', '11:30') });
  assert.equal(r3.status, 201, 'R3 ' + r3.status + ' ' + r3.code);
  fx.r3 = r3.body.reservationId;
  return fx;
}
