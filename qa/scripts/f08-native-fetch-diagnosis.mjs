import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createBrowser } from './lib/cdp.mjs';

// Engine-only cause analysis: no app origin, cookies, signup, session, or API request.
const dir = new URL('../artifacts/F08/', import.meta.url);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const browser = await createBrowser(mkdtempSync(join(dir.pathname, 'chrome-diagnosis-')));
try {
  await browser.attach();
  const result = await browser.send('Runtime.evaluate', {
    expression: `(async () => {
      const owner = { transport: window.fetch };
      let member;
      try {
        await owner.transport('data:text/plain,synthetic');
        member = 'SUCCESS';
      } catch (error) {
        member = error.name === 'TypeError' && error.message.includes('Illegal invocation')
          ? 'TypeError: Illegal invocation' : 'OTHER_ERROR';
      }
      const transport = owner.transport;
      let plain;
      try { plain = (await transport('data:text/plain,synthetic')).status; }
      catch { plain = 'ERROR'; }
      return { memberReceiver: member, plainFunctionStatus: plain };
    })()`, returnByValue: true, awaitPromise: true
  });
  const report = { scope: 'engine-only-cause-analysis', timestamp: new Date().toISOString(),
    productFlowExecutions: 0, apiRequests: 0, postRequests: 0, result: result.result.value };
  writeFileSync(new URL('../reports/F08/native-fetch-diagnosis.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally { await browser.close(); }
