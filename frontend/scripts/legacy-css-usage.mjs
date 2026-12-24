import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Checks which classes declared in legacy CSS files are still referenced by TSX/TS files.
 * Usage: node scripts/legacy-css-usage.mjs [path-relative-to-frontend]
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const srcDir = resolve(root, 'src');
const arg = process.argv[2];

function walk(dir, ext) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full, ext));
    else if (ext.test(name)) out.push(full);
  }
  return out;
}

const cssFiles = arg
  ? [resolve(root, arg)]
  : walk(srcDir, /\.css$/).filter(f => !f.endsWith('theme.css'));
const codeFiles = walk(srcDir, /\.(ts|tsx)$/).map(f => ({
  rel: relative(root, f).replace(/\\/g, '/'),
  text: readFileSync(f, 'utf8'),
}));

for (const cssFile of cssFiles) {
  const rel = relative(root, cssFile).replace(/\\/g, '/');
  const css = readFileSync(cssFile, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const classes = [...new Set([...css.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)].map(m => m[1]))]
    .filter(c => !c.startsWith('leaflet-'));
  const usedBy = new Map();
  for (const cls of classes) {
    const re = new RegExp(`(?<![a-zA-Z0-9_-])${cls}(?![a-zA-Z0-9_-])`);
    const hits = codeFiles.filter(f => re.test(f.text)).map(f => f.rel);
    if (hits.length) usedBy.set(cls, hits);
  }
  const uniqueFiles = [...new Set([...usedBy.values()].flat())].sort();
  console.log(`${rel}: ${usedBy.size}/${classes.length} classes referenced by ${uniqueFiles.length} file(s)`);
  if (arg) {
    for (const f of uniqueFiles) console.log(`  - ${f}`);
  }
}
