// Production settings (B7-a). Values come only from environment variables; no .env* or .private file is opened.
// Errors carry variable NAMES only, never values or URLs.
export const PROD_ORIGIN = 'https://space-hub.jsnspace.com';
export const PROD_HOST = '0.0.0.0';
export const PROD_PORT = 8080;
export const SLACK_PROD_BASE = 'https://slack.com/api';
const KEY43 = /^[A-Za-z0-9_-]{43}$/;
const FORBIDDEN = ['DEV_MFA_SESSION_FRESHNESS', 'DEV_DISABLE_RESOURCE_RATE_LIMIT'];

export class ProdSettingsError extends Error {
  constructor(variables) {
    const names = [...new Set(variables)].filter(name => /^[A-Z][A-Z0-9_]{0,63}$/.test(name));
    super(`Invalid production settings: ${names.join(', ')}; values hidden`);
    this.name = 'ProdSettingsError';
    this.variables = Object.freeze(names);
  }
}

export const isProduction = env => env?.NODE_ENV === 'production';
const canonicalKey = value => typeof value === 'string' && KEY43.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value;
const present = value => value !== undefined;

function databaseOk(value) {
  let url;
  try {
    url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== 'space-hub-postgres' || url.port !== '5432'
      || decodeURIComponent(url.username) !== 'space_hub_app' || decodeURIComponent(url.pathname.slice(1)) !== 'space_hub'
      || url.pathname !== '/space_hub' || url.hash || url.searchParams.size !== 1 || url.searchParams.get('schema') !== 'app') return false;
    const password = decodeURIComponent(url.password);
    return password.length > 0 && !/REPLACE_|CHANGE_ME|[\r\n\0]/i.test(password);
  } catch {
    return false;
  }
}

