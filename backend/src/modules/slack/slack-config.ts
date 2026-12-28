export const SLACK_CONFIG = Symbol('SLACK_CONFIG');
export const SLACK_CLIENT = Symbol('SLACK_CLIENT');
export type SlackConfig = Readonly<{
  target: 'dev' | 'test';
  enabled: boolean;
  botToken: string;
  teamId: string;
  envLabel: 'TEST' | 'DEV' | null;
  apiBase: string;
}>;
