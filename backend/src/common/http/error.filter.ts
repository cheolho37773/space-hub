import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';

const AUTH_ERRORS: Record<string, [number, string]> = {
  PARTICIPANT_SEARCH_INPUT_INVALID: [400, 'Participant search input invalid'],
  RESERVATION_PARTICIPANTS_INVALID: [400, 'Reservation participants invalid'],
  RESERVATION_PARTICIPANTS_UNAVAILABLE: [409, 'Reservation participants unavailable'],
  RESERVATION_NOT_FOUND: [404, 'Reservation not found'],
  RESERVATION_VERSION_CONFLICT: [409, 'Reservation version conflict'],
  RESERVATION_NOT_EDITABLE: [409, 'Reservation not editable'],
  RESERVATION_CANCEL_REASON_INVALID: [400, 'Reservation cancel reason invalid'],
  ADMIN_RESERVATIONS_INPUT_INVALID: [400, 'Admin reservations input invalid'],
  BLOCK_INPUT_INVALID: [400, 'Block input invalid'],
  BLOCK_TIME_INVALID: [400, 'Block time invalid'],
  BLOCK_REASON_INVALID: [400, 'Block reason invalid'],
  BLOCK_SPACES_INVALID: [400, 'Block spaces invalid'],
  BLOCK_TOO_MANY_CONFLICTS: [400, 'Too many conflicting reservations'],
  BLOCK_CONFLICTS_CHANGED: [409, 'Conflicting reservations changed'],
  BLOCK_OVERLAP: [409, 'Block overlaps an active block'],
  BLOCK_NOT_FOUND: [404, 'Block not found'],
  BLOCK_VERSION_CONFLICT: [409, 'Block version conflict'],
  BLOCK_NOT_RELEASABLE: [409, 'Block not releasable'],
  MY_RESERVATIONS_INPUT_INVALID: [400, 'My reservations input invalid'],
  RESERVATION_INPUT_INVALID: [400, 'Reservation input invalid'],
  RESERVATION_TITLE_INVALID: [400, 'Reservation input invalid'],
  RESERVATION_DESCRIPTION_INVALID: [400, 'Reservation input invalid'],
  RESERVATION_TIME_INVALID: [400, 'Reservation input invalid'],
  RESERVATION_TIME_ALIGNMENT: [400, 'Reservation input invalid'],
  RESERVATION_DURATION_INVALID: [400, 'Reservation input invalid'],
  RESERVATION_START_PAST: [400, 'Reservation input invalid'],
  RESERVATION_DATE_OUT_OF_RANGE: [400, 'Reservation input invalid'],
  RESERVATION_OUTSIDE_OPERATING_HOURS: [400, 'Reservation input invalid'],
  RESERVATION_CAPACITY_EXCEEDED: [400, 'Reservation input invalid'],
  IDEMPOTENCY_KEY_INVALID: [400, 'Reservation input invalid'],
  SPACE_TIME_CONFLICT: [409, 'Space is occupied'],
  IDEMPOTENCY_MISMATCH: [409, 'Request key already used for different input'],
  IDEMPOTENCY_RESULT_REMOVED: [410, 'Previous reservation removed'],
  RESERVATION_TEMPORARILY_UNAVAILABLE: [503, 'Reservation temporarily unavailable'],
  TIMETABLE_LIMIT_EXCEEDED: [503, 'Timetable is too large to display completely'],
  OPERATING_POLICY_CONFLICT: [409, 'Operating policy changed'],
  PHOTO_NOT_FOUND: [404, 'Photo not found'],
  PHOTO_LIMIT_REACHED: [409, 'Photo limit reached'],
  PHOTO_INPUT_INVALID: [400, 'Photo input invalid'],
  PHOTO_TYPE_UNSUPPORTED: [415, 'Photo type unsupported'],
  PHOTO_TOO_LARGE: [413, 'Photo exceeds the allowed size'],
  PHOTO_PROCESSING_BUSY: [503, 'Photo processing busy'],
  PHOTO_STORAGE_UNAVAILABLE: [503, 'Photo storage unavailable'],
  SPACE_NOT_FOUND: [404, 'Space not found'],
  SPACE_NAME_CONFLICT: [409, 'Space name unavailable'],
  SPACE_VERSION_CONFLICT: [409, 'Space changed'],
  SPACE_STATE_CONFLICT: [409, 'Space state unavailable'],
  DELETE_PREVIEW_STALE: [409, 'Deletion preview changed or expired'],
  ACTIVATION_PREVIEW_STALE: [409, 'Activation preview changed or expired'],
  FLOOR_NOT_FOUND: [404, 'Floor not found'],
  FLOOR_NAME_CONFLICT: [409, 'Floor name unavailable'],
  FLOOR_VERSION_CONFLICT: [409, 'Floor changed'],
  FLOOR_STATE_CONFLICT: [409, 'Floor state unavailable'],
  BUILDING_NOT_FOUND: [404, 'Building not found'],
  BUILDING_NAME_CONFLICT: [409, 'Building name unavailable'],
  BUILDING_VERSION_CONFLICT: [409, 'Building changed'],
  BUILDING_STATE_CONFLICT: [409, 'Building state unavailable'],
  ACCOUNT_PROFILE_CONFLICT: [409, 'Account profile changed'],
  METHOD_ALREADY_LINKED: [409, 'Login method already linked'],
  IDENTITY_UNAVAILABLE: [409, 'Identity unavailable'],
  LAST_LOGIN_METHOD: [409, 'Last login method protected'],
  ADMIN_PASSWORD_REQUIRED: [409, 'Administrator password required'],
  METHOD_STATE_CHANGED: [409, 'Login method state changed'],
  METHOD_PROOF_EXPIRED: [410, 'Login method proof expired'],
  OAUTH_FLOW_INVALID: [400, 'Google flow invalid'],
  OAUTH_EXPIRED: [400, 'Google flow expired'],
  OAUTH_LOGIN_METHOD_UNSUPPORTED: [403, 'Google login method unsupported'],
  SIGNIN_NOT_ALLOWED: [409, 'Sign in not allowed'],
  OAUTH_RESTART_REQUIRED: [409, 'Google flow restart required'],
  OAUTH_NOT_CONFIGURED: [503, 'Google login not configured'],
  OAUTH_PROVIDER_UNAVAILABLE: [503, 'Google provider unavailable'],
  INVALID_CREDENTIALS: [401, 'Invalid credentials'],
  SESSION_REQUIRED: [401, 'Session required'],
  SESSION_EXPIRED: [401, 'Session expired'],
  SESSION_INVALID: [401, 'Session invalid'],
  MEMBER_UNAVAILABLE: [403, 'Member unavailable'],
  CSRF_INVALID: [403, 'CSRF validation failed'],
  ORIGIN_FORBIDDEN: [403, 'Origin forbidden'],
  FORBIDDEN: [403, 'Access forbidden'],
  DEMO_DISABLED: [403, 'Not available in the demo'],
  MFA_REQUIRED: [403, 'MFA required'],
  AUTH_RATE_LIMITED: [429, 'Authentication rate limited'],
  PASSWORD_POLICY_FAILED: [400, 'Password policy requirements not met'],
  NOTICE_VERSION_MISMATCH: [400, 'Signup notice version mismatch'],
  SIGNUP_UNAVAILABLE: [409, 'Signup unavailable'],
  SIGNUP_NOT_ALLOWED: [409, 'Signup not allowed while authenticated'],
  MFA_INVALID: [401, 'MFA authentication failed'],
  MFA_FRESH_REQUIRED: [403, 'Recent MFA authentication required'],
  MFA_RECOVERY_RESTRICTED: [403, 'Recovery session restricted'],
  MFA_STATE_CONFLICT: [409, 'MFA state conflict'],
  MFA_ENROLLMENT_EXPIRED: [409, 'MFA enrollment expired or unavailable'],
  APPLICATION_NOT_FOUND: [404, 'Membership application not found'],
  APPLICATION_CONFLICT: [409, 'Membership application changed'],
  APPLICATION_STATE_INVALID: [409, 'Membership application state unavailable'],
  MEMBER_NOT_FOUND: [404, 'Member not found'],
  MEMBER_STATUS_CONFLICT: [409, 'Member status changed'],
  MEMBER_STATE_INVALID: [409, 'Member state unavailable'],
  SELF_SUSPENSION_FORBIDDEN: [409, 'Self suspension forbidden'],
  LAST_ADMIN_PROTECTED: [409, 'Last active administrator protected'],
  STATUS_ORIGIN_UNKNOWN: [409, 'Suspension origin unknown'],
  MEMBER_ROLE_CONFLICT: [409, 'Member role changed'],
  SELF_ROLE_CHANGE_FORBIDDEN: [409, 'Self role change forbidden'],
  ADMIN_LOGIN_METHOD_UNSUPPORTED: [409, 'Administrator login method unsupported'],
  PASSWORD_CHANGE_REQUIRED: [403, 'Password change required'],
  PASSWORD_CONFIRMATION_MISMATCH: [400, 'New password confirmation does not match'],
  RESET_REQUEST_NOT_FOUND: [404, 'Password reset request not found'],
  RESET_REQUEST_CONFLICT: [409, 'Password reset request changed'],
  RESET_ALREADY_PROCESSED: [409, 'Password reset operation already processed'],
  SELF_RESET_FORBIDDEN: [409, 'Self password reset processing forbidden'],
  RESET_TARGET_UNAVAILABLE: [409, 'Password reset target unavailable'],
  SLACK_DISCONNECTED: [409, 'Slack disconnected'],
  SLACK_NOT_READY: [409, 'Slack not ready'],
  SLACK_CHANNEL_ID_INVALID: [400, 'Slack channel id invalid'],
  SLACK_CHANNEL_NOT_FOUND: [404, 'Slack channel not found'],
  SLACK_RATE_LIMITED: [429, 'Slack rate limited'],
  NOTIFICATION_SETTINGS_INVALID: [400, 'Notification settings invalid'],
  NOTIFICATION_RULE_LOCKED: [400, 'Notification rule locked'],
  SLACK_CHANNEL_INVALID: [400, 'Slack channel invalid'],
  SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED: [400, 'External channel confirmation required'],
  NOTIFICATION_SETTINGS_VERSION_CONFLICT: [409, 'Notification settings changed'],
  SLACK_CHANNEL_NOT_SET: [409, 'Slack channel not set'],
  SLACK_TEST_RATE_LIMITED: [429, 'Slack test message rate limited'],
  SLACK_SEND_FAILED: [502, 'Slack send failed'],
  MEMBER_NOT_APPROVED: [403, 'Member not approved'],
  SLACK_ALREADY_LINKED: [409, 'Slack already linked'],
  SLACK_USER_NOT_FOUND: [404, 'Slack user not found'],
  SLACK_USER_NOT_ELIGIBLE: [400, 'Slack user not eligible'],
  SLACK_USER_TAKEN: [409, 'Slack user already linked to another member'],
  SLACK_LINK_RATE_LIMITED: [429, 'Slack link rate limited'],
  SLACK_LINK_NOT_PENDING: [409, 'No pending Slack link'],
  SLACK_LINK_CODE_EXPIRED: [410, 'Slack link code expired'],
  SLACK_LINK_CODE_INVALID: [400, 'Slack link code invalid'],
};
const SLACK_DETAIL_KEYS = ['retryAfter', 'channelId', 'problem', 'reason', 'remainingAttempts'];
const SLACK_DETAIL_CODES = new Set(['SLACK_RATE_LIMITED', 'SLACK_TEST_RATE_LIMITED', 'SLACK_LINK_RATE_LIMITED', 'SLACK_CHANNEL_INVALID',
  'SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED', 'SLACK_SEND_FAILED', 'SLACK_LINK_CODE_INVALID']);
