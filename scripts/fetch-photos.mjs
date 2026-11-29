// Hämtar fritt licensierade åkarbilder från Wikimedia Commons.
//
// 1) Wikidata kopplar skidskyttar till deras IBU-id (P2459), huvudbild (P18)
//    och Commons-kategori (P373).
// 2) Saknas huvudbild tas en bild ur åkarens Commons-kategori.
// 3) Annars söks Commons på filnamn; träffen måste innehålla både efternamn
//    och förnamn/initial och handla om skidskytte (inte lag- eller prisbilder). För varje bild
// hämtas fotograf och licens från Commons så att sajten kan ange dem.
// Resultatet sparas i data/photos.json och förnyas högst en gång i veckan.
//
//   node scripts/fetch-photos.mjs [--force]

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { writeSeason } from './lib/common.mjs';

const UA = 'SkidskytteStats/1.0 (biathlon statistics site)';
const OUT = 'data/photos.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Tidsbudget: hinner sökningen inte klart sparas det som hittats, och nästa körning fortsätter.
const START = Date.now(), BUDGET = Number(process.env.PHOTO_MINUTES || 12) * 60e3;
const timeLeft = () => Date.now() - START < BUDGET;

// Höj VERSION när sökningen förbättras, så görs en ny fullständig sökning direkt.
const VERSION = 2;
if (existsSync(OUT) && !process.argv.includes('--force')) {
  const prev = JSON.parse(readFileSync(OUT, 'utf8'));
  const age = Date.now() - Date.parse(prev.updated ?? 0);
  if (age < 7 * 864e5 && prev.version === VERSION) { console.log('Bildlistan är färsk.'); process.exit(0); }
}

// Alla åkare i sajtens data (innevarande + tidigare säsonger), med namn.
const ids = new Set();
const people = new Map();
const current = new Set(Object.keys(JSON.parse(readFileSync('data/season.json', 'utf8')).athletes ?? {}));
const files = ['data/season.json', ...(existsSync('data/seasons') ? readdirSync('data/seasons').map((f) => `data/seasons/${f}`) : [])];
for (const f of files) for (const [id, a] of Object.entries(JSON.parse(readFileSync(f, 'utf8')).athletes ?? {})) { ids.add(id); if (!people.has(id)) people.set(id, a); }

async function getJson(url, label) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(url, { headers: { Accept: 'application/json, application/sparql-results+json', 'User-Agent': UA, 'Api-User-Agent': UA } });
    if (r.ok) return r.json();
    if (attempt >= 6) throw new Error(`${label} svarade ${r.status}`);
    const wait = Number(r.headers.get('retry-after')) * 1000 || 5000 * attempt;
    console.log(`  ${label} ${r.status}, väntar ${Math.round(wait / 1000)} s`);
    await sleep(wait);
  }
}
const commons = (params) => getJson(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`, 'Commons');

// 1) Wikidata: huvudbild (P18) och Commons-kategori (P373) för varje IBU-id.
const query = 'SELECT ?ibu ?img ?cat WHERE { ?item wdt:P2459 ?ibu . OPTIONAL { ?item wdt:P18 ?img } OPTIONAL { ?item wdt:P373 ?cat } }';
const wd = await getJson(`https://query.wikidata.org/sparql?${new URLSearchParams({ query })}`, 'Wikidata');
const fileOf = new Map(), catOf = new Map(), how = new Map();
for (const b of wd.results.bindings) {
  const id = b.ibu.value;
  if (!ids.has(id)) continue;
  if (b.img && !fileOf.has(id)) { fileOf.set(id, decodeURIComponent(b.img.value.split('/Special:FilePath/')[1]).replace(/_/g, ' ')); how.set(id, 'wikidata'); }
  if (b.cat && !catOf.has(id)) catOf.set(id, b.cat.value);
}
console.log(`${ids.size} åkare: ${fileOf.size} med huvudbild på Wikidata, ${[...catOf.keys()].filter((id) => !fileOf.has(id)).length} till med Commons-kategori.`);

// Namnmatchning mot filnamn: efternamn plus förnamn eller initial (skiljer t.ex. Elvira och Hanna Öberg åt).
const fold = (x) => String(x).toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');
const foldDe = (x) => String(x).toLowerCase().replace(/[öø]/g, 'oe').replace(/[äæ]/g, 'ae').replace(/ü/g, 'ue').replace(/å/g, 'aa').replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');
const SKIP = /relay|staffel|podium|team|mixed|siegerehrung|ceremony|flower|medal|winners|start ?list|\.(svg|png|gif|pdf|tif)$/i;
function matches(title, a) {
  const parts = a.name.split(/\s+/);
  const fam = parts.at(-1), given = parts[0];
  const t1 = fold(title), t2 = foldDe(title);
  const has = (x) => t1.includes(fold(x)) || t2.includes(foldDe(x));
  if (!has(fam) || SKIP.test(title)) return false;
  const ini = fold(given)[0];
  const initialRe = new RegExp(`${fold(fam).replace(/[^a-z]/g, '.?')}\\W+${ini}\\.|${foldDe(fam).replace(/[^a-z]/g, '.?')}\\W+${ini}\\.`);
  return has(given) || initialRe.test(t1) || initialRe.test(t2);
}

// 2) Commons-kategorin för de som saknar huvudbild.
// Tidigare hittade bilder behålls (så att sökningen kan fortsätta där den slutade).
const prevPhotos = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).photos ?? {} : {};
const tried = new Set(existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).tried ?? [] : []);
for (const [id, cat] of catOf) {
  if (fileOf.has(id) || !people.get(id) || prevPhotos[id] || tried.has(id) || !timeLeft()) continue;
  tried.add(id);
  const d = await commons({ action: 'query', list: 'categorymembers', cmtitle: `Category:${cat}`, cmtype: 'file', cmlimit: '40' });
  const pick = (d.query?.categorymembers ?? []).map((m) => m.title.replace(/^File:/, '')).find((t) => /\.jpe?g$/i.test(t) && !SKIP.test(t) && matches(t, people.get(id)))
    ?? (d.query?.categorymembers ?? []).map((m) => m.title.replace(/^File:/, '')).find((t) => /\.jpe?g$/i.test(t) && !SKIP.test(t));
  if (pick) { fileOf.set(id, pick); how.set(id, 'kategori'); }
  await sleep(700);
}

