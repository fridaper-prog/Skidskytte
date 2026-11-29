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
for (const [id, p] of Object.entries(data.photos)) {
  p.remote ??= p.src.startsWith('http') ? p.src : p.remote;
  const file = `data/photos/${id}.jpg`;
  // Ny fil bara om bilden bytts ut (annan källadress) eller saknas.
  if (existsSync(file) && p.localFrom === p.remote) { p.src = file; kept++; continue; }
  if (Date.now() - START > BUDGET) { p.src = p.remote; skipped++; continue; } // fortsätter nästa gång
  try {
    let res;
    for (let attempt = 1; attempt <= 4; attempt++) {
      res = await fetch(p.remote, { headers: { 'User-Agent': UA } });
      if (res.ok || res.status === 404) break;
      await sleep(3000 * attempt);
    }
    if (!res.ok) throw new Error(`${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    p.src = file;
    p.localFrom = p.remote;
    fetched++;
    await sleep(150);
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
