import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { buildPreview, createPreview, publicPlace, validatePreview, API_URL, FALLBACK_URL } from './build-catalog-preview.mjs';

const row = { place_id: 'landmark-1', name: 'Hoi An Ancient Town', name_en: 'Hoi An', email: 'private@example.com', owner_id: 'private-owner', token: 'secret', description: 'private text', status: 'APPROVED', latitude: 15.88, longitude: 108.33, image_url: 'https://res.cloudinary.com/example/image/upload/landmark.webp' };
const json = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });

test('HTML preview response supports concurrent consumers and expires after startup', async t => {
  const source = await readFile(new URL('../src/features/places/publicPreview.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  const { fetchPublicPreview } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
  const originalFetch = globalThis.fetch;
  const originalResponse = globalThis.__smartTravelPreviewResponse;
  const originalStarted = globalThis.__smartTravelPreviewStartedAt;
  t.after(() => {
    globalThis.fetch = originalFetch;
    globalThis.__smartTravelPreviewResponse = originalResponse;
    globalThis.__smartTravelPreviewStartedAt = originalStarted;
  });
  const preview = createPreview({ items: [row] });
  let requests = 0;
  globalThis.fetch = async (_url, options) => { requests++; assert.equal(options.credentials, 'omit'); return json(preview); };
  globalThis.__smartTravelPreviewStartedAt = Date.now();
  globalThis.__smartTravelPreviewResponse = Promise.resolve(json(preview));
  const [first, second] = await Promise.all([fetchPublicPreview(), fetchPublicPreview()]);
  assert.equal(first.items[0].id, row.place_id);
  assert.deepEqual(second, first);
  assert.equal(requests, 0);
  globalThis.__smartTravelPreviewStartedAt = Date.now() - 31_000;
  assert.deepEqual(await fetchPublicPreview(), first);
  assert.equal(requests, 1);
  globalThis.__smartTravelPreviewStartedAt = Date.now();
  for (const earlyResponse of [null, new Response('unavailable', { status: 503 })]) {
    globalThis.__smartTravelPreviewResponse = Promise.resolve(earlyResponse);
    assert.deepEqual(await fetchPublicPreview(), first);
  }
  const consumed = json(preview);
  await consumed.text();
  globalThis.__smartTravelPreviewResponse = Promise.resolve(consumed);
  assert.deepEqual(await fetchPublicPreview(), first);
  assert.equal(requests, 4, 'failed or consumed early responses each fall back to a fresh read');
});

test('public allowlist strips PII, ownership, free text, credentials and signed URLs', () => {
  const clean = publicPlace(row);
  assert.deepEqual(Object.keys(clean).sort(), ['id', 'place_id', 'name', 'name_en', 'latitude', 'longitude', 'thumbnail_url'].sort());
  assert.equal(publicPlace({ ...row, image_url: row.image_url + '?token=secret' }).thumbnail_url, undefined);
  assert.equal(publicPlace({ ...row, image_url: 'https://attacker.example/photo' }).thumbnail_url, undefined);
  for (const change of [{ name: 'Integration fixture' }, { status: 'DRAFT' }, { place_id: '../private' }, { name: 'user@example.com' }]) assert.equal(publicPlace({ ...row, ...change }), null);
});

test('schema enforces real cards, byte bound, unique IDs, locale, expiry and future timestamps', () => {
  const now = Date.now();
  const good = createPreview({ items: [row] }, now);
  assert.ok(validatePreview(good, now));
  for (const change of [
    { generatedAt: new Date(now - 86400001).toISOString() }, { generatedAt: new Date(now + 120000).toISOString() },
    { schemaVersion: 2 }, { locale: 'xx' }, { items: [] }, { items: [row, row] }, { extra: 'x'.repeat(154000) },
  ]) assert.equal(validatePreview({ ...good, ...change }, now), null);
  assert.equal(createPreview({ items: Array.from({length: 15}, (_, i) => ({ ...row, place_id: `place-${i}` })) }).items.length, 12);
});

test('exporter uses only fixed anonymous URLs and atomically emits sanitized JSON', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'b2-export-'));
  try {
    const output = join(directory, 'preview.json');
    const calls = [];
    await buildPreview({ output, fetcher: async (url, options) => {
      calls.push(url); assert.equal(options.credentials, 'omit'); assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.redirect, 'error'); return json({ items: [row] });
    } });
    assert.deepEqual(calls, [API_URL]);
    const text = await readFile(output, 'utf8');
    assert.ok(!text.includes('secret')); assert.ok(!text.includes('private'));
    assert.equal(JSON.parse(text).items.length, 1);
  } finally { await rm(directory, { recursive: true }); }
});

test('API failure retains only a recent validated deployment snapshot, preserving its timestamp', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'b2-fallback-'));
  try {
    const output = join(directory, 'preview.json');
    const fallback = createPreview({ items: [row] }, Date.now() - 3600000);
    const result = await buildPreview({ output, fetcher: async url => url === FALLBACK_URL ? json(fallback) : new Response('denied', { status: 403 }) });
    assert.equal(result.generatedAt, fallback.generatedAt);
    await writeFile(output, JSON.stringify({ ...fallback, generatedAt: '2000-01-01T00:00:00Z' }));
    const fetcher = async () => new Response('missing', { status: 404 });
    await assert.rejects(buildPreview({ output, fetcher }), /Build stopped/);
    assert.equal(await buildPreview({ output, fetcher, allowApiOnly: true }), null);
    await assert.rejects(readFile(output), /ENOENT/);
  } finally { await rm(directory, { recursive: true }); }
});
