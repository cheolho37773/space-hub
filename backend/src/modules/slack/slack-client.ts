import type { SlackConfig } from './slack-config.js';

export type SlackFailure = 'TOKEN_INVALID' | 'SCOPE_MISSING' | 'UNREACHABLE' | 'RATE_LIMITED' | 'CHANNEL_NOT_FOUND' | 'NOT_IN_CHANNEL'
  | 'ARCHIVED' | 'USER_NOT_FOUND' | 'OTHER';

// Carries only a fixed failure kind. Slack bodies, tokens and URLs never enter the message.
export class SlackApiError extends Error {
  constructor(readonly kind: SlackFailure, readonly retryAfter?: number) {
    super(kind);
  }
}
export type SlackAuthInfo = { teamId: string; teamName: string; botUserId: string; scopes: string[] };
export type SlackChannelInfo = { id: string; name: string; archived: boolean; isMember: boolean; extShared: boolean };
export type SlackUserInfo = { id: string; teamId: string; deleted: boolean; bot: boolean; guest: boolean };
export interface SlackClient {
  authTest(): Promise<SlackAuthInfo>;
  conversationInfo(channelId: string): Promise<SlackChannelInfo>;
  lookupByEmail(email: string): Promise<SlackUserInfo | null>;
  userInfo(userId: string): Promise<SlackUserInfo | null>;
  openDm(userId: string): Promise<string>;
  postMessage(channelId: string, text: string): Promise<void>;
}

const TOKEN_ERRORS = new Set(['invalid_auth', 'token_revoked', 'account_inactive', 'not_authed', 'token_expired']);
export function maskSlackSecrets(text: string): string {
  return text.replace(/xox[a-z]-[A-Za-z0-9-]+/g, 'xox*-***');
}
export function slackFailure(code: unknown): SlackFailure {
  if (typeof code !== 'string') return 'OTHER';
  if (TOKEN_ERRORS.has(code)) return 'TOKEN_INVALID';
  if (code === 'missing_scope') return 'SCOPE_MISSING';
  if (code === 'channel_not_found') return 'CHANNEL_NOT_FOUND';
  if (code === 'not_in_channel') return 'NOT_IN_CHANNEL';
  if (code === 'is_archived') return 'ARCHIVED';
  if (code === 'users_not_found' || code === 'user_not_found') return 'USER_NOT_FOUND';
  if (code === 'ratelimited' || code === 'rate_limited') return 'RATE_LIMITED';
  if (code === 'service_unavailable' || code === 'fatal_error' || code === 'internal_error' || code === 'request_timeout') return 'UNREACHABLE';
  return 'OTHER';
}
const bool = (value: unknown) => value === true;
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
function userOf(value: unknown): SlackUserInfo | null {
  const user = value as Record<string, unknown> | undefined;
  if (!user || typeof user !== 'object' || typeof user.id !== 'string') return null;
  return {
    id: user.id,
    teamId: text(user.team_id, 32),
    deleted: bool(user.deleted),
    bot: bool(user.is_bot) || user.id === 'USLACKBOT',
    guest: bool(user.is_restricted) || bool(user.is_ultra_restricted)
  };
}

export class HttpSlackClient implements SlackClient {
  constructor(private readonly config: SlackConfig, private readonly fetcher: typeof fetch = fetch) { }

  private async call(method: string, params: Record<string, string> = {}): Promise<{ body: Record<string, unknown>; headers: Headers }> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.config.apiBase}/${method}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.config.botToken}`, 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
        body: new URLSearchParams(params).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(5000)
      });
    } catch {
      throw new SlackApiError('UNREACHABLE');
    }
    if (response.status === 429) {
      const retry = Number(response.headers.get('retry-after'));
      throw new SlackApiError('RATE_LIMITED', Number.isSafeInteger(retry) && retry > 0 && retry <= 900 ? retry : 30);
    }
    if (response.status >= 500) throw new SlackApiError('UNREACHABLE');
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new SlackApiError('UNREACHABLE');
    }
    if (!body || typeof body !== 'object') throw new SlackApiError('UNREACHABLE');
    const result = body as Record<string, unknown>;
    if (result.ok !== true) {
      const kind = slackFailure(result.error);
      throw new SlackApiError(kind, kind === 'RATE_LIMITED' ? 30 : undefined);
    }
    return { body: result, headers: response.headers };
  }

  async authTest(): Promise<SlackAuthInfo> {
    const { body, headers } = await this.call('auth.test');
    return {
      teamId: text(body.team_id, 32),
      teamName: text(body.team, 100),
      botUserId: text(body.user_id, 32),
      scopes: (headers.get('x-oauth-scopes') ?? '').split(',').map(scope => scope.trim()).filter(Boolean)
    };
  }

  async conversationInfo(channelId: string): Promise<SlackChannelInfo> {
    const { body } = await this.call('conversations.info', { channel: channelId });
    const channel = body.channel as Record<string, unknown> | undefined;
    if (!channel || typeof channel.id !== 'string') throw new SlackApiError('CHANNEL_NOT_FOUND');
    return {
      id: channel.id,
      name: text(channel.name, 100),
      archived: bool(channel.is_archived),
      isMember: bool(channel.is_member),
      extShared: bool(channel.is_ext_shared) || bool(channel.is_shared)
    };
  }

  async lookupByEmail(email: string): Promise<SlackUserInfo | null> {
    try {
      return userOf((await this.call('users.lookupByEmail', { email })).body.user);
    } catch (error) {
      if (error instanceof SlackApiError && error.kind === 'USER_NOT_FOUND') return null;
      throw error;
    }
  }

  async userInfo(userId: string): Promise<SlackUserInfo | null> {
    try {
      return userOf((await this.call('users.info', { user: userId })).body.user);
    } catch (error) {
      if (error instanceof SlackApiError && error.kind === 'USER_NOT_FOUND') return null;
      throw error;
    }
  }

  async openDm(userId: string): Promise<string> {
    const { body } = await this.call('conversations.open', { users: userId });
    const channel = body.channel as { id?: unknown } | undefined;
    if (!channel || typeof channel.id !== 'string') throw new SlackApiError('OTHER');
    return channel.id;
  }

  async postMessage(channelId: string, message: string): Promise<void> {
    await this.call('chat.postMessage', { channel: channelId, text: message, unfurl_links: 'false', unfurl_media: 'false' });
  }
}
