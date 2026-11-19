import { prepareMfaSettings } from './mfa-settings.mjs';
try {
  const args = process.argv.slice(2).filter(arg => arg !== '--');
  if (args.length !== 1) throw new Error();
  console.log(JSON.stringify({
    event: 'MFA_SETTINGS_READY',
    target: args[0],
    created: prepareMfaSettings(args[0]),
    values: 'hidden'
  }));
} catch {
  console.error('MFA preparation failed; existing settings preserved; values hidden');
  process.exitCode = 1;
}
