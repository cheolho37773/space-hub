export const SLACK_CONFIG = Symbol('SLACK_CONFIG');
export const SLACK_CLIENT = Symbol('SLACK_CLIENT');
export type SlackConfig = Readonly<{
  target: 'dev' | 'test' | 'prod';
  enabled: boolean;
  botToken: string;
  teamId: string;
  envLabel: 'TEST' | 'DEV' | 'PROD' | null;
  apiBase: string;
}>;
// PROD messages carry no environment marker; other environments are prefixed.
export const envPrefix = (label: SlackConfig['envLabel']): string => label === 'PROD' ? '' : `[space-hub ${label ?? 'DEV'}] `;
