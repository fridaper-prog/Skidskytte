// Skriver data/seasons.json: lista över säsonger som sajten kan visa.
//   node scripts/seasons-index.mjs

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { writeSeason } from './lib/common.mjs';

const list = [];
if (existsSync('data/season.json')) {
  const s = JSON.parse(readFileSync('data/season.json', 'utf8'));
  list.push({ id: s.seasonId, label: s.season, file: 'data/season.json', current: true });
}
if (existsSync('data/seasons')) {
  for (const f of readdirSync('data/seasons').filter((x) => /^\d{4}\.json$/.test(x)).sort().reverse()) {
    const s = JSON.parse(readFileSync(`data/seasons/${f}`, 'utf8'));
    if (!list.some((x) => x.id === s.seasonId)) list.push({ id: s.seasonId, label: s.season, file: `data/seasons/${f}` });
  }
}
await writeSeason('data/seasons.json', list);
console.log(list.map((x) => x.label).join(', '));
