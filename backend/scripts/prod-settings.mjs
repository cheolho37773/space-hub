// Production settings (B7-a). Values come only from environment variables; no .env* or .private file is opened.
// Errors carry variable NAMES only, never values or URLs.
// live and demo run the same image (B9). They differ only by this table, their secrets and their own database server.
// Database and role names are equal on purpose (migrations name the roles), so the server name tells them apart.
export const PROFILES = Object.freeze({
  live: Object.freeze({ origin: 'https://space-hub.jsnspace.com', databaseHost: 'space-hub-postgres' }),
  demo: Object.freeze({ origin: 'https://space-hub-demo.jsnspace.com', databaseHost: 'space-hub-demo-postgres' })
});
export const PROD_ORIGIN = PROFILES.live.origin;
export const PROD_HOST = '0.0.0.0';
export const PROD_PORT = 8080;
export const SLACK_PROD_BASE = 'https://slack.com/api';
export const S3_ENDPOINT = 'http://garage.storage.svc.cluster.local:3900';
export const S3_REGION = 'garage';
export const S3_BUCKET = 'space-hub-media';
const PHOTO_ACTIVE_ID = /^photos-prod-v[1-9][0-9]{0,2}$/;
const PHOTO_READ_ID = /^photos-prod-v(0|[1-9][0-9]{0,2})$/;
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

// Missing means live; any other unknown value is refused (null), never guessed.
export function profileOf(env) {
  const value = env?.APP_PROFILE;
  if (value === undefined) return 'live';
  return typeof value === 'string' && Object.hasOwn(PROFILES, value) ? value : null;
}

function databaseOk(value, host) {
  let url;
  try {
    url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== host || url.port !== '5432'
      || decodeURIComponent(url.username) !== 'space_hub_app' || decodeURIComponent(url.pathname.slice(1)) !== 'space_hub'
      || url.pathname !== '/space_hub' || url.hash || url.searchParams.size !== 1 || url.searchParams.get('schema') !== 'app') return false;
    const password = decodeURIComponent(url.password);
    return password.length > 0 && !/REPLACE_|CHANGE_ME|[\r\n\0]/i.test(password);
  } catch {
    return false;
  }
}

export function prodSettings(env = process.env) {
  const profile = profileOf(env);
  if (!profile) throw new ProdSettingsError(['APP_PROFILE']);
  return profile === 'demo' ? demoSettings(env) : liveSettings(env);
}

// Checks shared by both profiles.
function commonProblems(env, profile, need, bad) {
  need('NODE_ENV', env.NODE_ENV === 'production');
  need('APP_ORIGIN', env.APP_ORIGIN === PROFILES[profile].origin);
  need('DATABASE_URL', databaseOk(env.DATABASE_URL, PROFILES[profile].databaseHost));
  need('PORT', !present(env.PORT) || env.PORT === String(PROD_PORT));
  for (const name of FORBIDDEN) if (present(env[name])) bad.push(name);

  need('AUTH_SECRET', canonicalKey(env.AUTH_SECRET));
  need('MFA_KEY_ID', env.MFA_KEY_ID === 'prod-v1');
  need('MFA_ENCRYPTION_KEY', canonicalKey(env.MFA_ENCRYPTION_KEY));
  need('MFA_RECOVERY_SECRET', canonicalKey(env.MFA_RECOVERY_SECRET));
}

function reportReusedSecrets(secrets, bad) {
  const valid = secrets.filter(([, value]) => canonicalKey(value));
  valid.forEach(([name, value], index) => {
    if (valid.some(([, candidate], other) => other !== index && candidate === value)) bad.push(name);
  });
}

function commonConfig(env, profile) {
  return {
    runtime: Object.freeze({
      target: 'prod',
      profile,
      host: PROD_HOST,
      port: PROD_PORT,
      databaseUrl: env.DATABASE_URL,
      marker: 'F02-prod',
      mfaFreshnessPolicy: profile === 'demo' ? 'DEMO_SESSION' : 'RECENT',
      disableResourceRateLimit: false
    }),
    auth: Object.freeze({ target: 'prod', profile, secret: env.AUTH_SECRET, origin: PROFILES[profile].origin, secure: true }),
    mfa: Object.freeze({
      target: 'prod', keyId: env.MFA_KEY_ID, encryptionKey: env.MFA_ENCRYPTION_KEY, recoverySecret: env.MFA_RECOVERY_SECRET
    })
  };
}

