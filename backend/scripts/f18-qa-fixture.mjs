import { randomUUID } from 'node:crypto';
import { createGoogleAuthFixture } from './f12-qa-fixture.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadTargetEnv } from './settings.mjs';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';
import { requireOperatingBuilding } from '../dist/src/modules/buildings/building-availability.js';
import { buildingName } from '../dist/src/modules/buildings/building-policy.js';

export async function createBuildingFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const base = await createGoogleAuthFixture();
  const namespace = 'f18.' + randomUUID();
  const own = new Set();
  const holds = new Set();
  let prisma;
  async function snapshot() {
    return JSON.stringify({
      buildings: (await client.query('SELECT to_jsonb(t) AS value FROM app.buildings t ORDER BY id')).rows,
      events: (await client.query('SELECT to_jsonb(t) AS value FROM app.building_events t ORDER BY id')).rows
    });
  }
  const before = await snapshot();
  async function collect() {
    const rows = (await client.query('SELECT id FROM app.buildings WHERE left("nameKey",$1)=$2', [namespace.length + 1, namespace + ' '])).rows;
    for (const row of rows) own.add(row.id);
  }
  async function owned(id) {
    await collect();
    if (!own.has(id)) throw new Error('Owned building required');
  }
  function runtime() {
    prisma ??= new PrismaService(readRuntimeConfig(loadTargetEnv('app', 'test')));
    return prisma;
  }
  return {
    ...base,
    buildingNamespace: namespace,
    name(suffix = 'building') {
      return namespace + ' ' + suffix;
    },
    browser(copyFrom) {
      const browser = base.browser(copyFrom);
      const request = browser.request;
      browser.request = async (...args) => {
        const result = await request(...args);
        if (args[0] === '/api/admin/buildings' && args[1] === 'POST' && result.status === 201) {
          const row = result.body?.building;
          if (typeof row?.name !== 'string' || !row.name.toLowerCase().startsWith(namespace + ' ')) {
            throw new Error('Building fixture namespace required');
          }
          own.add(row.id);
        }
        return result;
      };
      return browser;
    },
    async inspectBuilding(id) {
      await owned(id);
      const building = (await client.query('SELECT id,status,version FROM app.buildings WHERE id=$1', [id])).rows[0];
      const events = (await client.query('SELECT action,"previousVersion","nextVersion","changedFields" FROM app.building_events WHERE "buildingId"=$1 ORDER BY "createdAt",id', [id])).rows;
      return { ...building, events };
    },
    async operating(id) {
      await owned(id);
      return runtime().$transaction(tx => requireOperatingBuilding(tx, id));
    },
    async holdOperating(id) {
      await owned(id);
      let notify, fail, resume, pid;
      const entered = new Promise((resolve, reject) => {
        notify = resolve;
        fail = reject;
      });
      const wait = new Promise(resolve => {
        resume = resolve;
      });
      const done = runtime().$transaction(async tx => {
        pid = (await tx.$queryRaw`SELECT pg_backend_pid() AS pid`)[0].pid;
        await requireOperatingBuilding(tx, id);
        notify();
        await wait;
      }, { timeout: 20000 }).catch(error => {
        fail(error);
        throw new Error('Owned operating boundary failed; values hidden');
      });
      // Attach a rejection handler immediately while still returning the real outcome.
      done.catch(() => { });
      const release = async () => {
        resume();
        try {
          await done;
        } finally {
          holds.delete(release);
        }
      };
      release.entered = entered;
      release.waiting = async () => Boolean((await client.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS waiting', [pid])).rows[0].waiting);
      release.done = done;
      holds.add(release);
      await entered;
      return release;
    },
    async holdBuildingName(value) {
      const name = buildingName(value);
      if (!name.nameKey.startsWith(namespace + ' ')) throw new Error('Owned building name required');
      const connection = createTargetClient('migrate', 'test');
      await connection.connect();
      const pid = (await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      await connection.query('BEGIN');
      try {
        await connection.query('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$3,now())', [randomUUID(), name.name, name.nameKey]);
      } catch {
        await connection.query('ROLLBACK');
        await connection.end();
        throw new Error('Owned name hold failed; values hidden');
      }
      let released = false;
      const release = async () => {
        if (released) return;
        released = true;
        try {
          await connection.query('ROLLBACK');
        } finally {
          holds.delete(release);
          await connection.end();
        }
      };
      release.waiting = async () => Boolean((await client.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS waiting', [pid])).rows[0].waiting);
      holds.add(release);
      return release;
    },
    async close() {
      for (const release of [...holds]) await release();
      if (prisma) await prisma.$disconnect();
      await collect();
      await client.query('BEGIN');
      try {
        await client.query('DELETE FROM app.building_events WHERE "buildingId"=ANY($1::uuid[])', [[...own]]);
        await client.query('DELETE FROM app.buildings WHERE id=ANY($1::uuid[])', [[...own]]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Owned building cleanup failed; values hidden');
      }
      if (await snapshot() !== before) throw new Error('Existing building baseline changed; values hidden');
      await base.close();
      await client.end();
    }
  };
}
