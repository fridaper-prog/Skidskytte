// Fördjupad analys: världscupsimulering, sista ståendet, Elo-ranking och
// uppföljning av prognosmodellen.

import { ratings, forecast, raceEntries } from './model.js';

// Världscuppoäng (plats 1–40), från säsongen 2026/27.
export const WC_POINTS = [90, 75, 65, 55, 50, 45, 41, 37, 34, 31,
  30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11,
  10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const pts = (rank) => WC_POINTS[rank - 1] ?? 0;
const gumbel = () => -Math.log(-Math.log(Math.random() || 1e-12));
const K = 2.1; // samma styrka som i model.js
const FORM_SD = 1.1; // osäkerhet i säsongsform (i styrkeskala)
const normal = () => Math.sqrt(-2 * Math.log(Math.random() || 1e-12)) * Math.cos(2 * Math.PI * Math.random());

// ---------- Världscupsimulering ----------
// Spelar resten av säsongen många gånger med prognosmodellen och räknar hur
// ofta varje åkare vinner totalen och varje disciplincup. Masstarten tar bara
// de 30 bästa i ställningen. asOf: räkna som om bara lopp till och med den
// tidpunkten var avgjorda (för oddsutvecklingen).
export const CUP_DISCS = ['SP', 'PU', 'IN', 'MS'];
const discOf = (d) => (d === 'SI' ? 'IN' : d); // kort distans räknas i distanscupen
export function simulateWorldCup(season, gender, { prior, sims = 800, asOf } = {}) {
  const key = (r) => r.start || r.date;
  const all = season.races.filter((r) => r.gender === gender).sort((a, b) => key(a).localeCompare(key(b)));
  const isDone = (r) => r.done && (!asOf || key(r) <= asOf);
  const done = all.filter(isDone), left = all.filter((r) => !isDone(r));
  const current = new Map(), currentD = Object.fromEntries(CUP_DISCS.map((d) => [d, new Map()]));
  for (const r of done) for (const x of r.results) {
    current.set(x.a, (current.get(x.a) ?? 0) + (x.pts || 0));
    const m = currentD[discOf(r.discipline)];
    if (m) m.set(x.a, (m.get(x.a) ?? 0) + (x.pts || 0));
  }
  const rate = ratings(season, gender, { prior, before: asOf ? `${asOf}~` : undefined });
  const ids = new Set([...current.keys()]);
  if (prior) for (const [id, rank] of prior) if (rank <= 40 && season.athletes[id]?.gender === gender) ids.add(id);
  if (!ids.size) for (const r of all) for (const x of r.results) ids.add(x.a);
  const field = [...ids];
  const n = field.length;
  const str = field.map((id) => -K * rate(id).rating);
  const titles = new Float64Array(n), top3 = new Float64Array(n), sumPts = new Float64Array(n);
  const discTitles = Object.fromEntries(CUP_DISCS.map((d) => [d, new Float64Array(n)]));
  const order = field.map((_, i) => i);
  const score = new Float64Array(n), total = new Float64Array(n);
  const dTot = Object.fromEntries(CUP_DISCS.map((d) => [d, new Float64Array(n)]));
  const leftDiscs = new Set(left.map((r) => discOf(r.discipline)));
  for (let s = 0; s < sims; s++) {
    for (let i = 0; i < n; i++) {
      total[i] = current.get(field[i]) ?? 0;
      for (const d of CUP_DISCS) dTot[d][i] = currentD[d].get(field[i]) ?? 0;
    }
    // Säsongsform är osäker: varje simulering får sin egen form per åkare.
    const strS = str.map((v) => v + FORM_SD * normal());
    for (const race of left) {
      let starters = order;
      if (race.discipline === 'MS') starters = [...order].sort((a, b) => total[b] - total[a]).slice(0, 30);
      else if (race.discipline === 'PU') starters = [...order].sort((a, b) => strS[b] - strS[a]).slice(0, 60);
      for (const i of starters) score[i] = strS[i] + gumbel();
      const ranked = [...starters].sort((a, b) => score[b] - score[a]);
      const dt = dTot[discOf(race.discipline)];
      for (let k = 0; k < Math.min(40, ranked.length); k++) { total[ranked[k]] += pts(k + 1); if (dt) dt[ranked[k]] += pts(k + 1); }
    }
    let best = 0;
    for (let i = 1; i < n; i++) if (total[i] > total[best]) best = i;
    titles[best]++;
    const fin = [...order].sort((a, b) => total[b] - total[a]);
    for (let k = 0; k < Math.min(3, n); k++) top3[fin[k]]++;
    for (let i = 0; i < n; i++) sumPts[i] += total[i];
    for (const d of CUP_DISCS) {
      if (!leftDiscs.has(d) && !currentD[d].size) continue;
      let b = 0;
      for (let i = 1; i < n; i++) if (dTot[d][i] > dTot[d][b]) b = i;
      discTitles[d][b]++;
    }
  }
  return {
    racesLeft: left.length, racesDone: done.length,
    rows: field.map((id, i) => ({
      id, pts: current.get(id) ?? 0, title: titles[i] / sims, top3: top3[i] / sims, expPts: sumPts[i] / sims,
      disc: Object.fromEntries(CUP_DISCS.map((d) => [d, discTitles[d][i] / sims])),
      discPts: Object.fromEntries(CUP_DISCS.map((d) => [d, currentD[d].get(id) ?? 0])),
    })).sort((a, b) => b.title - a.title || b.expPts - a.expPts),
  };
}

// Oddsutveckling: chansen att vinna totalen efter varje avgjort lopp.
export function oddsHistory(season, gender, { prior, sims = 300, ids } = {}) {
  const key = (r) => r.start || r.date;
  const done = season.races.filter((r) => r.gender === gender && r.done).sort((a, b) => key(a).localeCompare(key(b)));
  const points = [{ label: 'Före säsongen', asOf: '0000' }, ...done.map((r) => ({ label: r.date, race: r, asOf: key(r) }))];
  return points.map((p) => {
    const res = simulateWorldCup(season, gender, { prior, sims, asOf: p.asOf });
    const by = new Map(res.rows.map((r) => [r.id, r.title]));
    return { ...p, probs: Object.fromEntries(ids.map((id) => [id, by.get(id) ?? 0])) };
  });
}

// ---------- Sista ståendet ----------
// Träff i sista skjutningen i jaktstart och masstart, där loppen avgörs.
export function lastStanding(season, gender) {
  const by = new Map();
  for (const r of season.races.filter((x) => x.gender === gender && x.done && (x.discipline === 'PU' || x.discipline === 'MS'))) {
    const n = r.stages.length;
    for (const x of r.results) {
      if (x.misses?.length !== n) continue;
      const a = by.get(x.a) ?? { id: x.a, races: 0, hits: 0, clean: 0, other: 0, otherN: 0, top10Clean: 0 };
      const m = x.misses[n - 1];
      a.races++; a.hits += 5 - m; if (m === 0) a.clean++;
      for (let i = 0; i < n - 1; i++) { a.other += 5 - x.misses[i]; a.otherN += 5; }
      by.set(x.a, a);
    }
  }
  return [...by.values()].map((a) => ({
    ...a, lastPct: (a.hits / (a.races * 5)) * 100, otherPct: a.otherN ? (a.other / a.otherN) * 100 : null,
    cleanPct: (a.clean / a.races) * 100, diff: a.otherN ? (a.hits / (a.races * 5)) * 100 - (a.other / a.otherN) * 100 : null,
  }));
}

// ---------- Elo-ranking över flera säsonger ----------
// Varje lopp räknas som möten mellan alla par av åkare. Slår man en högt
// rankad åkare ger det mer än att slå en lågt rankad. Startvärde 1500.
export function eloRanking(seasons, gender) {
  const R = new Map(), hist = new Map(), last = new Map();
  const races = seasons.flatMap((s) => s.races.filter((r) => r.gender === gender && r.done)).sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
  for (const race of races) {
    const field = race.results.filter((x) => x.a);
    const n = field.length;
    if (n < 5) continue;
    const ranks = field.map((x) => x.rank ?? n); // DNF/DNS räknas som sist
    const cur = field.map((x) => R.get(x.a) ?? 1500);
    const kf = 32;
    field.forEach((x, i) => {
      let exp = 0, act = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        exp += 1 / (1 + 10 ** ((cur[j] - cur[i]) / 400));
        act += ranks[i] < ranks[j] ? 1 : ranks[i] === ranks[j] ? 0.5 : 0;
      }
      const nr = cur[i] + kf * ((act - exp) / (n - 1));
      R.set(x.a, nr);
      const h = hist.get(x.a) ?? [];
      h.push(nr);
      hist.set(x.a, h);
      last.set(x.a, race.date);
    });
  }
  return [...R.entries()].map(([id, r]) => {
    const h = hist.get(id);
    return { id, elo: r, trend: h.length > 5 ? r - h[h.length - 6] : null, races: h.length, last: last.get(id) };
  }).sort((a, b) => b.elo - a.elo);
}

// ---------- Uppföljning av prognosen ----------
// Räknar ut vad modellen hade sagt före varje avgjort lopp och jämför med utfallet.
export function forecastTrack(season, gender, prior) {
  const out = [];
  for (const race of season.races.filter((r) => r.gender === gender && r.done).sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date))) {
    const field = race.results.map((x) => ({ a: x.a }));
    const before = { ...race, startList: field.map((f, i) => ({ a: f.a, order: race.discipline === 'PU' ? race.results.find((x) => x.a === f.a)?.startOrder ?? i + 1 : null })), results: [] };
    const fc = forecast(raceEntries(season, before, prior), { sims: 1500 }).sort((a, b) => b.win - a.win);
    const winner = race.results.find((x) => x.rank === 1)?.a;
    const wi = fc.findIndex((f) => f.a === winner);
    const top3 = race.results.filter((x) => x.rank && x.rank <= 3).map((x) => x.a);
    out.push({
      race, favorite: fc[0]?.a, favWon: fc[0]?.a === winner, winner, winnerProb: wi >= 0 ? fc[wi].win : 0, winnerModelRank: wi + 1,
      podiumHits: fc.slice(0, 3).filter((f) => top3.includes(f.a)).length,
    });
  }
  return out;
}
