import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/google/chrome/chrome', args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ zone_risk: null, incidents: [], changes: [], hasMore: false, reset: true, cursor: 'measurement-only' }) }));
  await page.goto(process.argv[2] || 'http://127.0.0.1:4173/?view=map');
  await page.getByRole('button', { name: 'Offline & safety', exact: true }).waitFor();
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource');
    return { domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd), safetyToolsVisibleMs: Math.round(performance.now()), observedResourceRequests: resources.length, observedScriptTransferBytes: resources.filter(r => r.initiatorType === 'script').reduce((total, r) => total + r.transferSize, 0) };
  });
  const result = { measuredOn: '2026-12-05', conditions: 'One unthrottled headless Chromium 1440x900 run on localhost; mocked API; no Mapbox token; new browser profile; service worker initialization may be concurrent. Not a physical mobile benchmark or Lighthouse score.', ...metrics };
  await writeFile(process.argv[3] || '/tmp/geoguard-performance.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
