import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { createBuildingFixture } from './f18-qa-fixture.mjs';

export async function createFloorFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const base = await createBuildingFixture();
  const holds = new Set();
  const own = new Set();
  async function snapshot() {
    return JSON.stringify({
      floors: (await client.query('SELECT to_jsonb(t) AS value FROM app.floors t ORDER BY id')).rows,
      events: (await client.query('SELECT to_jsonb(t) AS value FROM app.floor_events t ORDER BY id')).rows
    });
  }
  const before = await snapshot();
  async function collect() {
    const rows = (await client.query('SELECT f.id FROM app.floors f JOIN app.buildings b ON b.id=f."buildingId" WHERE left(b."nameKey",$1)=$2', [base.buildingNamespace.length + 1, base.buildingNamespace + ' '])).rows;
    for (const row of rows) own.add(row.id);
  }
  async function ownedFloor(id) {
    await collect();
    if (!own.has(id)) throw new Error('Owned floor required');
  }
  async function hold(table, id, parent) {
    const connection = createTargetClient('migrate', 'test');
    await connection.connect();
    await connection.query('BEGIN');
    const pid = (await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    try {
      await connection.query(`SELECT id FROM app.${table} WHERE id=$1 FOR UPDATE`, [id]);
    } catch {
      await connection.query('ROLLBACK');
      await connection.end();
      throw new Error('Owned floor hold failed; values hidden');
    }
    let released = false;
    const release = async (change = {}) => {
      if (released) return;
      if (!parent && Object.keys(change).length || parent && (Object.keys(change).some(key => key !== 'status')
        || change.status !== undefined && !['ACTIVE', 'INACTIVE'].includes(change.status))) {
        throw new Error('Owned parent state change required');
      }
      released = true;
      try {
        if (parent && change.status) await connection.query('UPDATE app.buildings SET status=$1,"updatedAt"=now() WHERE id=$2', [change.status, id]);
        await connection.query('COMMIT');
      } catch {
        await connection.query('ROLLBACK');
        throw new Error('Owned floor release failed; values hidden');
      } finally {
        holds.delete(release);
        await connection.end();
      }
    };
    release.waiting = async () => Boolean((await client.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS waiting', [pid])).rows[0].waiting);
    holds.add(release);
    return release;
  }
  return {
    ...base,
    async inspectFloor(id) {
      await ownedFloor(id);
      const floor = (await client.query('SELECT id,"buildingId","sortOrder",version FROM app.floors WHERE id=$1', [id])).rows[0];
      const events = (await client.query('SELECT action,"previousVersion","nextVersion","changedFields" FROM app.floor_events WHERE "floorId"=$1 ORDER BY "createdAt",id', [id])).rows;
      return { ...floor, events };
    },
    async floorCount(buildingId) {
      await base.inspectBuilding(buildingId);
      return (await client.query('SELECT count(*)::int AS n FROM app.floors WHERE "buildingId"=$1', [buildingId])).rows[0].n;
    },
    async holdFloor(id) {
      await ownedFloor(id);
      return hold('floors', id, false);
    },
    async holdFloorParent(buildingId) {
      await base.inspectBuilding(buildingId);
      return hold('buildings', buildingId, true);
    },
    async close() {
      for (const release of [...holds]) await release();
      await collect();
      await client.query('BEGIN');
      try {
        await client.query('DELETE FROM app.floor_events WHERE "floorId"=ANY($1::uuid[])', [[...own]]);
        await client.query('DELETE FROM app.floors WHERE id=ANY($1::uuid[])', [[...own]]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Owned floor cleanup failed; values hidden');
      }
      if (await snapshot() !== before) throw new Error('Existing floor baseline changed; values hidden');
      await base.close();
      await client.end();
    }
  };
}
