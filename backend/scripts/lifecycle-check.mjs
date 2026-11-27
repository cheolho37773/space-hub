import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { BACKEND, TARGETS, toolEnvironment } from './settings.mjs';

const API_PORT = Number(TARGETS.dev.apiPort);

async function available(port) {
  await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', () => reject(new Error(`Owned lifecycle port ${port} is unavailable`)));
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}
async function exercise(mode) {
  await available(API_PORT);
  if (mode === 'debug') await available(9229);
  const child = spawn(
    process.execPath,
    [join(BACKEND, 'scripts/backend.mjs'), mode, 'dev'],
    {
      cwd: BACKEND,
      env: toolEnvironment(),
      stdio: ['ignore', 'pipe', 'pipe']
    }
  );
  let started = false;
  const exited = once(child, 'exit');
  let exitResult;
  try {
    await new Promise((resolve, reject) => {
      let text = '';
      const timer = setTimeout(() => reject(new Error(`Owned ${mode} startup timed out`)), 30000);
      child.stdout.on('data', data => {
        text = (text + data).slice(-10000);
        if (!started && text.includes('"event":"API_STARTED"')) {
          started = true;
          clearTimeout(timer);
          resolve();
        }
      });
      child.stderr.resume();
      child.once('error', () => {
        clearTimeout(timer);
        reject(new Error(`Owned ${mode} could not start`));
      });
      child.once('exit', () => {
        if (!started) {
          clearTimeout(timer);
          reject(new Error(`Owned ${mode} exited before readiness`));
        }
      });
    });
    for (const path of ['live', 'ready']) {
      const response = await fetch(`http://127.0.0.1:${API_PORT}/api/health/${path}`, { headers: { Connection: 'close' }, signal: AbortSignal.timeout(6000) });
      assert.equal(response.status, 200);
      await response.text();
    }
    if (mode === 'debug') {
      const response = await fetch('http://127.0.0.1:9229/json/list', { headers: { Connection: 'close' }, signal: AbortSignal.timeout(3000) });
      const sessions = await response.json();
      assert.equal(response.status, 200);
      assert.equal(sessions.length, 1);
      assert.equal(sessions[0].webSocketDebuggerUrl.startsWith('ws://127.0.0.1:9229/'), true);
    }
  } finally {
    child.kill('SIGTERM');
    let timer;
    try {
      exitResult = await Promise.race([exited, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Owned ${mode} shutdown timed out`)), 10000);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }
  assert.equal(exitResult[0], 0, `Owned ${mode} wrapper must exit cleanly`);
  await available(API_PORT);
  if (mode === 'debug') await available(9229);
  console.log(`${mode}: owned wrapper/child startup, live/ready, graceful SIGTERM and released loopback ports passed`);
}
try {
  await exercise('watch');
  await exercise('debug');
}
catch (error) {
  console.error(error instanceof assert.AssertionError ? 'Owned lifecycle assertion failed; server output hidden' : error.message);
  process.exitCode = 1;
}
