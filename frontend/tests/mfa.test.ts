import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthError, SessionController, parseAuth } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import { MfaController, mfaMessage, needsMfa, parseEnrollment } from '../src/features/auth/mfa.ts';
const passwordOnly: AuthState = {
  user: {
    id: 'synthetic-admin',
    email: 'admin@example.invalid',
    name: '합성 운영자',
    status: 'ACTIVE',
    role: 'SUPER_ADMIN'
  },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
  passwordChangeRequired: false,
  passwordChangeExpiresAt: null,
  assurance: 'PASSWORD_ONLY',
  csrfToken: 'synthetic-csrf',
  mfa: { freshnessPolicy: 'RECENT' as const, required: true, factorState: 'NONE', verified: false, freshUntil: null }
};
const verified: AuthState = {
  ...passwordOnly,
  csrfToken: 'synthetic-rotated',
  assurance: 'PASSWORD_TOTP',
  mfa: { freshnessPolicy: 'RECENT' as const, required: true, factorState: 'ACTIVE', verified: true, freshUntil: '2030-01-01T00:05:00Z' }
};
const recovery: AuthState = {
  ...passwordOnly,
  assurance: 'RECOVERY_ONLY',
  mfa: { freshnessPolicy: 'RECENT' as const, required: true, factorState: 'RECOVERY_REQUIRED', verified: false, freshUntil: null }
};
const enrollment = {
  enrollmentId: 'synthetic-enrollment',
  expiresAt: '2030-01-01T00:05:00Z',
  secret: 'A'.repeat(32),
  otpauthUri: 'otpauth://totp/synthetic',
  qrDataUrl: 'data:image/png;base64,AA=='
};
const codes = Array.from({ length: 10 }, (_, index) => `SYNTHETIC-${index}-RECOVERY`);
async function session(auth = passwordOnly) {
  const value = new SessionController(async () => Response.json(auth));
  await value.refresh();
  return value;
}

test(
  'MFA AuthState requires policy metadata and preserves required=true after verification',
  () => {
    assert.equal(needsMfa(parseAuth(passwordOnly)), true);
    assert.equal(needsMfa(parseAuth(verified)), false);
    assert.equal(parseAuth(verified).mfa.required, true);
    assert.equal(needsMfa(parseAuth(recovery)), true);
    assert.throws(() => parseAuth({ ...passwordOnly, mfa: undefined }));
    assert.throws(() => parseAuth({ ...passwordOnly, mfa: { ...passwordOnly.mfa, required: false } }));
    assert.throws(() => parseAuth({ ...passwordOnly, mfa: { ...passwordOnly.mfa, verified: true } }));
  }
);

test(
  'registration uses private data URL only and confirm rotates AuthState/CSRF and displays exactly ten transient codes',
  async () => {
    assert.throws(() => parseEnrollment({ ...enrollment, qrDataUrl: 'https://external.invalid/qr' }));
    const auth = await session();
    const calls: string[] = [];
    const controller = new MfaController(auth, async (path, init) => {
      calls.push(path);
      assert.equal(init.credentials, 'same-origin');
      assert.equal(init.cache, 'no-store');
      assert.ok(init.signal);
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), 'synthetic-csrf');
      if (path.endsWith('/start')) return Response.json(enrollment);
      assert.deepEqual(JSON.parse(String(init.body)), { enrollmentId: enrollment.enrollmentId, code: '012345' });
      return Response.json({ auth: verified, recoveryCodes: codes });
    });
    assert.equal(await controller.action('enrollment/start', { password: 'synthetic password only' }), true);
    assert.equal(controller.getSnapshot().enrollment?.secret, enrollment.secret);
    assert.equal(await controller.action('enrollment/confirm', { enrollmentId: enrollment.enrollmentId, code: '012345' }), true);
    assert.equal(auth.getSnapshot().auth?.csrfToken, verified.csrfToken);
    assert.equal(auth.getSnapshot().auth?.assurance, 'PASSWORD_TOTP');
    assert.equal(controller.getSnapshot().enrollment, null);
    assert.deepEqual(controller.getSnapshot().codes, codes);
    controller.clearCodes();
    assert.equal(controller.getSnapshot().codes, null);
    assert.equal(calls.length, 2);
    controller.dispose();
  }
);

