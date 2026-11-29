// Hämtar världscupen (och mästerskap) från IBU:s resultat-API.
//
// Standardadressen är bw.biathlonresults.com, som IBU:s egen sajt
// biathlonworld.com använder och som svarar utan nyckel. Det är inget
// officiellt, dokumenterat API: IBU kan ändra eller stänga det.
//
//   node scripts/fetch-ibu.mjs                       innevarande säsong -> data/season.json
//   node scripts/fetch-ibu.mjs 2526 --out data/seasons/2526.json --light
//
//   --light  hoppa över varvtider/skjutning per serie och startlistor (för äldre säsonger)
//
// Miljövariabler: IBU_API_BASE, IBU_API_KEY, IBU_API_HEADERS, IBU_SEASON (se lib/ibu.mjs).

import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { STAGES, writeSeason } from './lib/common.mjs';
import {
  api, sleep, BASE, currentSeasonId, eventKind, PLACES, nameResolver, analytic, detailedAnalysis,
  normalizeIndividual, normalizeRelay, normalizeStartList, relayCategory, relayKm, relayOrder, isFinished,
} from './lib/ibu.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const SEASON = args.find((a) => /^\d{4}$/.test(a)) || process.env.IBU_SEASON || currentSeasonId();
const OUT = opt('--out') || 'data/season.json';
const LIGHT = args.includes('--light');
const CUPS = ['TS', 'SP', 'PU', 'IN', 'MS', 'RL', 'NC'];

