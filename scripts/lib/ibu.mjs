// Gemensam kod för IBU:s resultat-API (används av fetch-ibu.mjs och live.mjs).

import { readFileSync, existsSync } from 'node:fs';
import { STAGES, parseTime, parseShootings, pointsFor, round1 } from './common.mjs';

export const BASE = (process.env.IBU_API_BASE || 'https://bw.biathlonresults.com/modules/sportapi/api').replace(/\/$/, '');
let HEADERS = {};
try { HEADERS = JSON.parse(process.env.IBU_API_HEADERS || '{}'); } catch { throw new Error('IBU_API_HEADERS är inte giltig JSON'); }
if (process.env.IBU_API_KEY) HEADERS.apikey = process.env.IBU_API_KEY.trim();

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(path, params) {
  const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'SkidskytteStats/1.0', ...HEADERS } });
    if (res.ok) return res.json();
    if (res.status === 401 || res.status === 403) throw new Error(`IBU-API:t nekade åtkomst (${res.status}) på ${BASE}`);
    if (attempt >= 3) throw new Error(`${res.status} från ${url}`);
    await sleep(1500 * attempt);
  }
}

export function currentSeasonId(d = new Date()) {
  const y = d.getUTCFullYear() % 100;
  const start = d.getUTCMonth() >= 6 ? y : y - 1; // säsongen byts i juli
  return `${String(start).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`;
}

// Världscup: event-id med WRLCP. Mästerskap: WRLCH (VM) och WRLOG (OS).
export const eventKind = (ev) => (/WRLCP/.test(ev.EventId) ? 'wc' : /WRLCH/.test(ev.EventId) ? 'VM' : /WRLOG/.test(ev.EventId) ? 'OS' : null);

// IBU skriver orter och namn med ASCII ("Oestersund", "OEBERG Elvira").
export const PLACES = {
  Oestersund: 'Östersund', 'Nove Mesto na Morave': 'Nové Město na Moravě', 'Le Grand Bornand': 'Le Grand-Bornand',
  'Annecy-Le Grand Bornand': 'Annecy-Le Grand-Bornand', Otepaa: 'Otepää', 'Oslo Holmenkollen': 'Oslo',
};
const norm = (s) => String(s).toLowerCase()
  .replace(/[öø]/g, 'oe').replace(/[äæ]/g, 'ae').replace(/ü/g, 'ue').replace(/å/g, 'aa').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
// Enklare variant: bara accenter bort (IBU skriver ibland ä som a).
const plain = (s) => String(s).toLowerCase().replace(/[øœ]/g, 'o').replace(/æ/g, 'ae').replace(/ł/g, 'l').replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// Riktiga stavningar från Wikipedia (data/names.json skrivs av fetch-wikipedia.mjs).
export function nameResolver(path = 'data/names.json') {
  const byFull = new Map(), byShort = new Map();
  if (existsSync(path)) {
    for (const { name, nat } of JSON.parse(readFileSync(path, 'utf8'))) {
      const parts = name.split(/\s+/);
      byFull.set(`${nat}|${norm(name)}`, name);
      byFull.set(`${nat}|${norm(name.replace(/å/g, 'a').replace(/Å/g, 'A'))}`, name);
      byFull.set(`${nat}|~${plain(name)}`, name);
      // Efternamn + första förnamn, för när IBU har med mellannamn ("BOTN Johan-Olav Smoerdal").
      byShort.set(`${nat}|${norm(parts.at(-1))}|${norm(parts[0])}`, name);
    }
  }
  // Egna rättelser: data/name-overrides.json, t.ex. { "BTUKR12345": "Dmytro Pidrutjnyj" }.
  const overrides = existsSync('data/name-overrides.json') ? JSON.parse(readFileSync('data/name-overrides.json', 'utf8')) : {};
  return (r) => {
    if (overrides[r.IBUId]) return overrides[r.IBUId];
    const family = r.FamilyName ?? r.Name?.split(' ')[0] ?? '';
    const given = r.GivenName ?? r.Name?.split(' ').slice(1).join(' ') ?? '';
    const nat = r.Nat;
    for (const k of [`${nat}|${norm(`${given} ${family}`)}`, `${nat}|${norm(given.replace(/aa/gi, 'a'))}${norm(family.replace(/aa/gi, 'a'))}`, `${nat}|~${plain(`${given} ${family}`)}`]) {
      if (byFull.has(k)) return byFull.get(k);
    }
    return byShort.get(`${nat}|${norm(family.split(/\s+/).at(-1))}|${norm(given.split(/\s+/)[0])}`) ?? `${titleCase(given)} ${titleCase(family)}`.trim();
  };
}

export async function analytic(raceId, typeId) {
  try {
    const data = await api('AnalyticResults', { RaceId: raceId, TypeId: typeId });
    return new Map((data.Results ?? []).map((r) => [r.IBUId, parseTime(r.TotalTime ?? r.Result)]));
  } catch {
    return new Map();
  }
}

