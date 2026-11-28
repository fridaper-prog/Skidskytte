// Hämtar världscupen (högsta serien) från tyska Wikipedia och skriver
// data/season.json. Används när ingen IBU-nyckel finns.
//
// Källor:
//  - "Biathlon-Weltcup <säsong>": kalender, placeringar för alla herrar
//    (tabellen "Ergebnisse Athleten") och topp 10 i världscupen.
//  - "Biathlon-Weltcup in <ort> <säsong>": resultat per lopp med tid och
//    skytte (topp 10 och ett urval övriga).
// Åktid, vallentid och skjuttid finns inte på Wikipedia; de kräver IBU-data.
//
//   node scripts/fetch-wikipedia.mjs [säsong, t.ex. 2026/27]

import { writeFileSync } from 'node:fs';
import { STAGES, parseTime, parseShootings, pointsFor, round1 } from './lib/common.mjs';

function currentSeason(d = new Date()) {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 6 ? y : y - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}
const SEASON = process.argv[2] || process.env.WIKI_SEASON || currentSeason();
const API = 'https://de.wikipedia.org/w/api.php';
const UA = 'SkidskytteStats/1.0 (biathlon statistics; hourly during season)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wikitext(page) {
  const url = `${API}?${new URLSearchParams({ action: 'parse', page, prop: 'wikitext', format: 'json', formatversion: '2', redirects: '1' })}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
    const text = await res.text();
    if (res.ok && text.startsWith('{')) {
      const data = JSON.parse(text);
      if (data.error) return null; // sidan finns inte
      return data.parse.wikitext;
    }
    if (attempt >= 4) throw new Error(`Wikipedia svarade ${res.status} för ${page}`);
    await sleep(3000 * attempt);
  }
}

// Wikipedias landskoder (ISO) -> IOC-koder som används inom skidskytte.
const NAT = { DEU: 'GER', CHE: 'SUI', SVN: 'SLO', LVA: 'LAT', BGR: 'BUL', NLD: 'NED', DNK: 'DEN', HRV: 'CRO', GRC: 'GRE', PRT: 'POR', MNG: 'MGL' };
const DISC = { Einzel: 'IN', Kurzeinzel: 'SI', Sprint: 'SP', Verfolgung: 'PU', Massenstart: 'MS' };
const MONTHS = { Januar: 1, Februar: 2, März: 3, April: 4, Mai: 5, Juni: 6, Juli: 7, August: 8, September: 9, Oktober: 10, November: 11, Dezember: 12 };

// {{NOR|Ziel=Sturla Holm Lægreid}} | {{ITA|Rasen-Antholz|Antholz}} | {{SWE|Hanna Öberg}}
function flagTemplate(s) {
  const all = [...String(s).matchAll(/\{\{([A-Z0-9]{2,5})\|([^{}]+)\}\}/g)];
  const m = all.at(-1);
  if (!m) return null;
  const parts = m[2].split('|').map((p) => p.trim());
  const ziel = parts.find((p) => p.startsWith('Ziel='));
  const name = ziel ? ziel.slice(5) : parts.at(-1);
  return { nat: NAT[m[1]] ?? m[1], name: name.replace(/\[\[|\]\]/g, '').trim() };
}
const slug = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ø/gi, 'o').replace(/æ/gi, 'ae').replace(/ß/g, 'ss')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function parseDate(s) {
  const m = String(s).match(/(\d{1,2})\.\s*([A-Za-zä]+)\s+(\d{4})/);
  return m ? `${m[3]}-${String(MONTHS[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}
const cellText = (c) => {
  let s = c.replace(/^\|/, '').replace(/\{\{0(\|0*)?\}\}/g, '').replace(/'''/g, '');
  const ath = s.match(/AthAbbr\|([A-Z]+)/);
  if (ath) return ath[1];
  if (!/\{\{/.test(s) && s.includes('|')) s = s.slice(s.lastIndexOf('|') + 1);
  return s.trim();
};
function section(text, re) {
  const m = text.match(re);
  if (!m) return '';
  const level = m[1].length;
  const rest = text.slice(m.index + m[0].length);
  const end = rest.search(new RegExp(`^={2,${level}}[^=]`, 'm'));
  return end < 0 ? rest : rest.slice(0, end);
}
const rowsOf = (table) => table.split(/\n\|-[^\n]*\n/).slice(1).map((r) => r.split('\n'));

// --- Kalender ur säsongsartikeln ---
function parseCalendar(text, gender) {
  const races = [];
  const blocks = text.split('{| {{Wettkampfergebnis').slice(1);
  blocks.forEach((block, ei) => {
    const titel = block.slice(0, block.indexOf('\n'));
    const loc = flagTemplate(titel.replace(/\[\[[^\]]*\]\]/g, '')) ?? { name: '?', nat: '' };
    const article = titel.match(/\[\[(Biathlon-Weltcup in [^|\]]+)/)?.[1] ?? null;
    const body = block.slice(0, block.indexOf('\n|}'));
    for (const r of rowsOf(body)) {
      const cells = r.filter((l) => l.startsWith('|')).map((l) => l.slice(1).trim());
      if (cells.length < 2) continue;
      const dm = cells[1].match(/^(\w+)\s*\(([\d,]+)\s*km\)/);
      if (!dm || !DISC[dm[1]]) continue; // stafetter hoppas över
      const disc = DISC[dm[1]];
      const date = parseDate(cells[0]);
      races.push({
        id: `WC${SEASON.replace('/', '')}-${String(ei + 1).padStart(2, '0')}-${gender}-${disc}-${date}`,
        eventId: `WC${SEASON.replace('/', '')}-${String(ei + 1).padStart(2, '0')}`,
        eventIndex: ei, article, date, start: null, location: loc.name, nat: loc.nat,
        gender, discipline: disc, km: Number(dm[2].replace(',', '.')), stages: STAGES[disc], results: [],
      });
    }
  });
  return races;
}

// --- "Ergebnisse Athleten": placering för varje åkare i varje lopp ---
function parseAthleteTable(text, races, athletes, gender) {
  const t = section(text, /^(====)\s*Ergebnisse Athlet\w*\s*====\s*$/m);
  if (!t) return false;
  const rows = rowsOf(t.slice(0, t.indexOf('\n|}')));
  for (const r of rows) {
    if (!r[0]?.startsWith('!')) continue;
    const cells = r.slice(1).filter((l) => l.startsWith('|'));
    const who = flagTemplate(cells[0]);
    if (!who) continue;
    const id = slug(who.name);
    athletes[id] = { name: who.name, nat: who.nat, gender };
    const raceCells = cells.slice(1, 1 + races.length);
    raceCells.forEach((c, i) => {
      const v = cellText(c);
      if (!v || v === '—' || v === '-') return;
      const rank = /^\d+$/.test(v) ? Number(v) : null;
      races[i].results.push({ a: id, rank, irm: rank ? null : v, pts: rank ? pointsFor(rank) : 0 });
    });
  }
  return true;
}

// --- Topp 10 i världscupen (används för damer om tabellen ovan saknas) ---
function parseTop10(text) {
  const t = section(text, /^(===)\s*Weltcupwertungen\s*===\s*$/m);
  const first = t.slice(t.indexOf('{| class="wikitable"'));
  const rows = [];
  for (const line of first.slice(0, first.indexOf('\n|}')).split('\n')) {
    if (!line.startsWith('|') || !line.includes('||')) continue;
    const parts = line.slice(1).split('||').map((x) => x.trim());
    const who = flagTemplate(parts[1]);
    if (who) rows.push({ name: who.name, nat: who.nat, pts: Number(parts[2]) || 0 });
  }
  return rows;
}

// --- Resultat per lopp ur ortsartikeln ---
function parseEventArticle(text, eventRaces, athletes) {
  for (const race of eventRaces) {
    const discName = Object.entries(DISC).find(([, v]) => v === race.discipline)[0];
    const disc = section(text, new RegExp(`^(===)\\s*${discName}\\s*===\\s*$`, 'm'));
    const g = section(disc, new RegExp(`^(====)\\s*${race.gender === 'M' ? 'Männer' : 'Frauen'}\\s*====\\s*$`, 'm'));
    if (!g) continue;
    const start = g.match(/Start:[^,]*,\s*(\d{1,2}\.\s*\S+\s+\d{4}),\s*(\d{1,2}):(\d{2})/);
    if (start) race.start = `${parseDate(start[1])}T${start[2].padStart(2, '0')}:${start[3]}`;
    const table = g.slice(g.indexOf('{|'), g.indexOf('\n|}'));
    let winnerTime = null;
    for (const r of rowsOf(table)) {
      const cells = r.filter((l) => l.startsWith('|') && !l.startsWith('|}')).map((l) => l.slice(1));
      if (cells.length < 4 || /colspan/.test(cells[0])) continue;
      const who = flagTemplate(cells[1]);
      if (!who) continue;
      const id = slug(who.name);
      athletes[id] ??= { name: who.name, nat: who.nat, gender: race.gender };
      const pl = cellText(cells[0]);
      const rank = /^\d+$/.test(pl) ? Number(pl) : null;
      const timeStr = cellText(cells[2]).replace(/\s*min$/, '');
      let total = null, behind = null;
      if (rank === 1) { winnerTime = parseTime(timeStr); total = winnerTime; behind = 0; }
      else if (timeStr.startsWith('+')) { behind = parseTime(timeStr); total = winnerTime != null ? winnerTime + behind : null; }
      const misses = parseShootings(cellText(cells[3]));
      let res = race.results.find((x) => x.a === id);
      if (!res) { res = { a: id, rank, irm: rank ? null : pl || null, pts: rank ? pointsFor(rank) : 0 }; race.results.push(res); }
      Object.assign(res, {
        total: round1(total), behind: round1(behind),
        misses: misses.length === race.stages.length ? misses : undefined,
      });
    }
  }
}

async function main() {
  console.log(`Hämtar världscupen ${SEASON} från de.wikipedia.org`);
  const text = await wikitext(`Biathlon-Weltcup ${SEASON}`);
  if (!text) throw new Error(`Hittade ingen artikel för säsongen ${SEASON}`);
  const athletes = {};
  const all = [];
  const notes = [];
  for (const [gender, heading] of [['M', 'Männer'], ['W', 'Frauen']]) {
    const sec = section(text, new RegExp(`^(==)\\s*${heading}\\s*==\\s*$`, 'm'));
    const races = parseCalendar(section(sec, /^(===)\s*Resultate und Kalender\s*===\s*$/m), gender);
    const full = parseAthleteTable(sec, races, athletes, gender);
    if (!full) {
      notes.push(`${gender === 'M' ? 'Herrar' : 'Damer'}: Wikipedia listar topp 10 och ett urval per lopp, inte hela fältet.`);
      // Spara topp 10 i världscupen för kontroll mot våra summerade poäng.
      for (const r of parseTop10(sec)) athletes[slug(r.name)] ??= { name: r.name, nat: r.nat, gender };
    }
    all.push(...races);
  }

  // Ortsartiklar, en i taget med paus (Wikipedias riktlinjer för API-anrop).
  const byArticle = new Map();
  for (const r of all) if (r.article) { if (!byArticle.has(r.article)) byArticle.set(r.article, []); byArticle.get(r.article).push(r); }
  for (const [article, races] of byArticle) {
    await sleep(1500);
    console.log(`  ${article}`);
    const t = await wikitext(article);
    if (t) parseEventArticle(t, races, athletes);
  }

  for (const r of all) {
    r.results.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    r.status = r.results.some((x) => x.rank) ? 'done' : 'scheduled';
    delete r.article; delete r.eventIndex;
  }
  all.sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
  writeFileSync('data/season.json', JSON.stringify({
    season: SEASON, seasonId: SEASON.replace('/', ''), source: 'wikipedia', updated: new Date().toISOString(),
    coverage: { analysis: false, notes }, athletes, races: all,
  }));
  const doneRaces = all.filter((r) => r.status === 'done');
  console.log(`Klart: ${doneRaces.length} avgjorda lopp av ${all.length}. ${Object.keys(athletes).length} åkare.`);
  for (const r of doneRaces) console.log(`  ${r.date} ${r.gender} ${r.discipline} ${r.location}: ${r.results.length} resultat, vinnare ${athletes[r.results[0].a]?.name}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
