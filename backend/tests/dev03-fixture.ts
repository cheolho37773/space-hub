import assert from 'node:assert/strict';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import { APP_CONFIG, readRuntimeConfig, type RuntimeConfig } from '../src/common/config/runtime.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { AUTH_CONFIG, tokenHash } from '../src/modules/auth/auth-security.js';
import { BuildingService } from '../src/modules/buildings/building.service.js';
import { databaseUrl } from '../scripts/settings.mjs';

const token = 'A'.repeat(43);
export function dev03Values(target: 'dev' | 'test' = 'dev') {
  return {
    DATABASE_URL: databaseUrl(target, 'space_hub_app', 'Synthetic DEV03 configuration credential'),
    API_HOST: '127.0.0.1',
    API_PORT: target === 'dev' ? '43121' : '3001',
    NODE_ENV: target === 'dev' ? 'development' : 'test'
  };
}

export function dev03Runtime(disabled: boolean, target: 'dev' | 'test' = 'dev'): RuntimeConfig {
  return readRuntimeConfig({ ...dev03Values(target), DEV_DISABLE_RESOURCE_RATE_LIMIT: String(disabled) });
}

export function dev03Actor(overrides: Partial<Actor> = {}): Actor {
  const now = Date.now();
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'dev03@space-hub.invalid',
    name: 'Synthetic operator',
    status: 'ACTIVE',
    role: 'SUPER_ADMIN',
    authVersion: 1,
    issuedVersion: 1,
    tokenHash: tokenHash(token),
    revokedAt: null,
    absoluteExpiresAt: new Date(now + 28800000),
    idleExpiresAt: new Date(now + 1800000),
    mfaVerifiedAt: new Date(now - 1000),
    factorState: 'ACTIVE',
    factorVersion: 'factor-v1',
    mfaFactorVersion: 'factor-v1',
    familyId: '22222222-2222-4222-8222-222222222222',
    authenticationMethod: 'PASSWORD',
    passwordLoginAvailable: true,
    googleLoginAvailable: false,
    mustChangePassword: false,
    ...overrides
  };
}

// No listener, env-file read or real Prisma connection. Real authenticate,
// requireFreshMfa, security and browser.rate run against this small SQL boundary.
export async function createDev03Fixture(options: { runtime?: RuntimeConfig; authTarget?: 'dev' | 'test' } = {}) {
  let current = dev03Actor();
  let counterWrites = 0;
  let sessionWrites = 0;
  const counters = new Map<string, number>();
  const calls: { purpose: string; identity: string; limit: number }[] = [];
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join('');
      if (query.includes('INSERT INTO app.auth_throttles')) {
        assert.equal(typeof values[0], 'string');
        const key = String(values[0]);
        const count = (counters.get(key) ?? 0) + 1;
        counters.set(key, count);
        counterWrites++;
        return [{ count }];
      }
      if (query.includes('SELECT "userId" AS id FROM app.sessions')) {
        return values[0] === current.tokenHash ? [{ id: current.id }] : [];
      }
      if (query.includes('SELECT u.id,u.email')) return [structuredClone(current)];
      return [];
    },
    $executeRaw: async () => {
      sessionWrites++;
      return 1;
    }
  };
  const db = {
    ...tx,
    $transaction: async <T>(work: (transaction: typeof tx) => Promise<T>) => work(tx)
  };
  const target = options.authTarget ?? 'dev';
  const module = await Test.createTestingModule({
    providers: [
      AuthService,
      BuildingService,
      { provide: PrismaService, useValue: db },
      {
        provide: AUTH_CONFIG,
        useValue: { target, secret: 'D'.repeat(43), origin: `http://127.0.0.1:${target === 'dev' ? 43122 : 5174}`, secure: false }
      },
      ...(options.runtime ? [{ provide: APP_CONFIG, useValue: options.runtime }] : [])
    ]
  }).compile();
  const auth = module.get(AuthService);
  const rate = auth.browser.rate.bind(auth.browser);
  auth.browser.rate = async (purpose, identity, limit) => {
    calls.push({ purpose, identity, limit });
    return rate(purpose, identity, limit);
  };
  const socket = new Socket();
  const request = new IncomingMessage(socket) as Request;
  request.headers = {
    cookie: `sh_session_${target}=` + token,
    origin: auth.security.config.origin,
    'x-csrf-token': auth.security.sessionCsrf(current.tokenHash)
  };
  Object.defineProperty(request, 'ip', { value: '127.0.0.1' });
  return {
    auth,
    buildings: module.get(BuildingService),
    request,
    setActor(overrides: Partial<Actor>) {
      current = dev03Actor(overrides);
    },
    actor: () => structuredClone(current),
    stats: () => ({ rateCalls: [...calls], counterWrites, sessionWrites }),
    async close() {
      await module.close();
      socket.destroy();
    }
  };
}
