import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
const root = fileURLToPath(new URL('..', import.meta.url));
const directory = mkdtempSync(resolve(tmpdir(), 'smarttravel-b2-client-'));
after(() => rmSync(directory, { recursive: true, force: true }));
writeFileSync(resolve(directory, 'package.json'), '{"type":"module"}');
for (const name of ['auth', 'client', 'types']) {
  const output = ts.transpileModule(readFileSync(resolve(root, `src/api/${name}.ts`), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  writeFileSync(resolve(directory, `${name}.js`), output.replace(/from '(.\/\w+)'/g, "from '$1.js'"));
}
const { ApiClient } = await import(pathToFileURL(resolve(directory, 'client.js')));
const flush = () => new Promise(resolve => setImmediate(resolve));
const ok = () => new Response('{"items":[]}');
test('public GET retries HTML gateway failure after Retry-After', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let calls = 0;
  const api = new ApiClient({ fetchImpl: async () => ++calls === 1 ? new Response('busy', { status: 503, headers: { 'Retry-After': '5' } }) : ok() });
  const pending = api.request('catalog', '/api/v1/places');
  await flush(); t.mock.timers.tick(4999); await flush(); assert.equal(calls, 1);
  t.mock.timers.tick(1); assert.deepEqual(await pending, { items: [] }); assert.equal(calls, 2);
});
test('network failure retries at most twice', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let calls = 0;
  const api = new ApiClient({ fetchImpl: async () => { calls++; throw new TypeError('offline'); } });
  const pending = assert.rejects(api.request('catalog', '/api/v1/places'), e => e.body.code === 'NETWORK_ERROR');
  await flush(); t.mock.timers.tick(1250); await flush(); t.mock.timers.tick(3250); await pending; assert.equal(calls, 3);
});
test('cancellation during backoff prevents replay', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let calls = 0;
  const controller = new AbortController();
  const api = new ApiClient({ fetchImpl: async () => { calls++; throw new TypeError('offline'); } });
  const pending = assert.rejects(api.request('catalog', '/api/v1/places', { signal: controller.signal }));
  await flush(); controller.abort(); await pending; t.mock.timers.tick(65000); assert.equal(calls, 1);
  const { getEventListeners } = await import('node:events');
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});
test('writes, authenticated reads, 4xx, schema errors and explicit overrides have no B2 retry', async () => {
  for (const scenario of [
    { options: { method: 'POST', body: {} }, status: 503 },
    { options: { headers: { Authorization: 'Bearer token' } }, status: 503 },
    { options: {}, status: 404 }, { options: {}, status: 200 },
    { options: {}, status: 503, timeoutMs: 20 },
  ]) {
    let calls = 0;
    const api = new ApiClient({ timeoutMs: scenario.timeoutMs, fetchImpl: async () => { calls++; return new Response('invalid', { status: scenario.status }); } });
    await assert.rejects(api.request('catalog', '/api/v1/places', scenario.options)); assert.equal(calls, 1);
  }
});
test('Retry-After exceeding 65-second budget stops immediately', async () => {
  let calls = 0;
  const api = new ApiClient({ fetchImpl: async () => { calls++; return new Response('', { status: 503, headers: { 'Retry-After': '66' } }); } });
  await assert.rejects(api.request('catalog', '/api/v1/places')); assert.equal(calls, 1);
});

test('cold request gets 45 seconds per attempt and cannot exceed 65 seconds total', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let calls = 0;
  const api = new ApiClient({ fetchImpl: async (_url, options) => {
    calls++;
    return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')), { once: true }));
  } });
  const pending = assert.rejects(api.request('catalog', '/api/v1/places'), error => error.body.code === 'CLIENT_TIMEOUT');
  t.mock.timers.tick(44999); await flush(); assert.equal(calls, 1);
  t.mock.timers.tick(1); await flush();
  t.mock.timers.tick(1250); await flush(); assert.equal(calls, 2);
  t.mock.timers.tick(18750); await pending; assert.equal(calls, 2);
});

test('login during anonymous backoff never attaches the new session token', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let tokens = null;
  const authorizations = [];
  const api = new ApiClient({ tokenStore: { get: () => tokens, set: value => { tokens = value; }, clear: () => { tokens = null; } }, fetchImpl: async (_url, options) => {
    authorizations.push(options.headers.Authorization);
    return authorizations.length === 1 ? new Response('', { status: 503 }) : ok();
  } });
  const pending = api.request('catalog', '/api/v1/places');
  await flush();
  tokens = { access_token: 'new-login', refresh_token: 'new-refresh', token_type: 'Bearer', expires_in: 600 };
  t.mock.timers.tick(1250);
  assert.deepEqual(await pending, { items: [] });
  assert.deepEqual(authorizations, [undefined, undefined]);
  assert.equal(tokens.access_token, 'new-login');
});

test('zero and negative explicit deadlines abort without retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  for (const timeoutMs of [0, -1]) {
    let calls = 0;
    const api = new ApiClient({ timeoutMs, fetchImpl: async (_url, options) => {
      calls++;
      return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')), { once: true }));
    } });
    const pending = assert.rejects(api.request('catalog', '/api/v1/places'), error => error.body.code === 'CLIENT_TIMEOUT');
    t.mock.timers.tick(1);
    await pending;
    assert.equal(calls, 1);
  }
});

test('already cancelled request sends nothing and removes abort listeners', async () => {
  const { getEventListeners } = await import('node:events');
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const api = new ApiClient({ fetchImpl: async () => { calls++; return ok(); } });
  await assert.rejects(api.request('catalog', '/api/v1/places', { signal: controller.signal }));
  assert.equal(calls, 0);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});