async function main() {
  console.log(`Hämtar säsong ${SEASON} från ${BASE}${LIGHT ? ' (utan detaljanalys)' : ''}`);
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
  const same = prev?.source === 'ibu' && prev.seasonId === SEASON;
  const all = (s) => [...(s?.races ?? []), ...(s?.relays ?? []), ...(s?.champ?.races ?? []), ...(s?.champ?.relays ?? [])];
  const prevRaces = new Map((same ? all(prev) : []).map((r) => [r.id, r]));
  const resolve = nameResolver();
  const athletes = { ...(same ? prev.athletes : {}) };
  const person = (r, gender) => {
    athletes[r.IBUId] = { name: resolve(r), nat: r.Nat, gender: gender ?? athletes[r.IBUId]?.gender ?? null, ibu: [r.FamilyName, r.GivenName] };
    return r.IBUId;
  };

  const events = (await api('Events', { SeasonId: SEASON, Level: 1 })).filter((e) => eventKind(e));
  console.log(`${events.length} tävlingshelger: ${events.map((e) => `${e.ShortDescription}${eventKind(e) !== 'wc' ? ` (${eventKind(e)})` : ''}`).join(', ')}`);
  const wc = { races: [], relays: [] };
  let champ = null;
  const now = Date.now();

  for (const ev of events) {
    const kind = eventKind(ev);
    const bucket = kind === 'wc' ? wc : (champ ??= { title: kind === 'OS' ? 'OS' : 'VM', location: PLACES[ev.ShortDescription] ?? ev.ShortDescription, nat: ev.Nat ?? null, races: [], relays: [] });
    await sleep(250);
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
      const cached = prevRaces.get(c.RaceId);
      const list = relay ? bucket.relays : bucket.races;
      if (cached?.status === 'done' && cached.official && (LIGHT || cached.detail || relay)) { list.push(cached); continue; }
      const finished = isFinished(c);

      if (relay) {
        const category = relayCategory(c);
        const r0 = { ...base, category, km: relayKm(c), order: relayOrder(c), results: [] };
        if (!finished && !c.IsLive) { list.push({ ...r0, status: 'scheduled' }); continue; }
        console.log(`  ${c.RaceId} ${c.Description}`);
        await sleep(250);
        const res = await api('Results', { RaceId: c.RaceId });
        r0.results = normalizeRelay(res, person, category);
        list.push({ ...r0, status: res.IsResult === false || c.IsLive ? 'live' : 'done', official: c.StatusId === 11 });
        continue;
      }

      const r0 = { ...base, gender, discipline: disc, km: Number(c.km) || null, stages: STAGES[disc], results: [] };
      if (!finished && !c.IsLive) {
        // Startlista för lopp de närmaste fyra dygnen.
        const t = Date.parse(c.StartTime ?? '');
        if (!LIGHT && t && t - now < 4 * 864e5 && t > now - 864e5) {
          try {
            await sleep(250);
            const res = await api('Results', { RaceId: c.RaceId });
            if (res.IsStartList && res.Results?.length) r0.startList = normalizeStartList(res, person, gender);
          } catch { /* ingen startlista än */ }
        }
        list.push({ ...r0, status: 'scheduled' });
        continue;
      }
      console.log(`  ${c.RaceId} ${c.Description}`);
      await sleep(250);
      const res = await api('Results', { RaceId: c.RaceId });
      const analyses = {};
      if (c.HasAnalysis) {
        for (const [k, t] of [['course', 'CRST'], ['range', 'RNGT'], ['shoot', 'STTM']]) { analyses[k] = await analytic(c.RaceId, t); await sleep(150); }
        if (!LIGHT) analyses.detail = await detailedAnalysis(c.RaceId, disc);
      }
      r0.results = normalizeIndividual(res, person, gender, analyses);
      list.push({ ...r0, status: res.IsResult === false || c.IsLive ? 'live' : 'done', official: c.StatusId === 11, detail: !!analyses.detail });
    }
  }

  // Officiella cupställningar (inkl. nationscupen och stafettcuperna).
  const cups = {};
  for (const g of ['SM', 'SW']) {
    for (const k of CUPS) {
      try {
        await sleep(150);
        const d = await api('CupResults', { CupId: `BT${SEASON}SWRLCP__${g}${k}` });
        cups[`${g === 'SM' ? 'M' : 'W'}${k}`] = (d.Rows ?? []).map((r) => ({ id: r.IBUId, nat: r.Nat, rank: Number(r.Rank) || null, score: Number(r.Score) || 0 }));
      } catch { /* cupen finns inte än */ }
    }
  }
  try { cups.MXRL = ((await api('CupResults', { CupId: `BT${SEASON}SWRLCP__MXRL` })).Rows ?? []).map((r) => ({ nat: r.Nat, rank: Number(r.Rank) || null, score: Number(r.Score) || 0 })); } catch { /* */ }

  // Räkna om stavningen för alla när namnlistan har uppdaterats.
  for (const [id, a] of Object.entries(athletes)) if (a.ibu) a.name = resolve({ IBUId: id, FamilyName: a.ibu[0], GivenName: a.ibu[1], Nat: a.nat });
  const byTime = (a, b) => (a.start || a.date).localeCompare(b.start || b.date);
  for (const b of [wc, champ].filter(Boolean)) { b.races.sort(byTime); b.relays.sort(byTime); }
  mkdirSync(dirname(OUT), { recursive: true });
  // Varvtider och vallentid per serie läggs i en fil per lopp (laddas när loppet öppnas).
  // Varvplaceringarna räknas här så att statistiken fungerar utan detaljfilerna.
  if (!LIGHT) {
    mkdirSync('data/races', { recursive: true });
    for (const race of [...wc.races, ...(champ?.races ?? [])]) {
      if (!race.results.some((r) => r.laps || r.rangeStages)) continue;
      const nLaps = Math.max(0, ...race.results.map((r) => r.laps?.length ?? 0));
      for (let i = 0; i < nLaps; i++) {
        race.results.filter((r) => r.laps?.[i] != null && !r.irm).sort((a, b) => a.laps[i] - b.laps[i])
          .forEach((r, k) => { (r.lapRanks ??= Array(nLaps).fill(null))[i] = k + 1; });
      }
      const detail = {};
      for (const r of race.results) {
        if (r.laps || r.rangeStages) detail[r.a] = { laps: r.laps, rangeStages: r.rangeStages };
        delete r.laps; delete r.rangeStages;
      }
      await writeSeason(`data/races/${race.id}.json`, detail);
    }
  }
  await writeSeason(OUT, {
    season: `20${SEASON.slice(0, 2)}/${SEASON.slice(2)}`, seasonId: SEASON, source: 'ibu',
    updated: new Date().toISOString(), coverage: { analysis: true, notes: [] },
    athletes, races: wc.races, relays: wc.relays, champ, cups,
  });
  const n = (l) => l.filter((r) => r.status === 'done').length;
  console.log(`Klart: ${n(wc.races)} lopp och ${n(wc.relays)} stafetter${champ ? `, ${champ.title}: ${n(champ.races) + n(champ.relays)} lopp` : ''}.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
