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

import { readFileSync } from 'node:fs';
import { STAGES, parseTime, parseShootings, pointsFor, round1, writeSeason } from './lib/common.mjs';

function currentSeason(d = new Date()) {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 6 ? y : y - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}
const SEASON = process.argv.slice(2).find((x) => !x.startsWith('--')) || process.env.WIKI_SEASON || currentSeason();
const UA = 'SkidskytteStats/1.0 (biathlon statistics; hourly during season)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Hämtar råa wikitexten (action=raw har generösare gränser än API:t).
async function wikitext(page) {
  const url = `https://de.wikipedia.org/w/index.php?${new URLSearchParams({ title: page.replace(/ /g, '_'), action: 'raw' })}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.status === 404) return null; // sidan finns inte
    if (res.ok) return res.text();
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
    if (start) race.start = `${race.date}T${start[2].padStart(2, '0')}:${start[3]}`;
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

// ---------- Stafetter ----------
// Kategorier: M = herrstafett, W = damstafett, MX = mixedstafett, SMX = singelmixed.
const RELAY_TITLE = { M: 'Stafett', W: 'Stafett', MX: 'Mixedstafett', SMX: 'Singelmixed' };
const relayCat = (label, gender) => (/Single-Mixed/i.test(label) ? 'SMX' : /Mixed/i.test(label) ? 'MX' : /^Staffel/.test(label) ? gender : null);
// [[Artikel (Biathlet)|Visningsnamn]] -> "Artikel"
const linkNames = (s) => [...String(s).matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1].replace(/\s*\([^)]*\)\s*$/, '').trim());

function parseRelayCalendar(text, gender) {
  const relays = [];
  text.split('{| {{Wettkampfergebnis').slice(1).forEach((block) => {
    const titel = block.slice(0, block.indexOf('\n'));
    const loc = flagTemplate(titel.replace(/\[\[[^\]]*\]\]/g, '')) ?? { name: '?', nat: '' };
    const article = titel.match(/\[\[(Biathlon-Weltcup in [^|\]]+)/)?.[1] ?? null;
    const eventNo = titel.match(/(\d+)\. Weltcup/)?.[1];
    let date = null;
    for (const r of rowsOf(block.slice(0, block.indexOf('\n|}')))) {
      const cells = r.filter((l) => l.startsWith('|')).map((l) => l.slice(1).trim());
      if (!cells.length) continue;
      let i = 0;
      const d = parseDate(cells[0]);
      if (d) { date = d; i = 1; }
      const label = (cells[i] ?? '').replace(/<br\s*\/?>/g, ' ');
      const cat = relayCat(label, gender);
      if (!cat || !date) continue;
      const km = label.match(/\(([^)]*km[^)]*)\)/)?.[1] ?? '';
      relays.push({
        id: `WC${SEASON.replace('/', '')}-${String(eventNo ?? 0).padStart(2, '0')}-${cat}-RL-${date}`,
        eventId: `WC${SEASON.replace('/', '')}-${String(eventNo ?? 0).padStart(2, '0')}`,
        article, date, start: null, location: loc.name, nat: loc.nat, category: cat,
        title: RELAY_TITLE[cat], order: label.match(/\((W-M|M-W)\)/)?.[1] ?? null, km: km.replace(/\s+/g, ' '), results: [],
        // Pallen ur kalendern: {{Staffel|{{SWE}}|[[Åkare]]|[[Åkare]]}}
        podium: cells.slice(i + 1, i + 4).map((c, k) => ({ rank: k + 1, nat: c.match(/\{\{([A-Z]{3})\}\}/)?.[1], names: linkNames(c) })).filter((p) => p.nat),
      });
    }
  });
  return relays;
}

// "0+1 0+3 <br /> 0+0 0+1" (en rad per åkare, "/" skiljer sträckor i singelmixed)
// -> [[{pen,spare},...], ...] skjutningar per åkare
function parseRelayShooting(s) {
  return String(s).split(/<br\s*\/?>/).map((line) => line.trim()).filter(Boolean).map((line) =>
    line.split(/[\s/]+/).filter((x) => /^\d+\+\d+$/.test(x)).map((x) => { const [pen, spare] = x.split('+').map(Number); return { pen, spare }; }));
}

function parseRelayArticle(text, relays, athletes) {
  for (const relay of relays) {
    const sub = relay.category === 'SMX' ? section(section(text, /^(===)\s*Mixed\s*===\s*$/m), /^(====)\s*Single-Mixed-Staffel\s*====\s*$/m)
      : relay.category === 'MX' ? section(section(text, /^(===)\s*Mixed\s*===\s*$/m), /^(====)\s*Mixed-?[Ss]taffel\s*====\s*$/m)
        : section(section(text, /^(===)\s*Staffel\s*===\s*$/m), new RegExp(`^(====)\\s*${relay.category === 'M' ? 'Männer' : 'Frauen'}\\s*====\\s*$`, 'm'));
    if (!sub) continue;
    const start = sub.match(/Start:[^,]*,\s*(\d{1,2}\.\s*\S+\s+\d{4}),\s*(\d{1,2}):(\d{2})/);
    // Klockslaget från artikeln, datumet från kalendern (artiklarna har ibland fel datum).
    if (start) relay.start = `${relay.date}T${start[2].padStart(2, '0')}:${start[3]}`;
    const table = sub.slice(sub.indexOf('{|'), sub.indexOf('\n|}'));
    let winner = null;
    relay.results = [];
    for (const r of rowsOf(table)) {
      const cells = r.filter((l) => l.startsWith('|') && !l.startsWith('|}')).map((l) => l.slice(1));
      if (cells.length < 5) continue;
      const nat = cells[1].match(/\{\{([A-Z]{3})\}\}/)?.[1];
      const names = linkNames(cells[2]);
      if (!nat || !names.length) continue;
      const pl = cellText(cells[0]);
      const rank = /^\d+$/.test(pl) ? Number(pl) : null;
      const t = cellText(cells[3]).replace(/\s*(min|h)$/, '');
      let total = null, behind = null;
      if (rank === 1) { winner = parseTime(t); total = winner; behind = 0; }
      else if (t.startsWith('+')) { behind = parseTime(t); total = winner != null ? winner + behind : null; }
      const shooting = parseRelayShooting(cells[4].slice(cells[4].lastIndexOf('|') + 1));
      const team = names.map((n, i) => {
        const id = slug(n);
        const g = relay.category === 'M' || relay.category === 'W' ? relay.category : null;
        athletes[id] ??= { name: n, nat: NAT[nat] ?? nat, gender: g };
        return { a: id, stages: shooting[i] ?? [] };
      });
      relay.results.push({ rank, irm: rank ? null : pl || null, nat: NAT[nat] ?? nat, total: round1(total), behind: round1(behind), pts: rank ? pointsFor(rank) : 0, team });
    }
  }
}
export { parseRelayArticle };

async function fetchRelays(text, athletes) {
  const relays = [];
  for (const [gender, heading] of [['M', 'Männer'], ['W', 'Frauen'], [null, 'Mixed']]) {
    const sec = section(text, new RegExp(`^(==)\\s*${heading}\\s*==\\s*$`, 'm'));
    relays.push(...parseRelayCalendar(section(sec, /^(===)\s*Resultate und Kalender\s*===\s*$/m), gender));
  }
  const byArticle = new Map();
  for (const r of relays) if (r.article) { if (!byArticle.has(r.article)) byArticle.set(r.article, []); byArticle.get(r.article).push(r); }
  for (const [article, list] of byArticle) {
    await sleep(1000);
    const t = await wikitext(article);
    if (t) parseRelayArticle(t, list, athletes);
  }
  for (const r of relays) {
    if (!r.results.length && r.podium.length) {
      // Artikeln saknar ännu fullständiga resultat: använd pallen från kalendern.
      r.results = r.podium.map((p) => ({
        rank: p.rank, irm: null, nat: NAT[p.nat] ?? p.nat, total: null, behind: null, pts: pointsFor(p.rank),
        team: p.names.map((n) => { const id = slug(n); athletes[id] ??= { name: n, nat: NAT[p.nat] ?? p.nat, gender: r.category === 'M' || r.category === 'W' ? r.category : null }; return { a: id, stages: [] }; }),
      }));
      r.partial = true;
    }
    r.status = r.results.some((x) => x.rank) ? 'done' : 'scheduled';
    delete r.article; delete r.podium;
  }
  relays.sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
  return relays;
}

async function main() {
  console.log(`Hämtar världscupen ${SEASON} från de.wikipedia.org`);
  const text = await wikitext(`Biathlon-Weltcup ${SEASON}`);
  if (!text) throw new Error(`Hittade ingen artikel för säsongen ${SEASON}`);

  // --relays-only: lägg bara till stafetter i befintlig fil (används när individuella lopp kommer från IBU).
  if (process.argv.includes('--relays-only')) {
    const cur = JSON.parse(readFileSync('data/season.json', 'utf8'));
    cur.relays = await fetchRelays(text, cur.athletes);
    await writeSeason('data/season.json', cur);
    console.log(`Stafetter: ${cur.relays.filter((r) => r.status === 'done').length} avgjorda av ${cur.relays.length}.`);
    return;
  }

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
  const relays = await fetchRelays(text, athletes);
  // Namnlista med rätt stavning, som IBU-hämtaren använder för att översätta "OEBERG Elvira".
  // Slå ihop med befintlig lista (så att namn från tidigare säsonger finns kvar).
  const merged = new Map();
  try { for (const n of JSON.parse(readFileSync('data/names.json', 'utf8'))) merged.set(`${n.nat}|${n.name}`, n); } catch { /* ingen lista än */ }
  for (const { name, nat } of Object.values(athletes)) merged.set(`${nat}|${name}`, { name, nat });
  const names = [...merged.values()].sort((x, y) => x.name.localeCompare(y.name));
  await writeSeason('data/names.json', names);
  if (process.argv.includes('--names-only')) { console.log(`Namnlista: ${names.length} åkare.`); return; }
  await writeSeason('data/season.json', {
    season: SEASON, seasonId: SEASON.replace('/', ''), source: 'wikipedia', updated: new Date().toISOString(),
    coverage: { analysis: false, notes }, athletes, races: all, relays,
  });
  const doneRaces = all.filter((r) => r.status === 'done');
  console.log(`Klart: ${doneRaces.length} avgjorda lopp av ${all.length}. ${Object.keys(athletes).length} åkare.`);
  console.log(`Stafetter: ${relays.filter((r) => r.status === 'done').length} avgjorda av ${relays.length}.`);
  for (const r of relays.filter((x) => x.status === 'done')) console.log(`  ${r.date} ${r.category} ${r.location}: ${r.results.length} lag, vinnare ${r.results[0]?.nat}`);
  for (const r of doneRaces) console.log(`  ${r.date} ${r.gender} ${r.discipline} ${r.location}: ${r.results.length} resultat, vinnare ${athletes[r.results[0].a]?.name}`);
}

if (!process.env.NO_MAIN) main().catch((e) => { console.error(e.message); process.exit(1); });
