// Screenshot only: a fresh desktop profile, no login/report/provider actions.
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
const browser = await chromium.launch({ executablePath: '/opt/google/chrome/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
const output = new URL(`../../.taste-skill/${process.env.DRAWER_ROUND || 'drawer-before'}/`, import.meta.url); await mkdir(output, { recursive: true });
for (const width of [1440, 768, 390]) {
 await page.setViewportSize({ width, height: 850 });
 await page.goto(process.env.DRAWER_PREVIEW_URL || 'http://127.0.0.1:4173/?view=map');
 await page.getByRole('button', { name: 'Menu', exact: true }).click();
 await page.waitForTimeout(300);
 await page.screenshot({ path: new URL(`menu-${width}.png`, output).pathname });
 await page.getByRole('button', { name: 'Settings', exact: true }).click();
 await page.waitForTimeout(300);
 await page.screenshot({ path: new URL(`settings-${width}.png`, output).pathname });
}
await browser.close();
