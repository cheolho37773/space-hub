import { runtimeConfig, TARGETS, validateUrl } from '../../../scripts/settings.mjs';

export type RuntimeConfig = Readonly<{
  target: 'dev' | 'test' | 'prod';
  // Production only: 'demo' is the guest demo service (B9).
  profile?: 'live' | 'demo';
  host: string;
  port: number;
  databaseUrl: string;
  marker: string;
  mfaFreshnessPolicy: 'RECENT' | 'DEV_SESSION' | 'DEMO_SESSION';
  disableResourceRateLimit?: boolean;
}>;
export const APP_CONFIG = Symbol('APP_CONFIG');
export function isDemo(config?: RuntimeConfig): boolean {
  return config?.target === 'prod' && config.profile === 'demo';
}

export function readRuntimeConfig(input: NodeJS.ProcessEnv): RuntimeConfig {
  return runtimeConfig(input) as RuntimeConfig;
}

export function resourceRateLimitDisabled(config?: RuntimeConfig): boolean {
  if (config?.disableResourceRateLimit === undefined) return false;
  if (typeof config.disableResourceRateLimit !== 'boolean') {
    throw new Error('Invalid runtime resource rate policy; values hidden');
  }
  if (!config.disableResourceRateLimit) return false;
  if (config.target !== 'dev' || config.host !== '127.0.0.1'
    || config.port !== Number(TARGETS.dev.apiPort) || config.marker !== 'F02-dev') {
    throw new Error('Resource rate exemption requires loopback development; values hidden');
  }
  validateUrl(config.databaseUrl, 'dev', 'space_hub_app');
  return true;
}
