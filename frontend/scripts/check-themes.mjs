// Read-only Mapbox check in a fresh desktop profile; no login, reports or dispatch.
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/google/chrome/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const output = new URL('../../docs/theme-evidence/', import.meta.url); await mkdir(output, { recursive: true });
const styles = {}, results = { date: '2026-12-06', conditions: 'Fresh desktop Chromium profile, configured local preview, real Mapbox street tiles. No location permission, login, incident creation or provider dispatch.', checks: [] };
page.on('response', response => { const match = response.url().match(/\/styles\/v1\/mapbox\/(dark-v11|light-v11)(?:\?|$)/); if (match) styles[match[1]] = response.status(); });
async function choose(theme) {
  await page.getByRole('button', { name: 'Offline & safety', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Appearance', exact: true }).selectOption(theme);
  await expect(page.locator('html')).toHaveClass(new RegExp(theme));
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => styles[`${theme}-v11`], { timeout: 30000 }).toBe(200);
  await expect(page.locator('.mapboxgl-canvas')).toBeVisible();
  await expect(page.locator('.offline-map-notice')).toHaveCount(0);
  await page.waitForTimeout(2500);
}
try {
  await page.goto(process.env.THEME_PREVIEW_URL || 'http://127.0.0.1:4173/?view=map');
  await choose('light');
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: new URL(`light-map-${width}.png`, output).pathname });
    results.checks.push({ name: `real light street map and no horizontal overflow at ${width}px`, pass: await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await choose('dark');
  await page.screenshot({ path: new URL('dark-map-1440.png', output).pathname });
  results.checks.push({ name: 'real dark street map after theme switch', pass: true });
  await page.reload(); await expect(page.locator('html')).toHaveClass(/dark/);
  results.checks.push({ name: 'saved dark choice survives reload', pass: true });
  results.mapStyleResponses = styles;
} catch (error) { results.failure = error.message.replace(/access_token=[^\s&]+/g, 'access_token=[redacted]'); process.exitCode = 1; }
finally { await writeFile(new URL('checks.json', output), JSON.stringify(results, null, 2) + '\n'); await browser.close(); }
console.log(JSON.stringify(results));
