import { prepareGoogleSettings } from './google-settings.mjs';
try {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['dev', 'test'].includes(args[0])) throw new Error();
  const created = prepareGoogleSettings(args[0]);
  console.log(JSON.stringify({ event: 'GOOGLE_SETTINGS_PREPARED', target: args[0], created, enabled: false, values: 'hidden' }));
} catch {
  console.error('Google settings preparation failed; values hidden');
  process.exitCode = 1;
}
