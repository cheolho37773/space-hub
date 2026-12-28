// Shared transport/lifecycle extracted from the F03 browser tool. Scenario logic stays with callers.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export async function createBrowser(profile, { timeoutMs = 7000, onDiagnostic = () => {}, extraArgs = [] } = {}) {
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--remote-debugging-pipe',
      `--user-data-dir=${profile}`,
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--no-first-run',
      '--no-default-browser-check',
      ...extraArgs,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  chrome.stderr.setEncoding('utf8');
  chrome.stderr.on('data', chunk => onDiagnostic({ kind: 'stderr', text: chunk.slice(0, 2000) }));
  chrome.on('exit', (code, signal) => onDiagnostic({ kind: 'exit', code, signal }));
  const exited = once(chrome, 'exit');
  exited.catch(() => {});
  const pending = new Map();
  const listeners = new Map();
  let messageId = 0;
  let sessionId;
  let chunked = '';
  let interceptionError = false;
  chrome.stdio[3].on('error', () => {});
  chrome.stdio[4].setEncoding('utf8');
  chrome.stdio[4].on('data',
    chunk => {
      chunked += chunk;
      let end;
      while ((end = chunked.indexOf('\0')) >= 0) {
        const message = JSON.parse(chunked.slice(0, end));
        chunked = chunked.slice(end + 1);
        if (message.id) pending.get(message.id)?.(message);
        else if (message.sessionId === sessionId) {
          const event = listeners.get(message.method);
          if (event) Promise.resolve(event(message.params)).catch(() => { interceptionError = true; });
        }
      }
    });
  await once(chrome, 'spawn');
  function send(method,
    params = {},
    session = sessionId) {
    const id = ++messageId;
    return new Promise((resolve,
      reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      pending.set(id,
        message => {
          clearTimeout(timer);
          pending.delete(id);
          if (message.error) {
            const error = new Error(`CDP command failed: ${method}`);
            error.protocolMessage = String(message.error.message).slice(0, 300);
            error.navigationInProgress = method === 'Runtime.evaluate' && /execution context|navigat/i.test(message.error.message);
            reject(error);
          } else resolve(message.result);
        });
      chrome.stdio[3].write(`${JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) })}\0`);
    });
  }
  async function attach() {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  }
  async function close() {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      try { await send('Browser.close', {}, null); } catch { chrome.kill('SIGTERM'); }
    }
    await Promise.race([exited.catch(() => {}), delay(5000, undefined, { ref: false })]);
    if (chrome.exitCode !== null || chrome.signalCode !== null) rmSync(profile, { recursive: true, force: true });
  }
  return { send, attach, close, listeners, get interceptionError() { return interceptionError; } };
}
