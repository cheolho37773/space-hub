import 'reflect-metadata';
import { Controller, Get, Post, Body, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IsInt, IsString, MaxLength, Min, Max } from 'class-validator';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { readRuntimeConfig, type RuntimeConfig } from '../src/common/config/runtime.js';
import { configureHttp, type LogSink } from '../src/common/http/configure.js';
import { databaseUrl } from '../scripts/settings.mjs';

export function syntheticConfig(): RuntimeConfig {
  return readRuntimeConfig({
    DATABASE_URL: databaseUrl('test', 'space_hub_app', 'SYNTHETIC_password_only_for_unit_tests'),
    API_HOST: '127.0.0.1',
    API_PORT: '3001',
    NODE_ENV: 'test'
  });
}
export function syntheticMfaConfig() {
  return {
    target: 'test' as const,
    keyId: 'local-test-v1',
    encryptionKey: 'A'.repeat(43),
    recoverySecret: 'E'.repeat(43)
  };
}
class FixtureDto {
  @IsString() @MaxLength(32) label!: string;
  @IsInt() @Min(0) @Max(10) count!: number;
}
@Controller('__test')
class FixtureController {
  @Post('validation') validate(@Body() _dto: FixtureDto): { ok: true } {
    return { ok: true };
  }
  @Get('failure') fail(): never {
    throw new Error('SENSITIVE_EXCEPTION_SENTINEL');
  }
}
@Module({ controllers: [FixtureController] })
class FixtureModule { }
export async function unitHttpApp(sink: LogSink): Promise<NestExpressApplication> {
  const module = await Test.createTestingModule({
    imports: [AppModule.register(
      syntheticConfig(),
      {
        target: 'test',
        secret: 'A'.repeat(43),
        origin: 'http://127.0.0.1:5174',
        secure: false
      },
      syntheticMfaConfig()
    ), FixtureModule]
  })
    .overrideProvider(PrismaService).useValue(withBrowserCleanup({ isReady: async () => true })).compile();
  const app = module.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
    forceCloseConnections: true
  });
  configureHttp(app, sink);
  await app.listen(0, '127.0.0.1');
  return app;
}
export async function fetchClosed(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { Connection: 'close', ...init.headers },
    signal: AbortSignal.timeout(6000)
  });
}

// Minimal fake of what browser-context bootstrap/cleanup uses; existing members of the wrapped fake win.
function browserTx(): Record<string, unknown> {
  const rows = { deleteMany: async () => ({ count: 0 }), updateMany: async () => ({ count: 0 }), delete: async () => ({}), update: async () => ({}) };
  return {
    $queryRaw: async () => [],
    loginMethodOperation: rows,
    googleAuthFlow: rows,
    googleSignupProof: rows,
    authBrowserContext: { ...rows, findUnique: async () => null, create: async () => ({}) }
  };
}
function fallback<T extends object>(target: T, extra: Record<string, unknown>): T {
  return new Proxy(target, {
    get: (object, key, receiver) => key in object ? Reflect.get(object, key, receiver) : extra[key as string]
  });
}
// Cleanup only (app start): bootstrap stays failing, so DB-less HTTP fixtures still fail safe.
export function withBrowserCleanup<T extends object>(db: T): T {
  const base = db as { $transaction?: (work: (tx: unknown) => unknown) => Promise<unknown> };
  const transaction = async (work: (tx: unknown) => unknown) => base.$transaction
    ? base.$transaction(tx => work(fallback(tx as object, browserTx())))
    : work(browserTx());
  return new Proxy(db, {
    get: (object, key, receiver) => key === '$transaction' ? transaction : Reflect.get(object, key, receiver)
  });
}
export function withBrowserContext<T extends object>(db: T): T {
  const base = db as { $transaction?: (work: (tx: unknown) => unknown) => Promise<unknown> };
  const extra = {
    ...browserTx(),
    $queryRaw: async () => [{ count: 1 }],
    $transaction: async (work: (tx: unknown) => unknown) => base.$transaction
      ? base.$transaction(tx => work(fallback(tx as object, browserTx())))
      : work(browserTx())
  };
  return new Proxy(db, {
    get: (object, key, receiver) => key === '$transaction' ? extra.$transaction : key in object ? Reflect.get(object, key, receiver) : (extra as Record<string, unknown>)[key as string]
  });
}
