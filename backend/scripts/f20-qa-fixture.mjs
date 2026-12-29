import { createFloorFixture } from './f19-qa-fixture.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';

export async function createSpaceFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const base = await createFloorFixture();
  const own = new Set();
  async function snapshot() {
    const result = {};
    for (const table of ['spaces', 'space_events', 'space_amenities', 'amenities']) result[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t ORDER BY to_jsonb(t)::text`)).rows;
    return JSON.stringify(result);
  }
  const before = await snapshot();
  async function collect() {
    const rows = (await client.query('SELECT s.id FROM app.spaces s JOIN app.floors f ON f.id=s."floorId" JOIN app.buildings b ON b.id=f."buildingId" WHERE left(b."nameKey",$1)=$2', [base.buildingNamespace.length + 1, base.buildingNamespace + ' '])).rows;
    for (const row of rows) own.add(row.id);
  }
  return {
    ...base,
    browser(copyFrom) {
      const browser = base.browser(copyFrom);
      const original = browser.request;
      browser.request = async (...args) => {
        const result = await original(...args);
        if (result.status === 201 && result.body?.space?.id) own.add(result.body.space.id);
        return result;
      };
      return browser;
    },
    async inspectSpace(id) {
      await collect();
      if (!own.has(id)) throw new Error('Owned space required');
      const row = (await client.query('SELECT id,"floorId",version,status FROM app.spaces WHERE id=$1', [id])).rows[0];
      const links = (await client.query('SELECT "amenityId" FROM app.space_amenities WHERE "spaceId"=$1 ORDER BY "amenityId"', [id])).rows;
      const events = (await client.query('SELECT action,"previousVersion","nextVersion","changedFields" FROM app.space_events WHERE "spaceId"=$1 ORDER BY "createdAt",id', [id])).rows;
      return { exists: Boolean(row), ...row, linkCount: links.length, events };
    },
    async close() {
      await collect();
      await client.query('BEGIN');
      try {
        await client.query('DELETE FROM app.space_events WHERE "spaceId"=ANY($1::uuid[])', [[...own]]);
        await client.query('DELETE FROM app.space_amenities WHERE "spaceId"=ANY($1::uuid[])', [[...own]]);
        await client.query('DELETE FROM app.spaces WHERE id=ANY($1::uuid[])', [[...own]]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Owned space cleanup failed; values hidden');
      }
      if (await snapshot() !== before) throw new Error('Existing space baseline changed; values hidden');
      await base.close();
      await client.end();
    }
  };
}
