import { prepareSlackSettings } from './slack-settings.mjs';
try {
  const args = process.argv.slice(2).filter(arg => arg !== '--');
  if (args.length !== 1 || !['dev', 'test'].includes(args[0])) throw new Error();
  const created = prepareSlackSettings(args[0]);
  console.log(JSON.stringify({ event: 'SLACK_SETTINGS_PREPARED', target: args[0], created, enabled: false, values: 'hidden' }));
} catch {
  console.error('Slack settings preparation failed; existing settings preserved; values hidden');
  process.exitCode = 1;
}
