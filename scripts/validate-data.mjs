// Kontrollerar att datafilerna är hela och rimliga innan de publiceras.
// Avslutar med felkod om något är fel; skriver varningar för sådant som
// tyder på att uppdateringen har stannat.
//
//   node scripts/validate-data.mjs

import { readFileSync, existsSync } from 'node:fs';

const errors = [], warnings = [];
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { errors.push(`${f}: kan inte läsas (${e.message})`); return null; } };

function checkSeason(file, current) {
  const s = read(file);
  if (!s) return;
  if (!s.season || !s.seasonId) errors.push(`${file}: saknar säsong`);
  if (!Array.isArray(s.races) || !s.races.length) errors.push(`${file}: inga lopp`);
  const ids = new Set(Object.keys(s.athletes ?? {}));
  const all = [...(s.races ?? []), ...(s.relays ?? []), ...(s.champ?.races ?? []), ...(s.champ?.relays ?? [])];
  const seen = new Set();
  for (const r of all) {
    if (seen.has(r.id)) errors.push(`${file}: dubblett ${r.id}`);
    seen.add(r.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '')) errors.push(`${file}: ${r.id} har ogiltigt datum`);
    if (r.status === 'done' && !r.results?.length) errors.push(`${file}: ${r.id} är klart men saknar resultat`);
    for (const x of r.results ?? []) {
      for (const a of x.team ? x.team.map((t) => t.a) : [x.a]) if (!ids.has(a)) errors.push(`${file}: ${r.id} har okänd åkare ${a}`);
    }
    if (!r.category && r.status === 'done') {
      const ranks = r.results.map((x) => x.rank).filter(Boolean);
      if (!ranks.includes(1)) errors.push(`${file}: ${r.id} saknar segrare`);
    }
    // Lopp som borde vara klara sedan länge men inte är det.
    const t = Date.parse(`${r.start ?? r.date}Z`);
    if (current && t && Date.now() - t > 8 * 3600e3 && r.status !== 'done') warnings.push(`${r.id} (${r.location}, ${r.date}) borde vara avgjort men saknar resultat`);
  }
  if (current && Date.now() - Date.parse(s.updated) > 36 * 3600e3) warnings.push(`season.json uppdaterades senast ${s.updated}`);
  for (const id of ids) if (!s.athletes[id]?.name) errors.push(`${file}: åkare ${id} saknar namn`);
}

checkSeason('data/season.json', true);
if (existsSync('data/seasons.json')) for (const e of read('data/seasons.json') ?? []) if (!e.current) checkSeason(e.file, false);
for (const f of ['data/news.json', 'data/photos.json', 'data/names.json']) if (existsSync(f)) read(f);

for (const w of warnings.slice(0, 20)) console.log(`::warning::${w}`);
if (errors.length) {
  for (const e of errors.slice(0, 50)) console.log(`::error::${e}`);
  console.log(`${errors.length} fel i datan.`);
  process.exit(1);
}
console.log(`Datan ser bra ut (${warnings.length} varningar).`);
