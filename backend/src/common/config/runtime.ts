import { runtimeConfig } from '../../../scripts/settings.mjs';

export type RuntimeConfig = Readonly<{
  target: 'dev' | 'test';
  host: string;
  port: number;
  databaseUrl: string;
  marker: string;
  mfaFreshnessPolicy: 'RECENT' | 'DEV_SESSION';
}>;
export const APP_CONFIG = Symbol('APP_CONFIG');
export function readRuntimeConfig(input: NodeJS.ProcessEnv): RuntimeConfig {
  return runtimeConfig(input) as RuntimeConfig;
}
