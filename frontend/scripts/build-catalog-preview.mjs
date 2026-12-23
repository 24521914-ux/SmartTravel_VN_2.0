import { readFile, mkdir, rename, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

// Use exactly the browser allowlist and age validation during export.
const source = await readFile(new URL('../src/features/places/publicPreview.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
export const { publicPlace, validatePreview, PREVIEW_MAX_BYTES } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
export const API_URL = 'https://smarttravel-vn.pages.dev/api/catalog/api/v1/places?limit=12';
export const FALLBACK_URL = 'https://smarttravel-vn.pages.dev/data/b2/places-preview.json';

export function createPreview(body, now = Date.now()) {
  if (!body || !Array.isArray(body.items)) throw new Error('API must return an items array');
  const items = body.items.map(publicPlace).filter(Boolean).slice(0, 12);
  const unique = [...new Map(items.map(item => [item.id, item])).values()];
  const preview = validatePreview({ schemaVersion: 1, generatedAt: new Date(now).toISOString(), locale: 'vi', items: unique }, now);
  if (!preview) throw new Error('No valid public places or preview exceeds limits');
  return preview;
}

async function getJson(url, fetcher) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetcher(url, { method: 'GET', credentials: 'omit', redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(45_000) });
      if (!response.ok) {
        const error = new Error(`Public endpoint HTTP ${response.status}`);
        error.retryable = [408, 429, 500, 502, 503, 504].includes(response.status);
        throw error;
      }
      if (!response.headers.get('content-type')?.includes('application/json')) throw Object.assign(new Error('Expected JSON'), { retryable: false });
      const text = await response.text();
      if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw Object.assign(new Error('Source JSON too large'), { retryable: false });
      return JSON.parse(text);
    } catch (error) {
      lastError = error;
      if (error.retryable === false || attempt === 1) break;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  throw lastError;
}

export async function buildPreview({ fetcher = fetch, output = resolve(dirname(fileURLToPath(import.meta.url)), '../public/data/b2/places-preview.json'), allowApiOnly = false } = {}) {
  let preview;
  try { preview = createPreview(await getJson(API_URL, fetcher)); }
  catch {
    try { preview = validatePreview(await getJson(FALLBACK_URL, fetcher)); } catch { /* Try a validated local artifact last. */ }
    if (!preview) {
      try { preview = validatePreview(JSON.parse(await readFile(output, 'utf8'))); } catch { /* Missing prior artifact. */ }
    }
  }
  if (!preview) {
    // Never leave a stale file in a deployment explicitly configured for API only.
    if (allowApiOnly) { await unlink(output).catch(() => {}); console.warn('B2 API-only build, snapshot unavailable.'); return null; }
    throw new Error('B2 snapshot unavailable. Build stopped. Set B2_ALLOW_API_ONLY=true explicitly to deploy without a snapshot.');
  }
  await mkdir(dirname(output), { recursive: true });
  const temporary = `${output}.tmp`;
  await writeFile(temporary, `${JSON.stringify(preview)}\n`, 'utf8');
  await rename(temporary, output);
  console.log(`B2 snapshot ready, ${preview.items.length} public cards, generated ${preview.generatedAt}`);
  return preview;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await buildPreview({ allowApiOnly: process.env.B2_ALLOW_API_ONLY === 'true' });
}
