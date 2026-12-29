// Synthetic data for the B8 screen survey: long text, empty member, pending/rejected members, past/in-progress/cancelled reservations.
import { hex } from './b8-env.mjs';
import * as api from './b8-api.mjs';

const attempt = async (lengths, make) => { let last; for (const length of lengths) { try { return await make(length); } catch (error) { last = error; } } throw last; };
const longWord = (n, seed = 'Wide') => (seed + 'x'.repeat(n)).slice(0, n);

export async function surveyData(env, adm, fx) {
  const out = { notes: [] };
  // Long building / space names (an unbroken token and a sentence)
  const long = await attempt([100, 80, 60], length => api.createBuilding(adm, `Annex ${longWord(length - 6, 'Headquarters')}`.slice(0, length)));
  out.longBuilding = long;
  out.longSpaceName = await attempt([100, 80, 60], async length => {
    const name = `Council ${longWord(length - 8, 'Conference')}`.slice(0, length);
    out.longSpace = await api.createSpace(adm, long, name, 'MEETING_ROOM', 12);
    return name;
  });
  out.longBuildingName = env.ownerSql(`SELECT name FROM app.buildings WHERE id='${long.buildingId}'`).trim();
  await api.openAllDay(adm, long);

  // Long member (name, department) with long reservation title and description
  const who = api.person(env, 'lng');
  await attempt([100, 60, 40], async length => {
    who.name = env.run.remember(`Longname ${longWord(length - 9, 'Surname')}`.slice(0, length), 'personal');
    who.department = env.run.remember(`Department of ${longWord(Math.min(length, 100) - 15, 'Operations')}`.slice(0, Math.min(length, 100)), 'personal');
    await api.signup(env, who);
  });
  await api.approve(adm, who);
  who.id = api.memberId(env, who);
  who.client = await api.memberSession(env, who);
  out.long = who;
  const day = api.seoulDay(5);
  out.longTitle = await attempt([100, 80, 60, 40], async length => {
    const title = `Quarterly ${longWord(length - 10, 'PlanningReview')}`.slice(0, length);
    const r = await api.book(who.client, out.longSpace, { title, description: 'Long description. '.repeat(30).slice(0, 480), ...api.slotOf(day, '09:00', '11:00'), memberParticipantIds: [fx.m1.id, fx.m2.id], guestParticipants: [{ name: 'Guest ' + longWord(24, 'Visitor'), affiliation: 'Org ' + longWord(36, 'Affiliation') }] });
    if (r.status !== 201) throw new Error('BOOK ' + r.status + ' ' + r.code);
    out.longReservation = r.body.reservationId;
    return title;
  });

  // m1: cancelled, finished and in-progress reservations next to the fixture ones
  const cancel = await api.book(fx.m1.client, fx.meeting, { title: `Cancelled sample ${hex(2)}`, ...api.slotOf(api.seoulDay(6), '09:00', '09:30') });
  await fx.m1.client.request(`reservations/${cancel.body.reservationId}/cancel`, 'POST', { version: cancel.body.version, reason: 'survey sample' });
  out.cancelled = cancel.body.reservationId;
  const live = await api.book(fx.m1.client, fx.meeting, { title: `Running sample ${hex(2)}`, ...api.slotOf(api.seoulDay(7), '09:00', '09:30') });
  const done = await api.book(fx.m1.client, fx.meeting, { title: `Finished sample ${hex(2)}`, ...api.slotOf(api.seoulDay(8), '09:00', '09:30') });
  env.ownerSql(`UPDATE app.reservations SET "startAt"=now()-interval '15 minutes', "endAt"=now()+interval '15 minutes' WHERE id='${live.body.reservationId}';
    UPDATE app.reservations SET "startAt"=now()-interval '90 minutes', "endAt"=now()-interval '60 minutes' WHERE id='${done.body.reservationId}'`);
  out.live = live.body.reservationId; out.done = done.body.reservationId;

  // Empty member, pending applicant (also with long text), rejected applicant
  out.empty = await api.newMember(env, adm, 'emp');
  const pending = api.person(env, 'pnd'); await api.signup(env, pending); out.pending = pending;
  const pendingLong = api.person(env, 'pnl'); pendingLong.name = env.run.remember(`Applicant ${longWord(80, 'Longer')}`, 'personal'); await api.signup(env, pendingLong);
  const rejected = api.person(env, 'rej'); await api.signup(env, rejected);
  const item = await api.pendingFor(adm, rejected.email);
  const rej = await adm.request(`admin/membership-applications/${item.id ?? item.applicationId}/reject`, 'POST', { expectedVersion: item.version, reason: 'Survey sample reason '.repeat(5).trim() });
  out.rejected = rejected; out.rejectedOk = rej.status === 200;
  if (!out.rejectedOk) out.notes.push(`reject API ${rej.status} ${rej.code}`);
  return out;
}