export function prodSettings(env = process.env) {
  const bad = [];
  const need = (name, ok) => { if (!ok) bad.push(name); };
  need('NODE_ENV', env.NODE_ENV === 'production');
  need('APP_ORIGIN', env.APP_ORIGIN === PROD_ORIGIN);
  need('DATABASE_URL', databaseOk(env.DATABASE_URL));
  need('PORT', !present(env.PORT) || env.PORT === String(PROD_PORT));
  for (const name of FORBIDDEN) if (present(env[name])) bad.push(name);

  need('AUTH_SECRET', canonicalKey(env.AUTH_SECRET));
  need('MFA_KEY_ID', env.MFA_KEY_ID === 'prod-v1');
  need('MFA_ENCRYPTION_KEY', canonicalKey(env.MFA_ENCRYPTION_KEY));
  need('MFA_RECOVERY_SECRET', canonicalKey(env.MFA_RECOVERY_SECRET));

  const googleEnabled = env.GOOGLE_OAUTH_ENABLED ?? 'false';
  need('GOOGLE_OAUTH_ENABLED', ['true', 'false'].includes(googleEnabled));
  const redirectUri = `${PROD_ORIGIN}/api/auth/google/callback`;
  need('GOOGLE_REDIRECT_URI', !present(env.GOOGLE_REDIRECT_URI) || env.GOOGLE_REDIRECT_URI === redirectUri);
  const flowKey = env.GOOGLE_FLOW_ENCRYPTION_KEY;
  need('GOOGLE_FLOW_ENCRYPTION_KEY', present(flowKey) ? canonicalKey(flowKey) : googleEnabled !== 'true');
  if (googleEnabled === 'true') {
    need('GOOGLE_CLIENT_ID', /^[A-Za-z0-9._-]{1,200}\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID ?? ''));
    need('GOOGLE_CLIENT_SECRET', /^[\x21-\x7e]{8,512}$/.test(env.GOOGLE_CLIENT_SECRET ?? ''));
  }

  // Photo storage stays disabled until B7-b; only the key format is validated here.
  need('PHOTO_KEY_ID', env.PHOTO_KEY_ID === 'photos-prod-v1');
  need('PHOTO_ENCRYPTION_KEY', canonicalKey(env.PHOTO_ENCRYPTION_KEY));
  if (present(env.PHOTO_READ_KEYS)) {
    const items = String(env.PHOTO_READ_KEYS).split(',');
    need('PHOTO_READ_KEYS', items.every(item => {
      const at = item.indexOf(':');
      return at > 0 && /^[A-Za-z0-9._-]{1,64}$/.test(item.slice(0, at)) && canonicalKey(item.slice(at + 1));
    }));
  }

  const slackEnabled = env.SLACK_ENABLED ?? 'false';
  need('SLACK_ENABLED', ['true', 'false'].includes(slackEnabled));
  need('SLACK_ENV_LABEL', env.SLACK_ENV_LABEL === undefined || env.SLACK_ENV_LABEL === '' || env.SLACK_ENV_LABEL === 'PROD');
  need('SLACK_TEAM_ID', !env.SLACK_TEAM_ID || /^T[A-Z0-9]{6,}$/.test(env.SLACK_TEAM_ID));
  need('SLACK_BOT_TOKEN', !env.SLACK_BOT_TOKEN || /^xoxb-[A-Za-z0-9-]{10,200}$/.test(env.SLACK_BOT_TOKEN));
  need('SLACK_API_BASE', !present(env.SLACK_API_BASE) || env.SLACK_API_BASE === SLACK_PROD_BASE);
  if (slackEnabled === 'true') {
    need('SLACK_BOT_TOKEN', Boolean(env.SLACK_BOT_TOKEN));
    need('SLACK_TEAM_ID', Boolean(env.SLACK_TEAM_ID));
    need('SLACK_ENV_LABEL', env.SLACK_ENV_LABEL === 'PROD');
  }

  const secrets = [
    ['AUTH_SECRET', env.AUTH_SECRET], ['MFA_ENCRYPTION_KEY', env.MFA_ENCRYPTION_KEY], ['MFA_RECOVERY_SECRET', env.MFA_RECOVERY_SECRET],
    ['GOOGLE_FLOW_ENCRYPTION_KEY', flowKey], ['PHOTO_ENCRYPTION_KEY', env.PHOTO_ENCRYPTION_KEY]
  ].filter(([, value]) => canonicalKey(value));
  for (const [name, value] of secrets) {
    if (secrets.some(([other, candidate]) => other !== name && candidate === value)) bad.push(name);
  }
  if (bad.length) throw new ProdSettingsError(bad);

  return Object.freeze({
    runtime: Object.freeze({
      target: 'prod',
      host: PROD_HOST,
      port: PROD_PORT,
      databaseUrl: env.DATABASE_URL,
      marker: 'F02-prod',
      mfaFreshnessPolicy: 'RECENT',
      disableResourceRateLimit: false
    }),
    auth: Object.freeze({ target: 'prod', secret: env.AUTH_SECRET, origin: PROD_ORIGIN, secure: true }),
    mfa: Object.freeze({
      target: 'prod', keyId: env.MFA_KEY_ID, encryptionKey: env.MFA_ENCRYPTION_KEY, recoverySecret: env.MFA_RECOVERY_SECRET
    }),
    google: Object.freeze({
      target: 'prod',
      enabled: googleEnabled === 'true',
      clientId: env.GOOGLE_CLIENT_ID ?? '',
      clientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
      redirectUri,
      encryptionKey: flowKey ?? ''
    }),
    slack: Object.freeze({
      target: 'prod',
      enabled: slackEnabled === 'true',
      botToken: env.SLACK_BOT_TOKEN || '',
      teamId: env.SLACK_TEAM_ID || '',
      envLabel: 'PROD',
      apiBase: SLACK_PROD_BASE
    }),
    // Storage is connected in B7-b; until then photo uploads keep answering 503.
    photo: Object.freeze({ enabled: false })
  });
}
