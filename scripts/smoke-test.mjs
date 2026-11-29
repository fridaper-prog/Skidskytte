// Öppnar sajten i en riktig webbläsare (Chromium via Playwright) och går
// igenom alla sidor i mobil- och datorstorlek. Misslyckas om en sida kastar
// ett JavaScript-fel, visar ett felmeddelande eller får sidledsscroll.
//
//   node scripts/smoke-test.mjs

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';


// require() hittar Playwright både lokalt (NODE_PATH) och i node_modules.
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = process.cwd();
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

// Liten statisk server för testet.
const server = createServer((req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p === '/' || p === '\\') p = '/index.html';
  const file = join(ROOT, p);
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// Välj lopp och åkare ur datan så att testet följer säsongen.
const s = JSON.parse(readFileSync('data/season.json', 'utf8'));
const done = s.races.find((r) => r.status === 'done');
const upcoming = s.races.find((r) => r.status !== 'done');
const relay = (s.relays ?? []).find((r) => r.status === 'done') ?? s.relays?.[0];
const athlete = done?.results[0]?.a ?? Object.keys(s.athletes)[0];
const routes = ['oversikt', 'stallning', 'tavlingar', 'stafett', 'skytte', 'spar', 'vallen', 'akare', 'jamfor', 'nationer', 'nyheter', 'mastskap', 'notiser', 'odds', 'arenor', 'tips', 'arena-ostersund', 'arena-antholz-anterselva',
  done && `tavling-${done.id}`, upcoming && `tavling-${upcoming.id}`, relay && `stafett-${relay.id}`, athlete && `akare-${athlete}`].filter(Boolean);

const failures = [];
const browser = await chromium.launch();
for (const [w, h, label] of [[1280, 900, 'dator'], [390, 844, 'mobil']]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  // Externa resurser (typsnitt, bilder, livefil) ska inte påverka testet.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  for (const r of routes) {
    errs.length = 0;
    await page.goto(`${base}#${r}`);
    await page.waitForTimeout(400);
    const text = await page.locator('#app').innerText();
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (errs.length) failures.push(`${label} #${r}: JavaScript-fel: ${errs.join(' | ')}`);
    if (/Sidan finns inte|Kunde inte läsa|hittades inte/.test(text)) failures.push(`${label} #${r}: visar felmeddelande`);
    if (text.trim().length < 40) failures.push(`${label} #${r}: sidan är nästan tom`);
    if (sw > w + 1) failures.push(`${label} #${r}: sidledsscroll (${sw}px)`);
  }
  for (const g of ['M', 'W']) {
    await page.goto(`${base}#oversikt`);
    await page.click(`[data-gender=${g}]`);
    await page.waitForTimeout(300);
    if (errs.length) failures.push(`${label} klass ${g}: ${errs.join(' | ')}`);
  }
  await page.close();
}
await browser.close();
server.close();

if (failures.length) {
  for (const f of failures) console.log(`::error::${f}`);
  process.exit(1);
}
console.log(`Webbläsartestet godkänt: ${routes.length} sidor i dator- och mobilstorlek.`);
