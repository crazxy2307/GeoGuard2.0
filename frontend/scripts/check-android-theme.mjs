// Only the isolated USB fixture tab; no personal tabs, real account data or dispatch.
import { chromium, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const page = browser.contexts().flatMap(context => context.pages()).find(page => page.url().startsWith('http://localhost:4175/'));
if (!page) throw new Error('Open the isolated USB preview first.');
const results = { date: '2026-12-06', conditions: 'Physical Android Chrome, isolated loopback fixture origin, no MongoDB/Mapbox/provider dispatch. No serial or coordinates recorded.', checks: [] };
try {
  await page.evaluate(() => localStorage.setItem('geoguard-store', JSON.stringify({ state: { user: { id: 'user-a', name: 'Test author' }, token: 'mock-only', isAuthenticated: true, theme: 'dark' }, version: 0 })));
  await page.reload();
  for (const theme of ['light', 'dark']) {
    await page.getByRole('button', { name: 'Offline & safety', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('combobox', { name: 'Appearance', exact: true }).selectOption(theme);
    await expect(page.locator('html')).toHaveClass(new RegExp(theme));
    await expect(page.locator('.safety-dialog')).toHaveCSS('background-color', theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(17, 24, 39)');
    await page.screenshot({ path: new URL(`../../docs/theme-evidence/android-${theme}-settings.png`, import.meta.url).pathname });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Offline & safety', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveClass(new RegExp(theme));
    results.checks.push({ name: `${theme} appearance switches and survives physical phone reload`, pass: true });
  }
} catch (error) { results.failure = error.message; process.exitCode = 1; }
finally { await writeFile(new URL('../../docs/theme-evidence/android-checks.json', import.meta.url), JSON.stringify(results, null, 2) + '\n'); await page.close(); await browser.close(); }
console.log(JSON.stringify(results));
