import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Enforces SmartTravel VN Design System v1.0 guardrails in CI (Section 3.5).
 * Files not yet migrated live in `design-system-allowlist.json` and shrink to [] by Dot 7.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const srcDir = resolve(root, 'src');
const allowlistPath = resolve(root, 'scripts/design-system-allowlist.json');
const allowlist = JSON.parse(readFileSync(allowlistPath, 'utf8'));

const FIXED_HEX_EXCEPTIONS = new Set([
  'src/shared/styles/theme.css',
  'src/shared/ui/BrandLogos.tsx',
]);
const FIXED_PLAYFAIR_EXCEPTIONS = new Set([
  'src/shared/styles/theme.css',
  'src/features/places/ExploreSection.tsx',
]);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|css)$/.test(name)) out.push(full);
  }
  return out;
}

function stripReducedMotion(css) {
  // Remove `@media (prefers-reduced-motion: reduce) { ... }` blocks by brace matching.
  let out = '';
  let i = 0;
  while (i < css.length) {
    const idx = css.indexOf('prefers-reduced-motion', i);
    if (idx === -1) {
      out += css.slice(i);
      break;
    }
    const at = css.lastIndexOf('@media', idx);
    const brace = css.indexOf('{', idx);
    if (at === -1 || brace === -1) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, at);
    let depth = 0;
    let j = brace;
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') {
        depth--;
        if (depth === 0) {
          j++;
          break;
        }
      }
    }
    i = j;
  }
  return out;
}

const files = walk(srcDir);
const violations = [];

const hexAllowed = new Set(allowlist.hex ?? []);
const rawButtonAllowed = new Set(allowlist.rawButton ?? []);
const playfairAllowed = new Set(allowlist.playfair ?? []);
const importantAllowed = new Set(allowlist.important ?? []);

for (const file of files) {
  const rel = relative(root, file).replace(/\\/g, '/');
  const content = readFileSync(file, 'utf8');

  // Rule 4: forbid lucide-react everywhere (never allowlisted).
  if (/from\s+['"]lucide-react['"]/.test(content) || /require\(['"]lucide-react['"]\)/.test(content)) {
    violations.push(`[lucide-react] ${rel}: lucide-react is forbidden; use @phosphor-icons/react via Icon.tsx`);
  }

  // Rule 1: forbid HEX outside theme.css / BrandLogos.tsx / allowlist.
  if (!FIXED_HEX_EXCEPTIONS.has(rel) && !hexAllowed.has(rel)) {
    const strippedComments = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const matches = strippedComments.match(/#[0-9a-fA-F]{3,8}\b/g);
    if (matches && matches.length > 0) {
      violations.push(`[hex] ${rel}: found ${matches.length} hardcoded HEX color(s) (${[...new Set(matches)].slice(0, 5).join(', ')})`);
    }
  }

  // Rule 2: forbid raw <button inside src/features/** outside allowlist.
  if (rel.startsWith('src/features/') && rel.endsWith('.tsx') && !rawButtonAllowed.has(rel)) {
    const matches = content.match(/<button\b/g);
    if (matches && matches.length > 0) {
      violations.push(`[raw-button] ${rel}: found ${matches.length} raw <button> element(s); use shared/ui Button`);
    }
  }

  // Rule 3: forbid Playfair Display outside Hero U01 / theme.css / allowlist.
  if (!FIXED_PLAYFAIR_EXCEPTIONS.has(rel) && !playfairAllowed.has(rel)) {
    if (/Playfair\s+Display/i.test(content)) {
      violations.push(`[playfair] ${rel}: Playfair Display is only allowed in Explore Hero U01`);
    }
  }

  // Rule 5: forbid !important in CSS outside allowlist (except prefers-reduced-motion blocks).
  if (rel.endsWith('.css') && !importantAllowed.has(rel)) {
    const noReduced = stripReducedMotion(content);
    const matches = noReduced.match(/!important\b/g);
    if (matches && matches.length > 0) {
      violations.push(`[important] ${rel}: found ${matches.length} !important declaration(s) outside prefers-reduced-motion`);
    }
  }
}

// Check package.json for lucide-react too
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
if (pkg.dependencies?.['lucide-react'] || pkg.devDependencies?.['lucide-react']) {
  violations.push('[lucide-react] package.json: lucide-react must not be installed');
}

if (violations.length > 0) {
  console.error(`Design system guard FAILED (${violations.length} violation(s)):`);
  for (const v of violations) console.error('  - ' + v);
  process.exit(1);
}

console.log(
  `PASS design-system-guard: scanned ${files.length} files, 0 violations ` +
  `(allowlist: hex=${hexAllowed.size}, rawButton=${rawButtonAllowed.size}, playfair=${playfairAllowed.size}, important=${importantAllowed.size})`,
);
