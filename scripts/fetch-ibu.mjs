// Hämtar världscupsdata från IBU:s resultat-API och skriver data/season.json
// i plattformens format.
//
// IBU:s API (biathlonresults.com/modules/sportapi/api) kräver numera
// behörighet. Ange den via miljövariabler (t.ex. som GitHub Secrets):
//
//   IBU_API_BASE     Bas-URL (standard: https://biathlonresults.com/modules/sportapi/api)
//   IBU_API_KEY      API-nyckeln som skickas i huvudet "apikey" (det biathlonresults.com kräver)
//   IBU_API_HEADERS  (valfritt) JSON med fler HTTP-huvuden, t.ex. {"Authorization":"Bearer ..."}
//   IBU_SEASON       Säsongs-id, t.ex. 2627 (standard: beräknas från dagens datum)
//
//   node scripts/fetch-ibu.mjs

import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { STAGES, parseTime, parseShootings, pointsFor, round1 } from './lib/common.mjs';

const BASE = (process.env.IBU_API_BASE || 'https://biathlonresults.com/modules/sportapi/api').replace(/\/$/, '');
let HEADERS = {};
try { HEADERS = JSON.parse(process.env.IBU_API_HEADERS || '{}'); } catch { throw new Error('IBU_API_HEADERS är inte giltig JSON'); }
if (process.env.IBU_API_KEY) HEADERS.apikey = process.env.IBU_API_KEY.trim();

// Nivå 1 = BMW IBU World Cup (2 = IBU Cup, 3 = juniorcupen). Världscupens
// event-id innehåller dessutom alltid "WRLCP", t.ex. BT2627SWRLCP01.
const WORLD_CUP_LEVEL = 1;
const isWorldCup = (ev) => /WRLCP/.test(ev.EventId ?? '');

function currentSeasonId(d = new Date()) {
  const y = d.getUTCFullYear() % 100;
  const start = d.getUTCMonth() >= 6 ? y : y - 1; // säsongen byts i juli
  return `${String(start).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`;
}
const SEASON = process.env.IBU_SEASON || currentSeasonId();

async function api(path, params) {
  const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { Accept: 'application/json', ...HEADERS } });
    if (res.ok) return res.json();
    if (res.status === 401 || res.status === 403) {
      throw new Error(`IBU-API:t nekade åtkomst (${res.status}). Kontrollera IBU_API_KEY.`);
    }
    if (attempt >= 3) throw new Error(`${res.status} från ${url}`);
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
}

// catId: SM = herrar, SW = damer, MX = mixed. DisciplineId: SP, PU, IN, SI, MS, RL ...
const genderOf = (catId) => (catId === 'SM' ? 'M' : catId === 'SW' ? 'W' : null);

async function fetchAnalytic(raceId, typeId) {
  try {
    const data = await api('AnalyticResults', { RaceId: raceId, TypeId: typeId });
    const map = new Map();
    for (const r of data.Results ?? []) map.set(r.IBUId, parseTime(r.TotalTime ?? r.Result));
    return map;
  } catch (e) {
    console.warn(`  (ingen ${typeId} för ${raceId}: ${e.message})`);
    return new Map();
  }
}

async function main() {
  console.log(`Hämtar säsong ${SEASON} från ${BASE}`);
  const prev = existsSync('data/season.json') ? JSON.parse(readFileSync('data/season.json', 'utf8')) : null;
  const prevRaces = new Map((prev?.source === 'ibu' && prev.seasonId === SEASON ? prev.races : []).map((r) => [r.id, r]));

  const events = (await api('Events', { SeasonId: SEASON, Level: WORLD_CUP_LEVEL })).filter(isWorldCup);
  console.log(`${events.length} världscuptävlingar: ${events.map((e) => e.ShortDescription || e.Organizer).join(', ')}`);
  const athletes = { ...(prev?.source === 'ibu' ? prev.athletes : {}) };
  const races = [];

  for (const ev of events) {
    const comps = await api('Competitions', { EventId: ev.EventId });
    for (const c of comps) {
      const gender = genderOf(c.catId);
      const disc = c.DisciplineId;
      if (!gender || !STAGES[disc]) continue; // stafetter och mixed hoppas över
      const base = {
        id: c.RaceId, eventId: ev.EventId, date: (c.StartTime || ev.StartDate || '').slice(0, 10),
        start: c.StartTime ?? null, location: ev.ShortDescription || ev.Organizer || ev.Description, nat: ev.Nat,
        gender, discipline: disc, km: Number(c.km) || null, stages: STAGES[disc], description: c.Description,
      };
      const finished = c.StatusId === 11 || /final|official|unofficial/i.test(c.StatusText ?? '');
      const cached = prevRaces.get(c.RaceId);
      if (cached && cached.status === 'done' && cached.official) { races.push(cached); continue; }
      if (!finished && !c.HasLiveData) { races.push({ ...base, status: 'scheduled', results: [] }); continue; }

      console.log(`  ${c.RaceId} ${c.Description}`);
      const res = await api('Results', { RaceId: c.RaceId });
      const [course, range, shoot] = await Promise.all(['CRST', 'RNGT', 'STTM'].map((t) => fetchAnalytic(c.RaceId, t)));
      const rows = (res.Results ?? []).filter((r) => !r.IsTeam);
      const results = rows.map((r) => {
        athletes[r.IBUId] = { name: r.Name || `${r.FamilyName} ${r.GivenName}`, nat: r.Nat, gender };
        const rank = Number.parseInt(r.Rank, 10);
        const ok = !r.IRM && Number.isFinite(rank);
        return {
          a: r.IBUId, rank: ok ? rank : null, irm: r.IRM || null, bib: Number(r.Bib) || null,
          total: round1(parseTime(r.TotalTime ?? r.Result)), behind: ok ? round1(parseTime(r.Behind) ?? 0) : null,
          course: round1(course.get(r.IBUId)), range: round1(range.get(r.IBUId)), shoot: round1(shoot.get(r.IBUId)),
          misses: parseShootings(r.Shootings), pts: r.WC != null && r.WC !== '' ? Number(r.WC) : ok ? pointsFor(rank) : 0,
        };
      });
      races.push({ ...base, status: res.IsResult === false ? 'live' : 'done', official: /official/i.test(c.StatusText ?? '') && !/unofficial/i.test(c.StatusText ?? ''), results });
    }
  }

  races.sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
  writeFileSync('data/season.json', JSON.stringify({
    season: `20${SEASON.slice(0, 2)}/${SEASON.slice(2)}`, seasonId: SEASON, source: 'ibu',
    updated: new Date().toISOString(), athletes, races,
  }));
  console.log(`Klart: ${races.filter((r) => r.status === 'done').length} lopp med resultat, ${races.length} totalt.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
