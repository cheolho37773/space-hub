import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveLocalServer } from '../config/proxy.ts';

test('uses separate strict loopback ports and an unchanged API prefix', () => {
  assert.deepEqual(resolveLocalServer('development'), {
    host: '127.0.0.1', port: 43122, strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:43121' } },
  });
  assert.deepEqual(resolveLocalServer('qa'), {
    host: '127.0.0.1', port: 5174, strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3001' } },
  });
  assert.deepEqual(resolveLocalServer('development', 'http://127.0.0.1:43121'), resolveLocalServer('development'));
  assert.deepEqual(resolveLocalServer('production'), resolveLocalServer('development'));
  assert.deepEqual(resolveLocalServer('production', 'http://127.0.0.1:43121'), resolveLocalServer('production'));
  assert.deepEqual(
    resolveLocalServer('qa', 'http://127.0.0.1:3001'),
    resolveLocalServer('qa'),
  );
});

test('rejects a configured proxy outside the address allowlist for its mode', () => {
  const invalid = [
    'https://example.com',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'http://127.0.0.1:3100',
    'http://127.0.0.1:9999',
    'http://user:credential@127.0.0.1:3000',
    'http://127.0.0.1:3000/api',
    '',
  ];
  for (const target of invalid) {
    assert.throws(() => resolveLocalServer('development', target), /API_PROXY_TARGET/);
    assert.throws(() => resolveLocalServer('production', target), /API_PROXY_TARGET/);
  }
  assert.throws(() => resolveLocalServer('qa', 'http://127.0.0.1:3000'), /API_PROXY_TARGET/);
  assert.throws(() => resolveLocalServer('qa', 'http://127.0.0.1:3100'), /API_PROXY_TARGET/);
  assert.throws(() => resolveLocalServer('qa', 'http://127.0.0.1:43121'), /API_PROXY_TARGET/);
  assert.throws(() => resolveLocalServer('unexpected'), /실행 모드/);
});
