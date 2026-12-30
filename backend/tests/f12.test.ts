import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { validateGoogleSettings } from '../scripts/google-settings.mjs';
import { GoogleOidcProvider, type GoogleConfig } from '../src/modules/auth/google-provider.js';
import { openGoogle, sealGoogle } from '../src/modules/auth/google-crypto.js';
import { AuthError } from '../src/modules/auth/auth-security.js';

const key = randomBytes(32).toString('base64url');
const settings: GoogleConfig = {
  target: 'test', enabled: true, clientId: 'synthetic.apps.googleusercontent.com', clientSecret: 'Synthetic-client-secret',
  encryptionKey: key, redirectUri: 'http://127.0.0.1:5174/api/auth/google/callback'
};
const safeFailure = (error: unknown) => error instanceof AuthError && error.code === 'OAUTH_PROVIDER_UNAVAILABLE';

test('F12 configuration disables safely, rejects target/redirect/key/conflict errors without secret output', () => {
  assert.equal(validateGoogleSettings({}, 'dev').enabled, false);
  const values = { GOOGLE_OAUTH_ENABLED: 'true', GOOGLE_CLIENT_ID: settings.clientId, GOOGLE_CLIENT_SECRET: settings.clientSecret,
    GOOGLE_REDIRECT_URI: settings.redirectUri, GOOGLE_FLOW_ENCRYPTION_KEY: key };
  assert.equal(validateGoogleSettings(values, 'test').enabled, true);
  for (const override of [
    { GOOGLE_REDIRECT_URI: 'http://localhost:5174/api/auth/google/callback' },
    { GOOGLE_FLOW_ENCRYPTION_KEY: key + '=' }, { GOOGLE_OAUTH_ENABLED: '1' }, { GOOGLE_CLIENT_SECRET: '' }
  ]) assert.throws(() => validateGoogleSettings({ ...values, ...override }, 'test'));
  assert.throws(() => validateGoogleSettings(values, 'dev'));
  assert.throws(() => validateGoogleSettings(values, 'test', { GOOGLE_CLIENT_SECRET: 'conflict' }));
});

test('F12 encrypted flow/proof is canonical and bound to target AAD; tamper fails closed', () => {
  const value = { nonce: 'Synthetic nonce', verifier: 'Synthetic verifier' };
  const sealed = sealGoogle(value, key, 'flow:test');
  assert.equal(JSON.stringify(openGoogle(sealed, key, 'flow:test')) === JSON.stringify(value), true);
  for (const [candidate, aad] of [[sealed + '=', 'flow:test'], [sealed, 'proof:test'], [(sealed.startsWith('A') ? 'B' : 'A') + sealed.slice(1), 'flow:test']]) {
    assert.throws(() => openGoogle(candidate!, key, aad!));
  }
});

test('F12 real openid-client verifies signed OIDC with PKCE/state/nonce and rejects signature/claim faults without retry', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const bad = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'f12-synthetic', alg: 'RS256', use: 'sig' };
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const faults = ['none', 'nonce', 'issuer', 'audience', 'expired', 'future', 'signature', 'missing-token'] as const;
  for (const fault of faults) {
    let exchanges = 0;
    const provider = new GoogleOidcProvider(settings);
    const auth = new URL(await provider.authorization(state, nonce, verifier));
    assert.equal(auth.searchParams.get('scope'), 'openid email');
    assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(auth.searchParams.get('code_challenge') === createHash('sha256').update(verifier).digest('base64url'), true);
    provider.testTransport(async (input, init) => {
      if (String(input) === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
      assert.equal(String(input), 'https://oauth2.googleapis.com/token');
      exchanges++;
      const body = new URLSearchParams(String(init?.body));
      assert.equal(body.get('code_verifier') === verifier, true);
      const now = Math.floor(Date.now() / 1000);
      const payload = { iss: fault === 'issuer' ? 'https://invalid.example' : 'https://accounts.google.com',
        sub: 'synthetic-subject', aud: fault === 'audience' ? 'wrong-client' : settings.clientId,
        exp: fault === 'expired' ? now - 120 : now + 300, iat: fault === 'future' ? now + 120 : now,
        nonce: fault === 'nonce' ? 'wrong-nonce' : nonce, email: 'synthetic@space-hub.invalid', email_verified: true };
      const parts = [Buffer.from(JSON.stringify({ alg: 'RS256', kid: jwk.kid })).toString('base64url'), Buffer.from(JSON.stringify(payload)).toString('base64url')];
      const jwt = parts.join('.') + '.' + sign('RSA-SHA256', Buffer.from(parts.join('.')), fault === 'signature' ? bad.privateKey : privateKey).toString('base64url');
      return Response.json({ access_token: 'synthetic-access', token_type: 'Bearer', expires_in: 300, ...(fault === 'missing-token' ? {} : { id_token: jwt }) });
    });
    const callback = new URL(settings.redirectUri);
    callback.search = new URLSearchParams({ code: 'synthetic-code', state }).toString();
    if (fault === 'none') {
      const claims = await provider.exchange(callback, state, nonce, verifier);
      assert.equal(claims.sub === 'synthetic-subject' && claims.emailVerified, true);
    } else await assert.rejects(() => provider.exchange(callback, state, nonce, verifier), safeFailure);
    assert.equal(exchanges, 1);
  }
  const disabled = new GoogleOidcProvider({ ...settings, enabled: false });
  await assert.rejects(() => disabled.authorization(state, nonce, verifier));
});
