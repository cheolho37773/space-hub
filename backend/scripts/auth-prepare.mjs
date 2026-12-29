import { prepareAuthSettings, loadAuthSettings } from './auth-settings.mjs';
try {
  const target = process.argv.slice(2).filter(a => a !== '--');
  if (target.length !== 1) throw new Error();
  const created = prepareAuthSettings(target[0]);
  loadAuthSettings(target[0]);
  console.log(JSON.stringify({
    event: 'AUTH_SETTINGS_READY',
    target: target[0],
    created,
    values: 'hidden'
  }));
} catch {
  console.error('Authentication settings preparation failed; existing files preserved; values hidden');
  process.exitCode = 1;

}