test(
  'account changes and route exit abort late private enrollment or code responses',
  async () => {
    const auth = await session();
    let resolve!: (response: Response) => void;
    let signal: AbortSignal | null | undefined;
    const controller = new MfaController(auth, async (_path, init) => {
      signal = init.signal;
      return new Promise<Response>((done) => {
        resolve = done;
      });
    });
    const pending = controller.action('enrollment/start', { password: 'synthetic password' });
    await auth.refresh(true);
    assert.equal(signal?.aborted, true);
    resolve(Response.json(enrollment));
    assert.equal(await pending, false);
    assert.equal(controller.getSnapshot().enrollment, null);
    const late = controller.action('enrollment/start', { password: 'synthetic password' });
    controller.clearEnrollment();
    resolve(Response.json(enrollment));
    assert.equal(await late, false);
    controller.dispose();
  }
);

test(
  'MFA duplicate POSTs are suppressed and CSRF failure prepares readonly state without replay',
  async () => {
    const auth = await session();
    let resolve!: (response: Response) => void;
    let posts = 0;
    const controller = new MfaController(auth, async () => {
      ++posts;
      return new Promise<Response>((done) => {
        resolve = done;
      });
    });
    const pending = controller.action('verify', { code: '012345' });
    assert.equal(await controller.action('verify', { code: '012345' }), false);
    resolve(Response.json({ error: { code: 'CSRF_INVALID', message: 'private secret' } }, { status: 403 }));
    assert.equal(await pending, false);
    assert.equal(posts, 1);
    assert.match(controller.getSnapshot().message, /직접 제출/);
    assert.doesNotMatch(controller.getSnapshot().message, /private secret/);
    controller.dispose();
  }
);

test(
  'recovery and offline grants receive only restricted AuthState and no automatic enrollment',
  async () => {
    for (const action of ['recover', 'recover-offline'] as const) {
      const auth = await session();
      const paths: string[] = [];
      const controller = new MfaController(auth, async (path) => {
        paths.push(path);
        return Response.json({ auth: recovery, recoveryExpiresAt: '2030-01-01T00:10:00Z' });
      });
      assert.equal(
        await controller.action(
          action,
          {
            password: 'synthetic',
            ...(action === 'recover' ? { recoveryCode: 'synthetic-code' } : { grant: 'synthetic-grant' })
          }
        ),
        true
      );
      assert.equal(auth.getSnapshot().auth?.assurance, 'RECOVERY_ONLY');
      assert.equal(controller.getSnapshot().enrollment, null);
      assert.equal(paths.length, 1);
      controller.dispose();
    }
  }
);

test(
  'security reads are readonly and code rotation preserves factor proof while clearing on session change',
  async () => {
    const auth = await session(verified);
    const paths: string[] = [];
    const controller = new MfaController(auth, async (path, init) => {
      paths.push(path);
      if (path.endsWith('/status')) return Response.json({ factorState: 'ACTIVE', enrollmentRequired: false, recoveryExpiresAt: null });
      if (path.endsWith('/security')) return Response.json({ factorState: 'ACTIVE', recoveryCodesRemaining: 10, freshUntil: verified.mfa.freshUntil });
      assert.equal(init.method, 'POST');
      assert.equal(init.body, undefined);
      return Response.json({ recoveryCodes: codes });
    });
    await controller.read();
    assert.equal(controller.getSnapshot().security?.recoveryCodesRemaining, 10);
    assert.ok(paths.every((path) => !path.endsWith('/me')));
    assert.equal(await controller.action('recovery-codes/rotate'), true);
    assert.equal(auth.getSnapshot().auth?.assurance, 'PASSWORD_TOTP');
    assert.equal(controller.getSnapshot().codes?.length, 10);
    await auth.refresh(true);
    assert.equal(controller.getSnapshot().codes, null);
    controller.dispose();
  }
);

test(
  'MFA fixed errors never reflect secrets and failed/invalid responses cannot claim success',
  async () => {
    assert.doesNotMatch(mfaMessage(new AuthError(500, 'SECRET_INTERNAL')), /SECRET_INTERNAL/);
    assert.match(mfaMessage(new AuthError(403, 'MFA_FRESH_REQUIRED')), /비밀번호와 새 인증 번호/);
    assert.match(mfaMessage(new AuthError(429, 'AUTH_RATE_LIMITED', 30)), /30초/);
    const auth = await session();
    let posts = 0;
    const controller = new MfaController(auth, async () => {
      ++posts;
      throw new Error('synthetic private details');
    });
    assert.equal(await controller.action('verify', { code: '012345' }), false);
    assert.equal(posts, 1);
    assert.doesNotMatch(controller.getSnapshot().message, /synthetic private/);
    assert.equal(auth.getSnapshot().auth?.assurance, 'PASSWORD_ONLY');
    controller.dispose();
  }
);
