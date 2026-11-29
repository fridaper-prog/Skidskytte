// Väder vid starten för varje lopp (temperatur, vind, byar, nederbörd) från
// Open-Meteo: historiskt väder för avgjorda lopp och prognos för kommande.
// Sparas i data/weather.json. Avgjorda lopp hämtas bara en gång.
//
//   node scripts/fetch-weather.mjs

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { writeSeason } from './lib/common.mjs';
import { VENUES } from './lib/venues.mjs';

const OUT = 'data/weather.json';
const UA = 'SkidskytteStats/1.0 (biathlon statistics site)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const weather = { ...prev };
delete weather.updated;

const files = ['data/season.json', ...(existsSync('data/seasons') ? readdirSync('data/seasons').map((f) => `data/seasons/${f}`) : [])];
const races = [];
for (const f of files) {
  const s = JSON.parse(readFileSync(f, 'utf8'));
  for (const r of [...s.races, ...(s.relays ?? []), ...(s.champ?.races ?? []), ...(s.champ?.relays ?? [])]) if (r.start && VENUES[r.location]) races.push(r);
}

const now = Date.now();
const HOURLY = 'temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,snowfall,weather_code';
// Lopp som behöver hämtas: saknas, eller var bara prognos.
const todo = races.filter((r) => {
  const t = Date.parse(`${r.start}Z`);
  if (t - now > 7 * 864e5) return false; // längre fram än prognosen räcker
  return !weather[r.id]?.final;
});
// Gruppera per arena och period så att varje anrop täcker en hel tävlingshelg.
const groups = new Map();
for (const r of todo) {
  const t = Date.parse(`${r.start}Z`);
  const archive = now - t > 6 * 864e5; // arkivet har några dagars eftersläpning
  const key = `${r.location}|${archive ? r.date.slice(0, 7) : 'nu'}`;
  if (!groups.has(key)) groups.set(key, { venue: r.location, archive, races: [] });
  groups.get(key).races.push(r);
}

for (const g of groups.values()) {
  const v = VENUES[g.venue];
  const dates = g.races.map((r) => r.date).sort();
  const params = new URLSearchParams({ latitude: v.lat, longitude: v.lon, hourly: HOURLY, wind_speed_unit: 'ms', timezone: 'UTC' });
  if (g.archive) { params.set('start_date', dates[0]); params.set('end_date', dates.at(-1)); } else { params.set('past_days', '7'); params.set('forecast_days', '8'); }
  const url = `https://${g.archive ? 'archive-api' : 'api'}.open-meteo.com/v1/${g.archive ? 'archive' : 'forecast'}?${params}`;
  let d;
  try {
    let res;
    for (let attempt = 1; attempt <= 3; attempt++) {
      res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.status !== 429) break;
      await sleep(20000 * attempt); // Open-Meteo begränsar antal anrop per minut
    }
    if (!res.ok) throw new Error(`${res.status}`);
    d = await res.json();
  } catch (e) { console.warn(`${g.venue}: ${e.message}`); continue; }
  const idx = new Map(d.hourly.time.map((t, i) => [t, i]));
  for (const r of g.races) {
    const start = new Date(`${r.start}Z`);
    start.setUTCMinutes(0, 0, 0);
    const i = idx.get(start.toISOString().slice(0, 13) + ':00');
    if (i == null) continue;
    const h = d.hourly;
    const span = [i, i + 1].filter((k) => k < h.time.length); // loppet tar runt en timme
    const t = Date.parse(`${r.start}Z`);
    weather[r.id] = {
      t: h.temperature_2m[i], wind: h.wind_speed_10m[i], gust: Math.max(...span.map((k) => h.wind_gusts_10m[k] ?? 0)),
      dir: h.wind_direction_10m[i], precip: span.reduce((a, k) => a + (h.precipitation[k] ?? 0), 0), snow: span.reduce((a, k) => a + (h.snowfall[k] ?? 0), 0),
      code: h.weather_code[i], final: now - t > 3 * 3600e3, // efter loppet räknas mätningen som slutlig
    };
  }
  await sleep(300);
}

await writeSeason(OUT, { ...weather, updated: undefined });
console.log(`Väder för ${Object.keys(weather).length} lopp (${todo.length} hämtade nu).`);
