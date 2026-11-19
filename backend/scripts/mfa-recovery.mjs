import { prepareOffline, approveOffline, cleanupOffline } from './offline-mfa.mjs';
try {
  const args = process.argv.slice(2).filter(arg => arg !== '--'), [action, target, ...rest] = args;
  let result;
  if (action === 'prepare' && rest.length === 2) result = await prepareOffline(target, ...rest); else if (action === 'approve' && rest.length === 2 && rest[1] === '--owner-confirmed') result = await approveOffline(target, rest[0], true); else if (action === 'cleanup' && rest.length === 1) result = await cleanupOffline(target, rest[0]); else throw new Error();
  console.log(JSON.stringify({
    event: 'OFFLINE_MFA_RESULT',
    action,
    target,
    result,
    values: 'hidden'
  }));
} catch {
  console.error('Offline MFA operation failed; owner approval/target/request must be checked; values hidden');
  process.exitCode = 1;
}
