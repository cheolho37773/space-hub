import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prodSettings } from './prod-settings.mjs';
import { BACKEND, readPrivateEnv, targetOf } from './settings.mjs';

export const SLACK_DEFAULT_BASE = 'https://slack.com/api';
const KEYS = ['SLACK_ENABLED', 'SLACK_BOT_TOKEN', 'SLACK_TEAM_ID', 'SLACK_ENV_LABEL', 'SLACK_API_BASE'];

function apiBase(value) {
  if (value === undefined || value === '') return SLACK_DEFAULT_BASE;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid SLACK_API_BASE');
  }
  const loopback = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (value !== SLACK_DEFAULT_BASE && !loopback) throw new Error('Invalid SLACK_API_BASE');
  if (url.username || url.password || url.search || url.hash) throw new Error('Invalid SLACK_API_BASE');
  return value.replace(/\/+$/, '');
}

export function validateSlackSettings(values, target, inherited = {}) {
  targetOf(target);
  if (Object.keys(values).some(key => !KEYS.includes(key)) || KEYS.some(key => inherited[key] !== undefined && inherited[key] !== values[key])) {
    throw new Error('Invalid or conflicting Slack settings; values hidden');
  }
  const enabled = values.SLACK_ENABLED || 'false';
  if (!['true', 'false'].includes(enabled)) throw new Error('Invalid SLACK_ENABLED');
  const label = values.SLACK_ENV_LABEL || null;
  if (label !== null && !['TEST', 'DEV'].includes(label)) throw new Error('Invalid SLACK_ENV_LABEL');
  const teamId = values.SLACK_TEAM_ID || '';
  if (teamId && !/^T[A-Z0-9]{6,}$/.test(teamId)) throw new Error('Invalid SLACK_TEAM_ID');
  const token = values.SLACK_BOT_TOKEN || '';
  if (token && !/^xoxb-[A-Za-z0-9-]{10,200}$/.test(token)) throw new Error('Invalid SLACK_BOT_TOKEN; value hidden');
  if (enabled === 'true' && (!token || !teamId || !label)) throw new Error('Missing Slack enabled settings; values hidden');
  return Object.freeze({
    target,
    enabled: enabled === 'true',
    botToken: token,
    teamId,
    envLabel: label,
    apiBase: apiBase(values.SLACK_API_BASE)
  });
}
export function loadSlackSettings(target, inherited = process.env) {
  if (target === 'prod') return prodSettings(inherited).slack;
  const path = join(BACKEND, `.env.slack.${target}`);
  return validateSlackSettings(existsSync(path) ? readPrivateEnv(path) : {}, target, inherited);
}
export function prepareSlackSettings(target) {
  targetOf(target);
  const path = join(BACKEND, `.env.slack.${target}`);
  if (existsSync(path)) {
    loadSlackSettings(target);
    return false;
  }
  const values = {
    SLACK_ENABLED: 'false',
    SLACK_BOT_TOKEN: '',
    SLACK_TEAM_ID: '',
    SLACK_ENV_LABEL: target === 'test' ? 'TEST' : 'DEV'
  };
  validateSlackSettings(values, target);
  writeFileSync(path, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(''), { flag: 'wx', mode: 0o600 });
  return true;
}
