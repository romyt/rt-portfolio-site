import { test, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { verifyTurnstile } from './server.js';

// The verifier reads the sitekey-derived config from env; tests pass it directly.
const SECRET = 'test-secret';
const HOSTS = new Set(['tohouri.com', 'www.tohouri.com']);
const base = { secret: SECRET, remoteip: '203.0.113.9', hostnames: HOSTS };

function stubFetch(handler) {
  globalThis.fetch = mock.fn(async () => handler());
}

afterEach(() => {
  delete globalThis.fetch;
});

test('rejects empty or non-string token without calling siteverify', async () => {
  let called = false;
  globalThis.fetch = mock.fn(async () => { called = true; return { ok: true, json: async () => ({ success: true }) }; });
  assert.equal(await verifyTurnstile({ ...base, token: '' }), false);
  assert.equal(await verifyTurnstile({ ...base, token: undefined }), false);
  assert.equal(await verifyTurnstile({ ...base, token: 123 }), false);
  assert.equal(called, false, 'must not hit the network for an invalid token');
});

test('rejects oversized token (>2048 chars)', async () => {
  let called = false;
  globalThis.fetch = mock.fn(async () => { called = true; return { ok: true, json: async () => ({}) }; });
  assert.equal(await verifyTurnstile({ ...base, token: 'x'.repeat(2049) }), false);
  assert.equal(called, false);
});

test('fails closed when hostname allowlist is empty', async () => {
  let called = false;
  globalThis.fetch = mock.fn(async () => { called = true; return { ok: true, json: async () => ({ success: true, action: 'contact', hostname: 'tohouri.com' }) }; });
  assert.equal(await verifyTurnstile({ ...base, token: 'good.token.value', hostnames: new Set() }), false);
  assert.equal(called, false, 'misconfiguration must reject before network');
});

test('returns true on success + matching action + approved hostname', async () => {
  stubFetch(() => ({ ok: true, json: async () => ({ success: true, action: 'contact', hostname: 'tohouri.com' }) }));
  assert.equal(await verifyTurnstile({ ...base, token: 'good.token.value' }), true);
});

test('rejects when action does not match the contact surface', async () => {
  stubFetch(() => ({ ok: true, json: async () => ({ success: true, action: 'login', hostname: 'tohouri.com' }) }));
  assert.equal(await verifyTurnstile({ ...base, token: 'good.token.value' }), false);
});

test('rejects when hostname is not in the allowlist', async () => {
  stubFetch(() => ({ ok: true, json: async () => ({ success: true, action: 'contact', hostname: 'evil.example' }) }));
  assert.equal(await verifyTurnstile({ ...base, token: 'good.token.value' }), false);
});

test('rejects when siteverify reports success=false', async () => {
  stubFetch(() => ({ ok: true, json: async () => ({ success: false, 'error-codes': ['bad-response'] }) }));
  assert.equal(await verifyTurnstile({ ...base, token: 'good.token.value' }), false);
});

test('fails closed on a non-2xx siteverify response', async () => {
  stubFetch(() => ({ ok: false, status: 503, json: async () => ({}) }));
  assert.equal(await verifyTurnstile({ ...base, token: 'good.token.value' }), false);
});

test('fails closed when the siteverify request throws', async () => {
  globalThis.fetch = mock.fn(async () => { throw new Error('network down'); });
  assert.equal(await verifyTurnstile({ ...base, token: 'good.token.value' }), false);
});