// The demo never reaches Google, Slack or the photo bucket. The platform injects S3_* anyway, so S3_* and PHOTO_* are ignored.
function demoSettings(env) {
  const bad = [];
  const need = (name, ok) => { if (!ok) bad.push(name); };
  commonProblems(env, 'demo', need, bad);
  for (const name of ['GOOGLE_OAUTH_ENABLED', 'SLACK_ENABLED']) need(name, !present(env[name]) || env[name] === 'false');
  for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SLACK_BOT_TOKEN', 'SLACK_TEAM_ID']) need(name, !env[name]);
  reportReusedSecrets([
    ['AUTH_SECRET', env.AUTH_SECRET], ['MFA_ENCRYPTION_KEY', env.MFA_ENCRYPTION_KEY], ['MFA_RECOVERY_SECRET', env.MFA_RECOVERY_SECRET]
  ], bad);
  if (bad.length) throw new ProdSettingsError(bad);

  return Object.freeze({
    ...commonConfig(env, 'demo'),
    google: Object.freeze({
      target: 'prod', profile: 'demo', enabled: false, clientId: '', clientSecret: '',
      redirectUri: `${PROFILES.demo.origin}/api/auth/google/callback`, encryptionKey: ''
    }),
    slack: Object.freeze({ target: 'prod', enabled: false, botToken: '', teamId: '', envLabel: 'PROD', apiBase: SLACK_PROD_BASE }),
    photo: Object.freeze({ enabled: false })
  });
}

function liveSettings(env) {
  const bad = [];
  const need = (name, ok) => { if (!ok) bad.push(name); };
  commonProblems(env, 'live', need, bad);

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

  need('PHOTO_KEY_ID', PHOTO_ACTIVE_ID.test(env.PHOTO_KEY_ID ?? ''));
  need('PHOTO_ENCRYPTION_KEY', canonicalKey(env.PHOTO_ENCRYPTION_KEY));
  const readKeys = {};
  if (present(env.PHOTO_READ_KEYS)) {
    const items = String(env.PHOTO_READ_KEYS).split(',').map(item => {
      const at = item.indexOf(':');
      return [item.slice(0, at), item.slice(at + 1)];
    });
    const shapeOk = items.every(([id, value]) => id && PHOTO_READ_ID.test(id) && canonicalKey(value));
    const ids = items.map(([id]) => id);
    const values = items.map(([, value]) => value);
    const unique = new Set(ids).size === ids.length && new Set(values).size === values.length
      && !ids.includes(env.PHOTO_KEY_ID) && !values.includes(env.PHOTO_ENCRYPTION_KEY);
    need('PHOTO_READ_KEYS', shapeOk && unique);
    if (shapeOk && unique) for (const [id, value] of items) readKeys[id] = value;
  }
  const s3Id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(value);
  const s3Secret = value => typeof value === 'string' && /^[\x21-\x7e]{16,256}$/.test(value);
  need('S3_ENDPOINT', env.S3_ENDPOINT === S3_ENDPOINT);
  need('S3_REGION', env.S3_REGION === S3_REGION);
  need('S3_BUCKET', env.S3_BUCKET === S3_BUCKET);
  need('S3_RW_ACCESS_KEY_ID', s3Id(env.S3_RW_ACCESS_KEY_ID));
  need('S3_RW_SECRET_ACCESS_KEY', s3Secret(env.S3_RW_SECRET_ACCESS_KEY));
  need('S3_RO_ACCESS_KEY_ID', s3Id(env.S3_RO_ACCESS_KEY_ID));
  need('S3_RO_SECRET_ACCESS_KEY', s3Secret(env.S3_RO_SECRET_ACCESS_KEY));
  if (env.S3_RW_ACCESS_KEY_ID === env.S3_RO_ACCESS_KEY_ID) bad.push('S3_RO_ACCESS_KEY_ID');
  if (env.S3_RW_SECRET_ACCESS_KEY === env.S3_RO_SECRET_ACCESS_KEY) bad.push('S3_RO_SECRET_ACCESS_KEY');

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

  reportReusedSecrets([
    ['AUTH_SECRET', env.AUTH_SECRET], ['MFA_ENCRYPTION_KEY', env.MFA_ENCRYPTION_KEY], ['MFA_RECOVERY_SECRET', env.MFA_RECOVERY_SECRET],
    ['GOOGLE_FLOW_ENCRYPTION_KEY', flowKey], ['PHOTO_ENCRYPTION_KEY', env.PHOTO_ENCRYPTION_KEY],
    ...Object.values(readKeys).map(value => ['PHOTO_READ_KEYS', value])
  ], bad);
  if (bad.length) throw new ProdSettingsError(bad);

  return Object.freeze({
    ...commonConfig(env, 'live'),
    google: Object.freeze({
      target: 'prod',
      profile: 'live',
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
    photo: Object.freeze({
      enabled: true,
      target: 'prod',
      keyId: env.PHOTO_KEY_ID,
      encryptionKey: env.PHOTO_ENCRYPTION_KEY,
      readKeys: Object.freeze(readKeys),
      s3: Object.freeze({
        endpoint: S3_ENDPOINT,
        region: S3_REGION,
        bucket: S3_BUCKET,
        writer: Object.freeze({ accessKeyId: env.S3_RW_ACCESS_KEY_ID, secretAccessKey: env.S3_RW_SECRET_ACCESS_KEY }),
        reader: Object.freeze({ accessKeyId: env.S3_RO_ACCESS_KEY_ID, secretAccessKey: env.S3_RO_SECRET_ACCESS_KEY })
      })
    })
  });
}
