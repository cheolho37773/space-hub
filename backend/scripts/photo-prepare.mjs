import { preparePhotoSettings } from './photo-settings.mjs';
try {
  if (process.argv.length !== 3) throw new Error();
  const created = preparePhotoSettings(process.argv[2]);
  console.log(JSON.stringify({ event: 'PHOTO_SETTINGS_READY', created, values: 'hidden' }));
} catch {
  console.error('Photo preparation failed; existing files preserved; values hidden');
  process.exitCode = 1;
}
