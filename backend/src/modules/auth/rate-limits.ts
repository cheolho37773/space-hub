// Single source for per-window (15 min) request limits that depend on the shared office IP (B7 design 2-1).
// Member/account limits are the primary guard; IP limits are generous ceilings against bulk abuse.
export const RATE_LIMITS = Object.freeze({
  resourceRead: { user: 600, ip: 6000 },
  resourceWrite: { user: 60, ip: 600 },
  participantSearch: { user: 120, ip: 1200 },
  accountRead: { user: 100, ip: 1000 },
  accountWrite: { user: 20, ip: 200 },
  methodStart: { user: 10, ip: 100 },
  methodApply: { user: 10 },
  methodRead: { user: 100, ip: 1000 },
  methodCallback: { ip: 300 },
  login: { account: 5, ip: 300 },
  mfa: { account: 5, ip: 300 },
  signup: { email: 3, ip: 30 },
  googleStart: { binding: 10, ip: 200 },
  googleCallback: { ip: 300 },
  googleFinish: { ip: 300, binding: 10 },
  browserBootstrap: { ip: 1000 },
  passwordReset: { requestIdentity: 3, actionIdentity: 10, ip: 100 },
  membershipResubmit: { member: 3, ip: 100 }
});
