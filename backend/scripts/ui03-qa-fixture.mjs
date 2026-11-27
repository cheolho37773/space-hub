import { createSpaceFixture } from './f20-qa-fixture.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';

export async function createResourceStateFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const base = await createSpaceFixture();
  const holds = new Set();
  async function owned(table, id) {
    const join = table === 'spaces'
      ? 'app.spaces r JOIN app.floors f ON f.id=r."floorId" JOIN app.buildings b ON b.id=f."buildingId"'
      : 'app.floors r JOIN app.buildings b ON b.id=r."buildingId"';
    const result = await client.query(`SELECT r.id FROM ${join} WHERE r.id=$1 AND left(b."nameKey",$2)=$3`, [id, base.buildingNamespace.length + 1, base.buildingNamespace + ' ']);
    if (result.rowCount !== 1) throw new Error('Owned UI03 resource required');
  }
  return {
    ...base,
    async inspectResource(kind, id) {
      if (!['FLOOR', 'SPACE'].includes(kind)) throw new Error('Owned resource kind required');
      const table = kind === 'FLOOR' ? 'floors' : 'spaces';
      const eventTable = kind === 'FLOOR' ? 'floor_events' : 'space_events';
      const key = kind === 'FLOOR' ? 'floorId' : 'spaceId';
      await owned(table, id);
      const row = (await client.query(`SELECT id,status,version,"createdAt","updatedAt" FROM app.${table} WHERE id=$1`, [id])).rows[0];
      const events = (await client.query(`SELECT action,"previousVersion","nextVersion","changedFields",source,"migrationKey","operationId",cause FROM app.${eventTable} WHERE "${key}"=$1 ORDER BY "createdAt",id`, [id])).rows;
      return { ...row, events };
    },
    async holdSpace(id) {
      await owned('spaces', id);
      const connection = createTargetClient('migrate', 'test');
      await connection.connect();
      await connection.query('BEGIN');
      const pid = (await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      await connection.query('SELECT id FROM app.spaces WHERE id=$1 FOR UPDATE', [id]);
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
      await base.close();
      await client.end();
    }
  };
}