const ERRORS: Record<number, [string, string]> = {
  400: ['VALIDATION_FAILED', 'Request validation failed'],
  404: ['NOT_FOUND', 'Resource not found'],
  413: ['PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size'],
  500: ['INTERNAL_ERROR', 'Request could not be completed'],
  503: ['SERVICE_NOT_READY', 'Service is not ready'],
};
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    // Nest 12 wraps Express parser errors in HttpException while keeping the
    // original error as cause. Read only its fixed type, never its message/body.
    const external = exception as { type?: string; cause?: { type?: string } };
    const parserType = external?.type ?? external?.cause?.type;
    const status = parserType === 'entity.too.large'
      ? 413
      : parserType === 'entity.parse.failed' ? 400 : exception instanceof HttpException ? exception.getStatus() : 500;
    let [code, message] = ERRORS[status] ?? ['HTTP_ERROR', 'Request could not be completed'];
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const candidate = typeof body === 'object' && body !== null && 'code' in body ? body.code : undefined;
      if (typeof candidate === 'string' && AUTH_ERRORS[candidate]?.[0] === status) {
        code = candidate;
        message = AUTH_ERRORS[candidate]![1];
      }
      if (code === 'AUTH_RATE_LIMITED' || code === 'PHOTO_PROCESSING_BUSY' || SLACK_DETAIL_CODES.has(code)) {
        const retry = (exception as { retryAfter?: number }).retryAfter;
        if (Number.isSafeInteger(retry) && retry! > 0 && retry! <= 900) response.setHeader('Retry-After', retry!);
      }
    }
    let details: unknown;
    if (SLACK_DETAIL_CODES.has(code)) {
      const source = (exception as { details?: Record<string, unknown> }).details;
      const picked: Record<string, string | number> = {};
      for (const key of SLACK_DETAIL_KEYS) {
        const value = source?.[key];
        if (typeof value === 'number' && Number.isSafeInteger(value) || typeof value === 'string' && /^[A-Z0-9_]{1,40}$/.test(value)) picked[key] = value;
      }
      if (Object.keys(picked).length) details = picked;
    }
    if (code === 'RESET_ALREADY_PROCESSED' && status === 409) {
      const outcome = (exception as { resetOutcome?: { status?: unknown; version?: unknown } }).resetOutcome;
      if (outcome && typeof outcome.status === 'string'
        && ['PENDING', 'ISSUED', 'EXPIRED', 'REJECTED', 'COMPLETED', 'CANCELLED'].includes(outcome.status)
        && typeof outcome.version === 'number' && Number.isSafeInteger(outcome.version) && outcome.version >= 1) {
        details = { status: outcome.status, version: outcome.version };
      }
    }
    if (parserType === 'entity.parse.failed') {
      code = 'INVALID_JSON';
      message = 'Request body must be valid JSON';
    }
    if (status === 400 && exception instanceof HttpException) {
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null && 'code' in body && body.code === 'VALIDATION_FAILED'
        && 'details' in body) details = body.details;
    }
    response.locals.errorCode = code;
    response.status(status).json({
      error: {
        code,
        message,
        ...(details ? { details } : {})
      }, requestId: response.locals.requestId
    });
  }
}
