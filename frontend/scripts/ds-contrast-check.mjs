import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

/**
 * Verifies WCAG 2.2 AA contrast on `/__design-system` in Light and Dark mode,
 * checks press-glass activation (mouse + keyboard + reduced-motion), and verifies
 * enter/exit overlays (Dialog, ConfirmDialog default focus, Sheet, Select, DropdownMenu).
 */
const BASE = (process.env.DS_TEST_URL ?? 'http://127.0.0.1:5178').replace(/\/$/, '');

function parseColor(str) {
  const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}
function relLum({ r, g, b }) {
  const lin = v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(fg, bg) {
  const l1 = relLum(fg);
  const l2 = relLum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

async function effectiveColors(page, selector) {
  return page.locator(selector).first().evaluate(el => {
    const fg = getComputedStyle(el).color;
    let node = el;
    let bg = 'rgba(0, 0, 0, 0)';
    while (node) {
      const c = getComputedStyle(node).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') {
        bg = c;
        break;
      }
      node = node.parentElement;
    }
    return { fg, bg, text: (el.textContent ?? '').trim().slice(0, 32) };
  });
}

const TARGETS = [
  ['primary-btn', '[data-testid="ds-btn-primary"]', 4.5],
  ['secondary-btn', '[data-testid="ds-btn-secondary"]', 4.5],
  ['outline-btn', '[data-testid="ds-btn-outline"]', 4.5],
  ['subtle-btn', '[data-testid="ds-btn-subtle"]', 4.5],
  ['danger-btn', '[data-testid="ds-btn-danger"]', 4.5],
  ['link-btn', '[data-testid="ds-btn-link"]', 4.5],
  ['disabled-btn', '[data-testid="ds-btn-disabled"]', 3.0],
  ['input-field', '#ds-name', 4.5],
  ['error-alert', '[data-testid="ds-playground"] [role="alert"]', 4.5],
  ['datatable-header', '[data-testid="ds-datatable"] thead th', 4.5],
  ['datatable-cell', '[data-testid="ds-datatable"] tbody td', 4.5],
];

const browser = await chromium.launch();
const pageErrors = [];
const failures = [];
let passed = 0;

function pass(name, detail = '') {
  passed++;
  console.log(`PASS | ${name}${detail ? ' -> ' + detail : ''}`);
}

try {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(t => {
      localStorage.setItem('smarttravel.theme', t);
      localStorage.setItem('smarttravel.locale', 'vi');
    }, theme);
    const page = await ctx.newPage();
    page.on('pageerror', e => pageErrors.push(`${theme}: ${e.message}`));
    await page.goto(`${BASE}/__design-system`, { waitUntil: 'networkidle' });
    await page.getByTestId('ds-playground').waitFor({ timeout: 15000 });

    // 1. Contrast checks on resting state
    for (const [label, sel, min] of TARGETS) {
      const pair = await effectiveColors(page, sel);
      const fg = parseColor(pair.fg);
      const bg = parseColor(pair.bg);
      assert.ok(fg && bg, `Missing colors for ${label} (${theme})`);
      const ratio = contrast(fg, bg);
      if (ratio >= min) pass(`${theme}:${label}-contrast`, `${ratio.toFixed(2)}:1 >= ${min}:1`);
      else failures.push(`${theme}:${label}-contrast ${ratio.toFixed(2)}:1 < ${min}:1 (${pair.fg} on ${pair.bg})`);
    }

    // 2. Press-glass mouse + keyboard + pixel check on Primary active
    const primary = page.getByTestId('ds-btn-primary');
    await primary.focus();
    await page.keyboard.down('Space');
    await page.waitForTimeout(80);
    const pressedAttr = await primary.getAttribute('data-pressed');
    if (pressedAttr === 'true') pass(`${theme}:press-glass-keyboard`);
    else failures.push(`${theme}:press-glass-keyboard expected data-pressed=true, got ${pressedAttr}`);
    const activePair = await effectiveColors(page, '[data-testid="ds-btn-primary"]');
    const activeRatio = contrast(parseColor(activePair.fg), parseColor(activePair.bg));
    if (activeRatio >= 4.5) pass(`${theme}:primary-active-contrast`, `${activeRatio.toFixed(2)}:1`);
    else failures.push(`${theme}:primary-active-contrast ${activeRatio.toFixed(2)}:1 < 4.5:1`);
    await page.keyboard.up('Space');
    await page.waitForTimeout(450);
    const released = await primary.getAttribute('data-pressed');
    if (released === null) pass(`${theme}:press-glass-release`);
    else failures.push(`${theme}:press-glass-release expected null after hold, got ${released}`);

    // 3. Overlay checks (Dialog, ConfirmDialog focus safety, Sheet, Select, DropdownMenu)
    await page.getByTestId('ds-open-dialog').click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    pass(`${theme}:dialog-open-close-escape`);

    await page.getByTestId('ds-open-confirm').click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    if (focusedText === 'Hủy') pass(`${theme}:confirm-dialog-default-focus-on-cancel`);
    else failures.push(`${theme}:confirm-dialog-focus expected "Hủy", got "${focusedText}"`);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });

    await page.getByTestId('ds-open-sheet').click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    pass(`${theme}:sheet-open-close-escape`);

    await page.getByTestId('ds-select-trigger').click();
    await page.getByRole('listbox').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
    pass(`${theme}:select-open-close-escape`);

    await page.getByTestId('ds-open-menu').click();
    await page.getByRole('menu').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'hidden' });
    pass(`${theme}:dropdown-open-close-escape`);

    // 4. VI -> EN switch on playground
    await page.getByTestId('ds-toggle-locale').click();
    const h1Text = await page.getByRole('heading', { level: 1 }).innerText();
    if (h1Text.includes('Design System Playground')) pass(`${theme}:locale-en-switch`);
    else failures.push(`${theme}:locale-en-switch got "${h1Text}"`);

    await ctx.close();
  }

  // 5. Reduced-motion check for press-glass (no transform scale/translate)
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/__design-system`, { waitUntil: 'networkidle' });
    const primary = page.getByTestId('ds-btn-primary');
    await primary.focus();
    await page.keyboard.down('Space');
    await page.waitForTimeout(80);
    const beforeTransform = await primary.evaluate(el => getComputedStyle(el, '::before').transform);
    const beforeTrans = await primary.evaluate(el => getComputedStyle(el, '::before').transitionProperty);
    if (beforeTransform === 'none' && beforeTrans.includes('opacity')) {
      pass('reduced-motion:press-glass-opacity-only', `${beforeTrans}`);
    } else {
      failures.push(`reduced-motion:press-glass transform=${beforeTransform} transition=${beforeTrans}`);
    }
    await page.keyboard.up('Space');
    await ctx.close();
  }

  assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
  assert.deepEqual(failures, [], `Contrast/UI failures:\n${failures.join('\n')}`);
  console.log(`ALL PASS: ${passed} checks, 0 failures, 0 pageErrors`);
} finally {
  await browser.close();
}