// "0+1 0+4" -> [{pen:0,spare:1},{pen:0,spare:4}]
export const relayStages = (s) => String(s ?? '').split(/\s+/).filter((x) => /^\d+\+\d+$/.test(x)).map((x) => { const [pen, spare] = x.split('+').map(Number); return { pen, spare }; });

// Hämtar detaljanalys: varvtider, vallentid och skjuttid per skjutning.
export async function detailedAnalysis(raceId, disc) {
  const stages = STAGES[disc].length;
  const laps = stages + 1;
  const types = [
    ...Array.from({ length: laps }, (_, i) => `CRS${i + 1}`),
    ...Array.from({ length: stages }, (_, i) => `RNG${i + 1}`),
    ...Array.from({ length: stages }, (_, i) => `S${i + 1}TM`),
  ];
  const maps = {};
  for (const t of types) { maps[t] = await analytic(raceId, t); await sleep(150); }
  return (id) => {
    const pick = (prefix, n, suffix = '') => {
      const arr = Array.from({ length: n }, (_, i) => round1(maps[`${prefix}${i + 1}${suffix}`].get(id)));
      return arr.some((x) => x != null) ? arr : undefined;
    };
    return { laps: pick('CRS', laps), rangeStages: pick('RNG', stages), shootStages: pick('S', stages, 'TM') };
  };
}

// Individuellt lopp: IBU:s Results -> plattformens format.
export function normalizeIndividual(res, person, gender, analyses = {}) {
  const { course = new Map(), range = new Map(), shoot = new Map(), detail } = analyses;
  return (res.Results ?? []).filter((r) => !r.IsTeam).map((r) => {
    const rank = Number.parseInt(r.Rank, 10);
    const ok = !r.IRM && Number.isFinite(rank);
    const out = {
      a: person(r, gender), rank: ok ? rank : null, irm: r.IRM || null, bib: Number(r.Bib) || null,
      startOrder: r.StartOrder ?? null,
      total: round1(parseTime(r.TotalTime ?? r.Result)), behind: ok ? round1(parseTime(r.Behind) ?? 0) : null,
      course: round1(course.get(r.IBUId)), range: round1(range.get(r.IBUId)), shoot: round1(shoot.get(r.IBUId)),
      misses: parseShootings(r.Shootings), pts: r.WC ? Number(r.WC) : ok ? pointsFor(rank) : 0,
    };
    if (detail) Object.assign(out, detail(r.IBUId));
    return out;
  });
}

// Stafett: lag + sträckor.
export function normalizeRelay(res, person, category) {
  const rows = res.Results ?? [];
  return rows.filter((x) => x.IsTeam).map((t) => {
    const legs = rows.filter((x) => !x.IsTeam && x.ResultOrder === t.ResultOrder && x.Nat === t.Nat).sort((a, b) => a.Leg - b.Leg);
    let prevTime = 0;
    const rank = Number.parseInt(t.Rank, 10);
    const ok = !t.IRM && Number.isFinite(rank);
    return {
      rank: ok ? rank : null, irm: t.IRM || null, nat: t.Nat,
      total: round1(parseTime(t.TotalTime)), behind: ok ? round1(parseTime(t.Behind) ?? 0) : null,
      pts: t.WC ? Number(t.WC) : ok ? pointsFor(rank) : 0,
      team: legs.map((l) => {
        const cum = parseTime(l.TotalTime);
        const leg = { a: person(l, category === 'M' || category === 'W' ? category : null), stages: relayStages(l.Shootings), time: cum != null ? round1(cum - prevTime) : null, legRank: Number(l.LegRank) || null };
        if (cum != null) prevTime = cum;
        return leg;
      }),
    };
  });
}

// Startlista (publiceras före loppet).
export function normalizeStartList(res, person, gender) {
  return (res.Results ?? []).filter((r) => !r.IsTeam && r.IBUId).map((r) => ({
    a: person(r, gender), bib: Number(r.Bib) || null, order: r.StartOrder ?? null,
    start: r.StartTime ? r.StartTime.slice(0, 19) : null, startInfo: r.StartInfo ?? null,
  }));
}

export const relayCategory = (c) => (c.catId === 'MX' ? (c.DisciplineId === 'SR' ? 'SMX' : 'MX') : c.catId === 'SM' ? 'M' : c.catId === 'SW' ? 'W' : null);
export const relayKm = (c) => (c.km ? `${String(c.km).replace('x', ' × ').replace('.', ',')} km` : '');
export const relayOrder = (c) => (c.Description ?? '').match(/\((W\+M|M\+W)\)/)?.[1]?.replace('+', '-') ?? null;
export const isFinished = (c) => c.StatusId === 11 || /final|official/i.test(c.StatusText ?? '');
