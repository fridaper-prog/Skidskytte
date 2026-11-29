// Hämtar världscupen från IBU:s resultat-API och skriver data/season.json.
//
// Standardadressen är bw.biathlonresults.com, som IBU:s egen sajt
// biathlonworld.com använder och som svarar utan nyckel. Inget av detta är
// ett officiellt, dokumenterat API: IBU kan ändra eller stänga det.
//
//   IBU_API_BASE     Bas-URL (standard: https://bw.biathlonresults.com/modules/sportapi/api)
//   IBU_API_KEY      (valfritt) skickas i huvudet "apikey"
//   IBU_API_HEADERS  (valfritt) JSON med fler HTTP-huvuden
//   IBU_SEASON       Säsongs-id, t.ex. 2627 (standard: innevarande säsong)
//
//   node scripts/fetch-ibu.mjs

import { readFileSync, existsSync } from 'node:fs';
import { STAGES, parseTime, parseShootings, pointsFor, round1, writeSeason } from './lib/common.mjs';

const BASE = (process.env.IBU_API_BASE || 'https://bw.biathlonresults.com/modules/sportapi/api').replace(/\/$/, '');
let HEADERS = {};
try { HEADERS = JSON.parse(process.env.IBU_API_HEADERS || '{}'); } catch { throw new Error('IBU_API_HEADERS är inte giltig JSON'); }
if (process.env.IBU_API_KEY) HEADERS.apikey = process.env.IBU_API_KEY.trim();

// Nivå 1 = världscupen (2 = IBU-cupen, 3 = juniorcupen). Världscupens event-id
// innehåller "WRLCP", t.ex. BT2627SWRLCP01. VM (WRLCH) räknas inte i världscupen.
const WORLD_CUP_LEVEL = 1;
const isWorldCup = (ev) => /WRLCP/.test(ev.EventId ?? '');

function currentSeasonId(d = new Date()) {
  const y = d.getUTCFullYear() % 100;
  const start = d.getUTCMonth() >= 6 ? y : y - 1; // säsongen byts i juli
  return `${String(start).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`;
}
const SEASON = process.env.IBU_SEASON || currentSeasonId();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, params) {
  const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'SkidskytteStats/1.0', ...HEADERS } });
    if (res.ok) return res.json();
    if (res.status === 401 || res.status === 403) throw new Error(`IBU-API:t nekade åtkomst (${res.status}) på ${BASE}`);
    if (attempt >= 3) throw new Error(`${res.status} från ${url}`);
    await sleep(1500 * attempt);
  }
}

// IBU skriver orter och namn med ASCII ("Oestersund", "OEBERG Elvira").
const PLACES = { Oestersund: 'Östersund', 'Nove Mesto na Morave': 'Nové Město na Moravě', 'Le Grand Bornand': 'Le Grand-Bornand', Otepaa: 'Otepää', 'Oslo Holmenkollen': 'Oslo' };
const norm = (s) => String(s).toLowerCase()
  .replace(/[öø]/g, 'oe').replace(/[äæ]/g, 'ae').replace(/ü/g, 'ue').replace(/å/g, 'aa').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
// Enklare variant: bara accenter bort (IBU skriver ibland ä som a).
const plain = (s) => String(s).toLowerCase().replace(/[øœ]/g, 'o').replace(/æ/g, 'ae').replace(/ł/g, 'l').replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// Riktiga stavningar från Wikipedia (data/names.json skrivs av fetch-wikipedia.mjs).
function nameResolver() {
  const byFull = new Map(), byShort = new Map();
  if (existsSync('data/names.json')) {
    for (const { name, nat } of JSON.parse(readFileSync('data/names.json', 'utf8'))) {
      const parts = name.split(/\s+/);
      byFull.set(`${nat}|${norm(name)}`, name);
      // Efternamn + första förnamn, för när IBU har med mellannamn ("BOTN Johan-Olav Smoerdal").
      byShort.set(`${nat}|${norm(parts.at(-1))}|${norm(parts[0])}`, name);
      // IBU translittererar ibland å som "a" i stället för "aa".
      byFull.set(`${nat}|${norm(name.replace(/å/g, 'a').replace(/Å/g, 'A'))}`, name);
      byFull.set(`${nat}|~${plain(name)}`, name);
    }
  }
  return (r) => {
    const family = r.FamilyName ?? r.Name?.split(' ')[0] ?? '';
    const given = r.GivenName ?? r.Name?.split(' ').slice(1).join(' ') ?? '';
    const nat = r.Nat;
    const tries = [
      `${nat}|${norm(`${given} ${family}`)}`,
      `${nat}|${norm(given.replace(/aa/gi, 'a'))}${norm(family.replace(/aa/gi, 'a'))}`,
      `${nat}|~${plain(`${given} ${family}`)}`,
    ];
    for (const k of tries) if (byFull.has(k)) return byFull.get(k);
    const short = byShort.get(`${nat}|${norm(family.split(/\s+/).at(-1))}|${norm(given.split(/\s+/)[0])}`);
    return short ?? `${titleCase(given)} ${titleCase(family)}`.trim();
  };
}

