import { Inject, Injectable } from '@nestjs/common';
import * as oidc from 'openid-client';
import { AuthError } from './auth-security.js';
import { PROFILES } from '../../../scripts/prod-settings.mjs';

export const GOOGLE_CONFIG = Symbol('GOOGLE_CONFIG');
export type GoogleConfig = Readonly<{
  target: 'dev' | 'test' | 'prod'; profile?: 'live' | 'demo'; enabled: boolean; clientId: string; clientSecret: string;
  redirectUri: string; encryptionKey: string
}>;
export type GoogleClaims = { sub: string; email: string | null; emailVerified: boolean; expiresAt: number };
const TOKEN = 'https://oauth2.googleapis.com/token';
const JWKS = 'https://www.googleapis.com/oauth2/v3/certs';

@Injectable()
export class GoogleOidcProvider {
  private readonly oidc: oidc.Configuration | null;
  constructor(@Inject(GOOGLE_CONFIG) readonly settings: GoogleConfig) {
    const origin = settings.target === 'prod' ? PROFILES[settings.profile ?? 'live']?.origin : `http://127.0.0.1:${settings.target === 'dev' ? '43122' : '5174'}`;
    if (!['dev', 'test', 'prod'].includes(settings.target)
      || settings.redirectUri !== `${origin}/api/auth/google/callback`
      || settings.enabled && !/^[A-Za-z0-9_-]{43}$/.test(settings.encryptionKey)) throw new Error('Unsupported Google configuration');
    this.oidc = settings.enabled ? new oidc.Configuration({
      issuer: 'https://accounts.google.com',
      authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      token_endpoint: TOKEN, jwks_uri: JWKS,
      response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256']
    }, settings.clientId, { client_secret: settings.clientSecret, id_token_signed_response_alg: 'RS256' }) : null;
    if (this.oidc) {
      this.oidc.timeout = 5;
      oidc.enableNonRepudiationChecks(this.oidc);
      this.oidc[oidc.customFetch] = async (url, options) => {
        if (![TOKEN, JWKS].includes(String(url))) throw new Error('Provider endpoint forbidden');
        const body = options.body instanceof Uint8Array ? new Uint8Array(options.body).buffer : options.body;
        return fetch(url, { ...options, body, redirect: 'error' });
      };
    }
  }

  // Explicit test-only injection preserves the real OIDC/JWT verification implementation.
  testTransport(transport: typeof fetch): void {
    if (this.settings.target !== 'test' || !this.oidc) throw new Error('Test provider unavailable');
    this.oidc[oidc.customFetch] = (url, options) => {
      const body = options.body instanceof Uint8Array ? new Uint8Array(options.body).buffer : options.body;
      return transport(url, { ...options, body, redirect: 'error' });
    };
  }

  private configured(): oidc.Configuration {
    if (!this.oidc) throw new AuthError('OAUTH_NOT_CONFIGURED', 503);
    return this.oidc;
  }

  async authorization(state: string, nonce: string, verifier: string): Promise<string> {
    return oidc.buildAuthorizationUrl(this.configured(), {
      redirect_uri: this.settings.redirectUri, scope: 'openid email', response_type: 'code', prompt: 'select_account',
      state, nonce, code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier)
    }).href;
  }

  async exchange(url: URL, state: string, nonce: string, verifier: string): Promise<GoogleClaims> {
    try {
      const tokens = await oidc.authorizationCodeGrant(this.configured(), url, {
        expectedState: state, expectedNonce: nonce, pkceCodeVerifier: verifier, idTokenExpected: true
      });
      const claims = tokens.claims();
      if (!claims || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255
        || /[\u0000-\u001f\u007f]/.test(claims.sub)
        || typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()
        || typeof claims.iat !== 'number' || claims.iat * 1000 > Date.now() + 30000
        || claims.azp !== undefined && claims.azp !== this.settings.clientId) {
        throw new Error('Invalid identity claims');
      }
      return {
        sub: claims.sub,
        email: typeof claims.email === 'string' ? claims.email : null,
        emailVerified: claims.email_verified === true,
        expiresAt: claims.exp * 1000
      };
    } catch { throw new AuthError('OAUTH_PROVIDER_UNAVAILABLE', 503); }
  }
}
