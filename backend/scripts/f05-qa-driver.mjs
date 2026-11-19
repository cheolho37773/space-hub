// Test-only, stdout JSON only. Imports prebuilt backend modules, never writes files.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { createTargetClient, assertDatabaseIdentity, readBootstrapInput } from './bootstrap-settings.mjs';
import { loadTargetEnv } from './settings.mjs';
import { bootstrapAdmin, bootstrapWithinTransaction, prepareBootstrap, BootstrapError } from '../dist/src/modules/bootstrap/bootstrap.js';
import { verifyPassword } from '../dist/src/modules/auth/password.service.js';
import { MembersService } from '../dist/src/modules/members/members.service.js';
import { PasswordCredentialsService } from '../dist/src/modules/auth/password-credentials.service.js';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';

const args = process.argv.slice(2).filter(a => a !== '--');
const [command, target] = args;
const allowed = ['snapshot', 'rollback', 'members', 'race', 'postconditions'];
let step = 'input';
const clients = [];
async function connect(kind = 'migrate') {
  const client = createTargetClient(kind, 'test');
  clients.push(client);
  await client.connect();
  return client;
}
async function snapshot(client) {
  const counts = await client.query('SELECT (SELECT count(*)::integer FROM app.users) AS users,(SELECT count(*)::integer FROM app.password_credentials) AS credentials,(SELECT count(*)::integer FROM app.member_security_events) AS events');
  const state = await client.query('SELECT "initializedAt" IS NOT NULL AND "initialUserId" IS NOT NULL AS initialized FROM app.bootstrap_state WHERE id=$1', ['INITIAL_ADMIN']);
  return {
    ...counts.rows[0],
    singleton: state.rowCount === 1,
    initialized: state.rows[0]?.initialized === true
  };
}
async function denied(client, sql) {
  try {
    await client.query(sql);
    return false;

  } catch (error) {
    return error.code === '42501';

  }
}
function requireFlag(flag) {
  if (!flag) throw new Error('F05_QA_ASSERTION_FAILED');

}
try {
  if (args.length !== 2 || target !== 'test' || !allowed.includes(command)) throw new Error();
  const client = await connect();
  step = 'identity';
  await assertDatabaseIdentity(client, 'test');
  let result;
  if (command === 'snapshot') {
    result = {
      target: 'test',
      markersPreserved: true,
      ...await snapshot(client)
    };
  }
  if (command === 'rollback') {
    const before = await snapshot(client);
    requireFlag(before.users === 0 && before.credentials === 0 && before.events === 0 && before.singleton
      && !before.initialized);
    const prepared = await prepareBootstrap(readBootstrapInput('test'));
    step = 'rollback-after-full-create';
    await client.query('BEGIN');
    try {
      await bootstrapWithinTransaction(client, prepared);
      const inside = await snapshot(client);
      requireFlag(inside.users === 1 && inside.credentials === 1 && inside.events === 1 && inside.initialized);
    } finally {
      await client.query('ROLLBACK');

    }
    requireFlag(JSON.stringify(await snapshot(client)) === JSON.stringify(before));
    step = 'existing-member-refusal';
    await client.query('BEGIN');
    let existingMemberRejected = false;
    try {
      await client.query('INSERT INTO app.users(id,email,name,"updatedAt") VALUES($1,$2,$3,now())', [randomUUID(), 'existing.fixture@space-hub.invalid', 'Uncommitted fixture']);
      try {
        await bootstrapWithinTransaction(client, prepared);

      } catch (error) {
        existingMemberRejected = error instanceof BootstrapError && error.code === 'EXISTING_MEMBERS';

      }
    } finally {
      await client.query('ROLLBACK');

    }
    requireFlag(existingMemberRejected);
    step = 'rollback-after-event-failure';
    await client.query('BEGIN');
    let eventFailure = false;
    try {
      // Transaction-local DDL fault injection; rolled back with all account writes.
      await client.query('ALTER TABLE app.member_security_events ADD CONSTRAINT f05_qa_injected_reject CHECK (false) NOT VALID');
      try {
        await bootstrapWithinTransaction(client, prepared);

      } catch (error) {
        eventFailure = error.code === '23514';

      }
    } finally {
      await client.query('ROLLBACK');

    }
    requireFlag(eventFailure);
    const after = await snapshot(client);
    requireFlag(JSON.stringify(after) === JSON.stringify(before));
    result = {
      rollbackAfterFullCreate: true,
      rollbackAfterEventFailure: true,
      existingMemberRejected,
      clean: true,
      state: after
    };
  }
  if (command === 'members') {
    step = 'app-privilege-boundaries';
    const app = await connect('app');
    const bootstrapReadDenied = await denied(app, 'SELECT * FROM app.bootstrap_state');
    const bootstrapWriteDenied = await denied(app, "UPDATE app.bootstrap_state SET \"initializedAt\"=NULL WHERE id='INITIAL_ADMIN'");
    const metadataDenied = await denied(app, 'SELECT * FROM app._prisma_migrations');
    const publicDenied = await denied(app, 'SELECT * FROM public.f01_probe');
    const eventReadDenied = await denied(app, 'SELECT "reasonCode" FROM app.member_security_events');
    const eventUpdateDenied = await denied(app, "UPDATE app.member_security_events SET \"reasonCode\"='anything'");
    const eventDeleteDenied = await denied(app, 'DELETE FROM app.member_security_events');
    requireFlag([
      bootstrapReadDenied,
      bootstrapWriteDenied,
      metadataDenied,
      publicDenied,
      eventReadDenied,
      eventUpdateDenied,
      eventDeleteDenied
    ].every(Boolean));
    step = 'database-defaults-and-canonical-email';
    await app.query('BEGIN');
    let defaults, uniqueDenied = false, noncanonicalDenied = false;
    try {
      defaults = (await app.query('INSERT INTO app.users(id,email,name,"updatedAt") VALUES($1,$2,$3,now()) RETURNING status,role', [randomUUID(), 'db.fixture@space-hub.invalid', 'Uncommitted fixture'])).rows[0];
      await app.query('SAVEPOINT unique_probe');
      try {
        await app.query('INSERT INTO app.users(id,email,name,"updatedAt") VALUES($1,$2,$3,now())', [randomUUID(), 'db.fixture@space-hub.invalid', 'Uncommitted duplicate']);

      } catch (error) {
        uniqueDenied = error.code === '23505';

      }
      await app.query('ROLLBACK TO SAVEPOINT unique_probe');
      await app.query('SAVEPOINT canonical_probe');
      try {
        await app.query('INSERT INTO app.users(id,email,name,"updatedAt") VALUES($1,$2,$3,now())', [randomUUID(), 'Mixed@SPACE-HUB.invalid', 'Uncommitted noncanonical']);

      } catch (error) {
        noncanonicalDenied = error.code === '23514';

      }
      await app.query('ROLLBACK TO SAVEPOINT canonical_probe');
    } finally {
      await app.query('ROLLBACK');

    }
    requireFlag(defaults.status === 'PENDING' && defaults.role === 'MEMBER' && uniqueDenied && noncanonicalDenied);
    step = 'actual-member-service-transaction';
    const before = await snapshot(client);
    const prisma = new PrismaService(readRuntimeConfig(loadTargetEnv('app', 'test')));
    let safePublic = false, credentialRoundTrip = false, pendingEvent = false, duplicateSanitized = false;
    const rollbackSentinel = new Error('F05_EXPECTED_ROLLBACK');
    try {
      await prisma.$transaction(async tx => {
        const facade = {
          $transaction: async work => work(tx),
          user: tx.user,
          passwordCredential: tx.passwordCredential
        };
        const members = new MembersService(facade);
        const credentials = new PasswordCredentialsService(facade);
        const eventCountBefore = (await tx.memberSecurityEvent.findMany({ select: { id: true } })).length;
        const member = await members.createPendingMember({ email: ' Member.Fixture@space-hub.invalid ', name: 'Uncommitted Member' });
        const publicMember = await members.findPublicMember(member.id);
        safePublic = member.status === 'PENDING' && member.role === 'MEMBER'
          && member.email === 'member.fixture@space-hub.invalid'
          && publicMember.id === member.id
          && !('credential' in publicMember)
          && !('passwordHash' in publicMember);
        pendingEvent = (await tx.memberSecurityEvent.findMany({ select: { id: true } })).length === eventCountBefore + 1;
        const password = 'synthetic-uncommitted-credential';
        const returned = await credentials.create(member.id, password);
        credentialRoundTrip = returned === undefined && await credentials.verify(member.id, password)
          && !(await credentials.verify(member.id, 'wrong-password'));
        try {
          await members.createPendingMember({ email: 'MEMBER.FIXTURE@SPACE-HUB.INVALID', name: 'Duplicate' });

        } catch (error) {
          duplicateSanitized = error.message === 'EMAIL_UNAVAILABLE';

        }
        throw rollbackSentinel;
      }, { timeout: 10000 });
    } catch (error) {
      if (error !== rollbackSentinel) throw error;

    }
    finally {
      await prisma.$disconnect();

    }
    requireFlag(safePublic && credentialRoundTrip && pendingEvent && duplicateSanitized);
    requireFlag(JSON.stringify(await snapshot(client)) === JSON.stringify(before));
    result = {
      bootstrapReadDenied,
      bootstrapWriteDenied,
      metadataDenied,
      publicDenied,
      eventReadDenied,
      eventUpdateDenied,
      eventDeleteDenied,
      defaultsSafe: true,
      uniqueDenied,
      noncanonicalDenied,
      safePublic,
      credentialRoundTrip,
      pendingEvent,
      duplicateSanitized,
      clean: true
    };
  }
  if (command === 'race') {
    step = 'first-bootstrap-concurrency';
    const before = await snapshot(client);
    requireFlag(before.users === 0 && !before.initialized);
    const input = readBootstrapInput('test');
    const second = await connect();
    const outcomes = (await Promise.allSettled([bootstrapAdmin(client, input), bootstrapAdmin(second, input)])).map(item => item.status === 'fulfilled' ? 'CREATED' : item.reason instanceof BootstrapError ? item.reason.code : 'FAILED');
    const state = await snapshot(client);
    requireFlag(outcomes.filter(value => value === 'CREATED').length === 1
      && outcomes.filter(value => value === 'BOOTSTRAP_COMPLETE').length === 1
      && state.users === 1
      && state.credentials === 1
      && state.events === 1
      && state.initialized);
    result = {
      outcomes: outcomes.sort(),
      state,
      persistentStatePreserved: true
    };
  }
  if (command === 'postconditions') {
    step = 'stored-credential-and-single-initial-admin';
    const before = await snapshot(client);
    requireFlag(before.users === 1 && before.credentials === 1 && before.events === 1 && before.initialized);
    const input = readBootstrapInput('test');
    const stored = await client.query('SELECT u.id,u.email,u.status,u.role,c."passwordHash",s."initialUserId",e.kind,e."reasonCode",e."actorId" FROM app.users u JOIN app.password_credentials c ON c."userId"=u.id JOIN app.bootstrap_state s ON s."initialUserId"=u.id JOIN app.member_security_events e ON e."userId"=u.id');
    const row = stored.rows[0];
    const adminCorrect = stored.rowCount === 1 && row.status === 'ACTIVE' && row.role === 'SUPER_ADMIN'
      && row.email === input.email
      && row.id === row.initialUserId;
    const eventCorrect = row.kind === 'BOOTSTRAP_COMPLETED' && row.reasonCode === 'OFFLINE_INITIAL_ADMIN'
      && row.actorId === null;
    const credentialCorrect = await verifyPassword(input.password, row.passwordHash)
      && !(await verifyPassword('wrong-password', row.passwordHash));
    requireFlag(adminCorrect && eventCorrect && credentialCorrect);
    step = 'permanent-repeat-refusal';
    let repeatRejected = false;
    try {
      await bootstrapAdmin(client, input);

    } catch (error) {
      repeatRejected = error instanceof BootstrapError && error.code === 'BOOTSTRAP_COMPLETE';

    }
    requireFlag(repeatRejected);
    const prepared = await prepareBootstrap(input);
    let changedAdminStillRejected = false;
    await client.query('BEGIN');
    try {
      await client.query('UPDATE app.users SET status=$1,role=$2 WHERE id=$3', ['SUSPENDED', 'MEMBER', row.id]);
      try {
        await bootstrapWithinTransaction(client, prepared);

      } catch (error) {
        changedAdminStillRejected = error instanceof BootstrapError && error.code === 'BOOTSTRAP_COMPLETE';

      }
    } finally {
      await client.query('ROLLBACK');

    }
    requireFlag(changedAdminStillRejected && JSON.stringify(await snapshot(client)) === JSON.stringify(before));
    result = {
      adminCorrect,
      eventCorrect,
      credentialCorrect,
      repeatRejected,
      changedAdminStillRejected,
      statePreserved: true,
      values: 'hidden'
    };
  }
  console.log(JSON.stringify({
    event: 'F05_QA_RESULT',
    command,
    target: 'test',
    result
  }));
} catch {
  console.log(JSON.stringify({
    event: 'F05_QA_FAILED',
    command: allowed.includes(command) ? command : 'invalid',
    target: 'test-only',
    step,
    values: 'hidden'
  }));
  process.exitCode = 1;
} finally {
  for (const client of clients) await client.end().catch(() => { });

}