async function analytic(raceId, typeId) {
  try {
    const data = await api('AnalyticResults', { RaceId: raceId, TypeId: typeId });
    return new Map((data.Results ?? []).map((r) => [r.IBUId, parseTime(r.TotalTime ?? r.Result)]));
  } catch (e) {
    console.warn(`  (ingen ${typeId} för ${raceId}: ${e.message})`);
    return new Map();
  }
}

// "0+1 0+4" -> [{pen:0,spare:1},{pen:0,spare:4}]
const relayStages = (s) => String(s ?? '').split(/\s+/).filter((x) => /^\d+\+\d+$/.test(x)).map((x) => { const [pen, spare] = x.split('+').map(Number); return { pen, spare }; });

async function main() {
  console.log(`Hämtar världscupen ${SEASON} från ${BASE}`);
  const prev = existsSync('data/season.json') ? JSON.parse(readFileSync('data/season.json', 'utf8')) : null;
  const same = prev?.source === 'ibu' && prev.seasonId === SEASON;
  const prevRaces = new Map((same ? [...prev.races, ...(prev.relays ?? [])] : []).map((r) => [r.id, r]));
  const resolve = nameResolver();

  const events = (await api('Events', { SeasonId: SEASON, Level: WORLD_CUP_LEVEL })).filter(isWorldCup);
  console.log(`${events.length} världscuptävlingar: ${events.map((e) => e.ShortDescription).join(', ')}`);
  const athletes = { ...(same ? prev.athletes : {}) };
  const races = [], relays = [];
  const person = (r, gender) => {
    athletes[r.IBUId] = { name: resolve(r), nat: r.Nat, gender: gender ?? athletes[r.IBUId]?.gender ?? null, ibu: [r.FamilyName, r.GivenName] };
    return r.IBUId;
  };

  for (const ev of events) {
    await sleep(300);
    const comps = await api('Competitions', { EventId: ev.EventId });
    const location = PLACES[ev.ShortDescription] ?? ev.ShortDescription;
    for (const c of comps) {
      const disc = c.DisciplineId;
      const relay = disc === 'RL' || disc === 'SR';
      const gender = c.catId === 'SM' ? 'M' : c.catId === 'SW' ? 'W' : null;
      if (!relay && (!gender || !STAGES[disc])) continue;
      const base = {
        id: c.RaceId, eventId: ev.EventId, date: (c.StartTime || ev.StartDate || '').slice(0, 10),
        start: c.StartTime ? c.StartTime.slice(0, 16) : null, location, nat: ev.Nat ?? null,
      };
      const finished = c.StatusId === 11 || /final|official/i.test(c.StatusText ?? '');
      const cached = prevRaces.get(c.RaceId);
      const list = relay ? relays : races;
      if (cached?.status === 'done' && cached.official) { list.push(cached); continue; }

      if (relay) {
        const category = c.catId === 'MX' ? (disc === 'SR' ? 'SMX' : 'MX') : gender;
        const r0 = { ...base, category, km: String(c.km ?? '').replace('x', ' × ').replace('.', ',') + (c.km ? ' km' : ''), order: (c.Description ?? '').match(/\((W\+M|M\+W)\)/)?.[1]?.replace('+', '-') ?? null, results: [] };
        if (!finished && !c.IsLive) { relays.push({ ...r0, status: 'scheduled' }); continue; }
        console.log(`  ${c.RaceId} ${c.Description}`);
        await sleep(300);
        const res = await api('Results', { RaceId: c.RaceId });
        const rows = res.Results ?? [];
        for (const t of rows.filter((x) => x.IsTeam)) {
          const legs = rows.filter((x) => !x.IsTeam && x.ResultOrder === t.ResultOrder && x.Nat === t.Nat).sort((a, b) => a.Leg - b.Leg);
          let prevTime = 0;
          const rank = Number.parseInt(t.Rank, 10);
          const ok = !t.IRM && Number.isFinite(rank);
          r0.results.push({
            rank: ok ? rank : null, irm: t.IRM || null, nat: t.Nat,
            total: round1(parseTime(t.TotalTime)), behind: ok ? round1(parseTime(t.Behind) ?? 0) : null,
            pts: t.WC ? Number(t.WC) : ok ? pointsFor(rank) : 0,
            team: legs.map((l) => {
              const cum = parseTime(l.TotalTime);
              const leg = { a: person(l, category === 'M' || category === 'W' ? category : null), stages: relayStages(l.Shootings), time: cum != null ? round1(cum - prevTime) : null, legRank: Number(l.LegRank) || null };
              if (cum != null) prevTime = cum;
              return leg;
            }),
          });
        }
        relays.push({ ...r0, status: res.IsResult === false || c.IsLive ? 'live' : 'done', official: c.StatusId === 11 });
        continue;
      }

      const r0 = { ...base, gender, discipline: disc, km: Number(c.km) || null, stages: STAGES[disc], results: [] };
      if (!finished && !c.IsLive) { races.push({ ...r0, status: 'scheduled' }); continue; }
      console.log(`  ${c.RaceId} ${c.Description}`);
      await sleep(300);
      const res = await api('Results', { RaceId: c.RaceId });
      const [course, range, shoot] = c.HasAnalysis ? await Promise.all(['CRST', 'RNGT', 'STTM'].map((t) => analytic(c.RaceId, t))) : [new Map(), new Map(), new Map()];
      r0.results = (res.Results ?? []).filter((r) => !r.IsTeam).map((r) => {
        const rank = Number.parseInt(r.Rank, 10);
        const ok = !r.IRM && Number.isFinite(rank);
        return {
          a: person(r, gender), rank: ok ? rank : null, irm: r.IRM || null, bib: Number(r.Bib) || null,
          total: round1(parseTime(r.TotalTime ?? r.Result)), behind: ok ? round1(parseTime(r.Behind) ?? 0) : null,
          course: round1(course.get(r.IBUId)), range: round1(range.get(r.IBUId)), shoot: round1(shoot.get(r.IBUId)),
          misses: parseShootings(r.Shootings), pts: r.WC ? Number(r.WC) : ok ? pointsFor(rank) : 0,
        };
      });
      races.push({ ...r0, status: res.IsResult === false || c.IsLive ? 'live' : 'done', official: c.StatusId === 11 });
    }
  }

  // Räkna om stavningen för alla (även åkare från sparade lopp) när namnlistan har uppdaterats.
  for (const [id, a] of Object.entries(athletes)) if (a.ibu) a.name = resolve({ FamilyName: a.ibu[0], GivenName: a.ibu[1], Nat: a.nat });
  const byTime = (a, b) => (a.start || a.date).localeCompare(b.start || b.date);
  races.sort(byTime); relays.sort(byTime);
  await writeSeason('data/season.json', {
    season: `20${SEASON.slice(0, 2)}/${SEASON.slice(2)}`, seasonId: SEASON, source: 'ibu',
    updated: new Date().toISOString(), coverage: { analysis: true, notes: [] }, athletes, races, relays,
  });
  console.log(`Klart: ${races.filter((r) => r.status === 'done').length} lopp och ${relays.filter((r) => r.status === 'done').length} stafetter med resultat, ${races.length + relays.length} totalt.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