// 3) Sökning på filnamn för årets åkare som fortfarande saknar bild.
for (const id of current) {
  if (fileOf.has(id) || !people.get(id) || prevPhotos[id] || tried.has(`s:${id}`) || !timeLeft()) continue;
  tried.add(`s:${id}`);
  const a = people.get(id);
  const fam = a.name.split(/\s+/).at(-1);
  for (const q of [`${foldDe(fam)} biathlon`, `${a.name} biathlon`]) {
    const d = await commons({ action: 'query', list: 'search', srnamespace: '6', srlimit: '30', srsearch: q });
    const pick = (d.query?.search ?? []).map((x) => x.title.replace(/^File:/, '')).find((t) => /\.jpe?g$/i.test(t) && /biathl/i.test(t) && matches(t, a));
    await sleep(700);
    if (pick) { fileOf.set(id, pick); how.set(id, 'sökning'); break; }
  }
}
const count = (k) => [...how.values()].filter((v) => v === k).length;
console.log(`Bilder: ${count('wikidata')} från Wikidata, ${count('kategori')} från Commons-kategori, ${count('sökning')} från sökning. Årets åkare: ${[...current].filter((id) => fileOf.has(id)).length} av ${current.size}.`);

// Bild-url (240 px bred), fotograf och licens från Commons, 50 filer per anrop.
const strip = (html) => String(html ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const info = new Map();
const titles = [...new Set(fileOf.values())];
for (let i = 0; i < titles.length; i += 50) {
  const batch = titles.slice(i, i + 50);
  const params = new URLSearchParams({
    action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '240',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl', titles: batch.map((t) => `File:${t}`).join('|'),
  });
  const d = await commons(Object.fromEntries(params));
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
for (const [id, p] of Object.entries(prevPhotos)) if (!fileOf.has(id)) photos[id] = p;
for (const [id, file] of fileOf) {
  const i = info.get(file);
  if (i?.src) photos[id] = prevPhotos[id]?.remote === i.src && prevPhotos[id].localFrom ? prevPhotos[id] : i;
}
const done = timeLeft();
await writeSeason(OUT, { updated: done ? new Date().toISOString() : (existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).updated : null), version: done ? VERSION : 1, source: 'Wikimedia Commons', photos, tried: done ? [] : [...tried] });
if (!done) console.log('Tidsbudgeten tog slut – fortsätter vid nästa körning.');
console.log(`Sparade ${Object.keys(photos).length} bilder.`);
