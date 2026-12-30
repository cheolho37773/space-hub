// Browser leg of the B7 platform check: real Chrome (headless, 1440x900, light) over HTTPS to the NGINX stand-in.
// The host name is mapped by Chrome's host-resolver and the self-made certificate is pinned by SPKI hash; the product is untouched.
// Helpers are text/label based so a layout change does not break them; failures dump a short, secret-free page summary.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './cdp.mjs';
import { freshCode } from './b7-platform-infra.mjs';
// B8 copy of the B7 browser helper: adds a fake-Google port, viewport and colour scheme options.

export async function openBrowser({ port, fakePort, spki, artifacts, width = 1440, height = 900, scheme = 'light', mobile = false, host = 'space-hub.jsnspace.com' }) {
  mkdirSync(artifacts, { recursive: true });
  const diagnostics = [];
  const browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')), {
    timeoutMs: 20000,
    onDiagnostic: item => { if (item.kind === 'exit') diagnostics.push(item); },
    extraArgs: [`--host-resolver-rules=MAP ${host} 127.0.0.1:${port}${fakePort ? `, MAP accounts.google.com 127.0.0.1:${fakePort}` : ''}`, `--ignore-certificate-errors-spki-list=${spki}`, `--window-size=${width},${height}`]
  });
  await browser.attach();
  const problems = { csp: [], console: [], exceptions: [], network: [] };
  browser.listeners.set('Log.entryAdded', ({ entry }) => {
    const text = String(entry.text ?? '').slice(0, 200);
    if (/content security policy|refused to/i.test(text) || entry.source === 'security') problems.csp.push(text);
    else if (entry.level === 'error') problems.network.push(`${entry.source}: ${text} ${String(entry.url ?? '').replace(/\?.*/, '').slice(0, 100)}`);
  });
  browser.listeners.set('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') problems.console.push(args.map(arg => String(arg.value ?? arg.description ?? '')).join(' ').slice(0, 200));
  });
  browser.listeners.set('Runtime.exceptionThrown', ({ exceptionDetails }) => problems.exceptions.push(String(exceptionDetails.text ?? '') + ' ' + String(exceptionDetails.exception?.description ?? '').slice(0, 160)));
  browser.listeners.set('Network.responseReceived', ({ response }) => {
    if (response.status >= 400) problems.network.push(`HTTP ${response.status} ${new URL(response.url).pathname}`);
  });
  for (const method of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable', 'DOM.enable']) await browser.send(method);
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });

  const ev = async (fn, ...args) => {
    const response = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error('EVAL_FAILED ' + String(response.exceptionDetails.exception?.description ?? '').slice(0, 160));
    return response.result.value;
  };
  async function waitFor(fn, label, args = [], tries = 150) {
    for (let index = 0; index < tries; index++) {
      try { if (await ev(fn, ...args)) return; } catch (error) { if (!error.navigationInProgress && !/EVAL_FAILED/.test(error.message)) throw error; }
      await delay(100);
    }
    throw new Error(`UI_TIMEOUT ${label}`);
  }
  // Summary of what is on screen: headings, buttons, links, field labels. Never values.
  const summary = () => ev(() => {
    const text = node => (node.getAttribute('aria-label') || node.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const visible = node => node.getClientRects().length > 0;
    return {
      path: location.pathname,
      headings: [...document.querySelectorAll('h1,h2,h3')].filter(visible).map(text).slice(0, 12),
      buttons: [...document.querySelectorAll('button,a[role=button],a.button')].filter(visible).map(node => (node.disabled ? '[x]' : '') + text(node)).filter(item => !/ \d{2}:\d{2} 예약$/.test(item)).slice(0, 90),
      fields: [...document.querySelectorAll('input,select,textarea')].filter(visible).map(node => `${node.type || node.tagName}:${text(node.closest('label') || node.labels?.[0] || node)}${node.placeholder ? '|' + node.placeholder : ''}`).slice(0, 20),
      status: [...document.querySelectorAll('[role=status],[role=alert]')].filter(visible).map(text).slice(0, 4)
    };
  });
  const goUrl = async url => { await browser.send('Page.navigate', { url }); await delay(400); await waitFor(() => document.readyState === 'complete', `load ${url}`); };
  const go = async path => { await browser.send('Page.navigate', { url: `https://${host}${path}` }); await delay(400); await waitFor(() => document.readyState === 'complete' && !!document.querySelector('#root > *'), `load ${path}`); };
  const click = async (text, { scope = 'button,a,[role=button],summary', exact = true, nth = 0 } = {}) => {
    await waitFor((text, scope, exact, nth) => [...document.querySelectorAll(scope)].filter(node => node.getClientRects().length && !node.disabled
      && (exact ? (node.getAttribute('aria-label') || node.textContent).trim() === text : (node.getAttribute('aria-label') || node.textContent).includes(text))).length > nth, `button ${text}`, [text, scope, exact, nth]);
    const point = await ev((text, scope, exact, nth) => {
      const node = [...document.querySelectorAll(scope)].filter(item => item.getClientRects().length && !item.disabled
        && (exact ? (item.getAttribute('aria-label') || item.textContent).trim() === text : (item.getAttribute('aria-label') || item.textContent).includes(text)))[nth];
      node.scrollIntoView({ block: 'center' });
      const rect = node.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }, text, scope, exact, nth);
    for (const type of ['mousePressed', 'mouseReleased']) await browser.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    await delay(150);
  };
  const fill = async (label, value, { nth = 0 } = {}) => {
    const found = await ev((label, nth) => {
      const nodes = [...document.querySelectorAll('input,textarea,select')].filter(node => node.getClientRects().length && node.type !== 'hidden' && node.type !== 'checkbox' && node.type !== 'file');
      const names = node => [node.labels?.[0]?.textContent, node.closest('label')?.textContent, node.getAttribute('aria-label'), node.placeholder, node.name, node.id].filter(Boolean).map(item => item.replace(/\s+/g, ' ').trim());
      const exact = nodes.filter(node => names(node).some(item => item === label || item === `${label} (선택)`));
      const matches = exact.length > nth ? exact : nodes.filter(node => names(node).some(item => item.includes(label)));
      const node = matches[nth];
      if (!node) return false;
      node.focus(); node.select?.();
      return true;
    }, label, nth);
    if (!found) throw new Error(`UI_NO_FIELD ${label}`);
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4, commands: ['selectAll'] });
    await browser.send('Input.insertText', { text: value });
    await delay(60);
  };
  const check = async label => {
    await ev(label => { const node = [...document.querySelectorAll('input[type=checkbox]')].find(item => (item.labels?.[0]?.textContent ?? item.closest('label')?.textContent ?? '').includes(label)); if (!node) throw new Error('NO_CHECKBOX'); if (!node.checked) node.click(); }, label);
    await delay(100);
  };
  const select = async (label, value) => {
    await ev((label, value) => { const node = [...document.querySelectorAll('select')].find(item => (item.labels?.[0]?.textContent ?? item.closest('label')?.textContent ?? '').includes(label)); if (!node) throw new Error('NO_SELECT'); node.value = value; node.dispatchEvent(new Event('change', { bubbles: true })); }, label, value);
  };
  const choose = async (label, optionText) => {
    await ev((label, optionText) => {
      const node = [...document.querySelectorAll('select')].find(item => (item.labels?.[0]?.textContent ?? item.closest('label')?.textContent ?? '').includes(label));
      if (!node) throw new Error('NO_SELECT ' + label);
      const option = [...node.options].find(item => item.textContent.trim() === optionText);
      if (!option) throw new Error('NO_OPTION ' + optionText);
      node.value = option.value; node.dispatchEvent(new Event('change', { bubbles: true }));
    }, label, optionText);
    await delay(400);
  };
  const setDate = async (label, value) => {
    await ev((label, value) => {
      const node = [...document.querySelectorAll('input[type=date]')].find(item => (item.labels?.[0]?.textContent ?? item.closest('label')?.textContent ?? '').includes(label));
      if (!node) throw new Error('NO_DATE ' + label);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(node, value); node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true }));
    }, label, value);
    await delay(300);
  };
  const upload = async (path) => {
    const { root } = await browser.send('DOM.getDocument', { depth: 1 });
    const { nodeId } = await browser.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
    if (!nodeId) throw new Error('UI_NO_FILE_INPUT');
    await browser.send('DOM.setFileInputFiles', { nodeId, files: [path] });
    await delay(300);
  };
  const hasText = text => ev(text => document.body.innerText.includes(text), text);
  const waitText = (text, tries) => waitFor(text => document.body.innerText.includes(text), `text ${text}`, [text], tries);
  const shot = async name => {
    try { const { data } = await browser.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(data, 'base64')); } catch { /* ignore */ }
  };
  return { browser, goUrl, problems, ev, waitFor, summary, go, click, fill, check, select, choose, setDate, upload, hasText, waitText, shot, close: () => browser.close(), freshCode, diagnostics };
}
