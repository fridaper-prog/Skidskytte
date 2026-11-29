// Laddar ner åkarbilderna (små miniatyrer, ca 15 kB styck) till data/photos/
// så att sajten visar dem från egen server: snabbare, fungerar utan
// uppkoppling i appen och beror inte på Wikimedias bildserver.
// Fotograf och licens finns kvar i data/photos.json och visas på profilerna.
//
//   node scripts/download-photos.mjs

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';

const UA = 'SkidskytteStats/1.0 (biathlon statistics site)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const data = JSON.parse(readFileSync('data/photos.json', 'utf8'));
mkdirSync('data/photos', { recursive: true });

let fetched = 0, kept = 0, failed = 0, skipped = 0;
const START = Date.now(), BUDGET = Number(process.env.PHOTO_MINUTES || 10) * 60e3;
// Årets åkare först; Wikimedia begränsar takten, så resten tas vid senare körningar.
const current = new Set(Object.keys(JSON.parse(readFileSync('data/season.json', 'utf8')).athletes ?? {}));
const entries = Object.entries(data.photos).sort(([a], [b]) => (current.has(b) ? 1 : 0) - (current.has(a) ? 1 : 0));
let blocked = 0;
for (const [id, p] of entries) {
  p.remote ??= p.src.startsWith('http') ? p.src : p.remote;
  const file = `data/photos/${id}.jpg`;
  // Ny fil bara om bilden bytts ut (annan källadress) eller saknas.
  if (existsSync(file) && p.localFrom === p.remote) { p.src = file; kept++; continue; }
  if (Date.now() - START > BUDGET) { p.src = p.remote; skipped++; continue; } // fortsätter nästa gång
  try {
    let res;
    for (let attempt = 1; attempt <= 3; attempt++) {
      res = await fetch(p.remote, { headers: { 'User-Agent': UA } });
      if (res.ok || res.status === 404) break;
      await sleep((Number(res.headers.get('retry-after')) || 20) * 1000);
    }
    if (res.status === 429 && ++blocked >= 5) { p.src = p.remote; skipped++; continue; } // vänta till nästa körning
    if (!res.ok) throw new Error(`${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    p.src = file;
    p.localFrom = p.remote;
    fetched++;
    blocked = 0;
    await sleep(1200); // lugn takt för att inte bli spärrad
  } catch (e) {
    console.warn(`${id}: ${e.message}`);
    p.src = p.remote; // visa från Wikimedia tills nedladdningen lyckas
    failed++;
  }
}
// Ta bort bilder för åkare som inte längre finns i listan.
for (const f of readdirSync('data/photos')) if (!data.photos[f.replace(/\.jpg$/, '')]) unlinkSync(`data/photos/${f}`);
writeFileSync('data/photos.json', JSON.stringify(data));
console.log(`Bilder: ${fetched} nedladdade, ${kept} oförändrade, ${failed} misslyckades, ${skipped} väntar till nästa körning.`);
