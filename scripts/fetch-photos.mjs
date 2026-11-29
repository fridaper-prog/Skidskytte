// Hämtar fritt licensierade åkarbilder från Wikimedia Commons.
//
// Wikidata kopplar skidskyttar till deras IBU-id (egenskap P2459) och bild
// (P18). Matchningen sker alltså på IBU-id, inte på namn. För varje bild
// hämtas fotograf och licens från Commons så att sajten kan ange dem.
// Resultatet sparas i data/photos.json och förnyas högst en gång i veckan.
//
//   node scripts/fetch-photos.mjs [--force]

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { writeSeason } from './lib/common.mjs';

const UA = 'SkidskytteStats/1.0 (biathlon statistics site)';
const OUT = 'data/photos.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (existsSync(OUT) && !process.argv.includes('--force')) {
  const age = Date.now() - Date.parse(JSON.parse(readFileSync(OUT, 'utf8')).updated ?? 0);
  if (age < 7 * 864e5) { console.log('Bildlistan är färsk.'); process.exit(0); }
}

// Alla åkare i sajtens data (innevarande + tidigare säsonger).
const ids = new Set();
const files = ['data/season.json', ...(existsSync('data/seasons') ? readdirSync('data/seasons').map((f) => `data/seasons/${f}`) : [])];
for (const f of files) for (const id of Object.keys(JSON.parse(readFileSync(f, 'utf8')).athletes ?? {})) ids.add(id);

const query = 'SELECT ?ibu ?img WHERE { ?item wdt:P2459 ?ibu . ?item wdt:P18 ?img }';
let res;
for (let attempt = 1; ; attempt++) {
  res = await fetch(`https://query.wikidata.org/sparql?${new URLSearchParams({ query })}`, { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA } });
  if (res.ok) break;
  if (attempt >= 4) throw new Error(`Wikidata svarade ${res.status}`);
  await sleep(5000 * attempt);
}
const fileOf = new Map();
for (const b of (await res.json()).results.bindings) {
  if (!ids.has(b.ibu.value) || fileOf.has(b.ibu.value)) continue;
  fileOf.set(b.ibu.value, decodeURIComponent(b.img.value.split('/Special:FilePath/')[1]).replace(/_/g, ' '));
}
console.log(`${ids.size} åkare, ${fileOf.size} med bild på Wikidata.`);

// Bild-url (240 px bred), fotograf och licens från Commons, 50 filer per anrop.
const strip = (html) => String(html ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const info = new Map();
const titles = [...new Set(fileOf.values())];
for (let i = 0; i < titles.length; i += 50) {
  const batch = titles.slice(i, i + 50);
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '240',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl', titles: batch.map((t) => `File:${t}`).join('|'),
  });
  let r;
  for (let attempt = 1; ; attempt++) {
    r = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
    if (r.ok) break;
    if (attempt >= 6) throw new Error(`Commons svarade ${r.status}`);
    const wait = Number(r.headers.get('retry-after')) * 1000 || 5000 * attempt;
    console.log(`  Commons ${r.status}, väntar ${Math.round(wait / 1000)} s`);
    await sleep(wait);
  }
  const d = await r.json();
  const norm = new Map((d.query.normalized ?? []).map((n) => [n.to, n.from]));
  for (const p of d.query.pages ?? []) {
    const ii = p.imageinfo?.[0];
    if (!ii) continue;
    const m = ii.extmetadata ?? {};
    const title = (norm.get(p.title) ?? p.title).replace(/^File:/, '');
    info.set(title, {
      // Wikimedias vanliga bildserver (thumb.wikimedia.org har samma sökvägar).
      src: ii.thumburl?.split('?')[0].replace('https://thumb.wikimedia.org/', 'https://upload.wikimedia.org/'), page: ii.descriptionurl,
      artist: strip(m.Artist?.value).slice(0, 120) || 'okänd fotograf',
      license: strip(m.LicenseShortName?.value) || 'se Commons',
    });
  }
  await sleep(1500);
}

const photos = {};
for (const [id, file] of fileOf) {
  const i = info.get(file);
  if (i?.src) photos[id] = i;
}
await writeSeason(OUT, { updated: new Date().toISOString(), source: 'Wikimedia Commons via Wikidata', photos });
console.log(`Sparade ${Object.keys(photos).length} bilder.`);
