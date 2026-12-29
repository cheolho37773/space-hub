// Shared set-up for the survey scripts: attach to the held stack, admin session, fixture ids, survey data (seeded once).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { attachEnvironment, LOG_DIR } from './b8-env.mjs';
import * as api from './b8-api.mjs';
import { surveyData } from './b8-survey-data.mjs';

export async function prepareSurvey({ seed = false } = {}) {
    const env = attachEnvironment();
  const hold = JSON.parse(readFileSync(join(LOG_DIR, 'hold-state.json'), 'utf8'));
  const admin = { ...hold.admin, mfaState: { lastStep: Math.floor(Date.now() / 30000) } };
  api.resetThrottles(env);
  const adm = await api.adminSession(env, admin);
  const fx = { building: hold.fixtureBuilding, ...Object.fromEntries(['m1', 'm2', 'm3'].map(k => [k, hold.members[k]])) };
  for (const k of ['m1', 'm2', 'm3']) { fx[k].id = api.memberId(env, fx[k]); fx[k].client = await api.memberSession(env, fx[k]); }
  const dataFile = join(LOG_DIR, 'survey-data.json');
  fx.meeting = env.ownerSql(`SELECT s.id FROM app.spaces s JOIN app.floors f ON f.id=s."floorId" WHERE f."buildingId"='${fx.building.buildingId}' AND s.type='MEETING_ROOM' ORDER BY s."createdAt" LIMIT 1`).trim();
  let data;
  if (existsSync(dataFile) && !seed) data = JSON.parse(readFileSync(dataFile, 'utf8'));
  else {
    data = await surveyData(env, adm, fx);
    const ids = q => env.ownerSql(q).trim().split('\n');
    data.r1 = ids(`SELECT id FROM app.reservations WHERE "organizerId"='${fx.m1.id}' AND status='CONFIRMED' AND "spaceId" IN (SELECT id FROM app.spaces WHERE type='MEETING_ROOM') AND title NOT LIKE '%sample%' ORDER BY "createdAt" LIMIT 1`)[0];
    data.r2 = ids(`SELECT id FROM app.reservations WHERE "organizerId"='${fx.m1.id}' AND "spaceId" IN (SELECT id FROM app.spaces WHERE type='CONSULTATION_ROOM') ORDER BY "createdAt" LIMIT 1`)[0];
    data.r3 = ids(`SELECT id FROM app.reservations WHERE "organizerId"='${fx.m3.id}' ORDER BY "createdAt" LIMIT 1`)[0];
    data.fxBuildingName = env.ownerSql(`SELECT name FROM app.buildings WHERE id='${fx.building.buildingId}'`).trim();
    writeFileSync(dataFile, JSON.stringify(data), { mode: 0o600 });
  }
  console.log('seed notes:', data.notes);
  return { env, adm, admin, fx, data, hold };
}
