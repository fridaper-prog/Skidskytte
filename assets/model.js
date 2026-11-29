// Enkel prognosmodell inför ett lopp (Plackett-Luce med simulering).
//
// Varje åkare får ett styrketal: ett viktat snitt av log(placering + 1) i
// säsongens lopp (senare lopp väger tyngre), krympt mot ett neutralt värde
// när underlaget är litet. Förra säsongens slutplacering kan användas som
// utgångsläge. I jaktstarten vägs startpositionen in kraftigt.
// Detta är sajtens egen bedömning, inte spelbolagens odds.

const NEUTRAL = Math.log(60); // en åkare utan meriter antas sluta runt plats 60 (bakåttest, scripts/eval-model.mjs)
const PRIOR_WEIGHT = 2; // motsvarar två lopp
export const K = 2.1; // hur mycket styrkan slår igenom (högre = säkrare favoriter)

export function ratings(season, gender, { before, prior = new Map() } = {}) {
  const races = season.races
    .filter((r) => r.gender === gender && r.done && (!before || (r.start || r.date) < before))
    .sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
  const acc = new Map();
  races.forEach((race, i) => {
    const w = 0.6 + 0.4 * ((i + 1) / races.length); // nyare lopp väger mer
    for (const r of race.results) {
      const v = r.rank ? Math.log(r.rank + 1) : Math.log(160); // DNF/DNS räknas som svagt
      const a = acc.get(r.a) ?? { sum: 0, w: 0, n: 0 };
      a.sum += v * w; a.w += w; a.n++;
      acc.set(r.a, a);
    }
  });
  return (id) => {
    const a = acc.get(id);
    // Förra säsongen är ett utgångsläge, inte en sanning: dra den en bit mot neutralt.
    const base = prior.has(id) ? 0.7 * Math.log(prior.get(id) + 1) + 0.3 * NEUTRAL : NEUTRAL;
    if (!a) return { rating: base, n: 0 };
    return { rating: (a.sum + base * PRIOR_WEIGHT) / (a.w + PRIOR_WEIGHT), n: a.n };
  };
}

// Gumbel-brus ger exakt Plackett-Luce-sannolikheter vid sortering.
export const gumbel = () => -Math.log(-Math.log(Math.random() || 1e-12));

export function forecast(entries, { sims = 4000 } = {}) {
  const n = entries.length;
  if (!n) return [];
  const strength = entries.map((e) => -K * e.rating);
  const win = new Float64Array(n), podium = new Float64Array(n), top10 = new Float64Array(n);
  const idx = Array.from({ length: n }, (_, i) => i);
  const score = new Float64Array(n);
  for (let s = 0; s < sims; s++) {
    for (let i = 0; i < n; i++) score[i] = strength[i] + gumbel();
    idx.sort((a, b) => score[b] - score[a]);
    win[idx[0]]++;
    for (let k = 0; k < Math.min(3, n); k++) podium[idx[k]]++;
    for (let k = 0; k < Math.min(10, n); k++) top10[idx[k]]++;
  }
  return entries.map((e, i) => ({ ...e, win: win[i] / sims, podium: podium[i] / sims, top10: top10[i] / sims }));
}

// Odds = 1 / sannolikhet (utan spelbolagsmarginal).
export const toOdds = (p) => (p > 0 ? Math.min(999, 1 / p) : null);

// Bygger startfältet för ett kommande lopp.
export function raceEntries(season, race, prior) {
  const rate = ratings(season, race.gender, { before: race.start || race.date, prior });
  let field = race.startList?.map((s) => ({ a: s.a, bib: s.bib, order: s.order, start: s.start, startInfo: s.startInfo })) ?? [];
  if (!field.length) {
    // Ingen startlista än: alla som startat i säsongens lopp för klassen.
    const ids = new Set(season.races.filter((r) => r.gender === race.gender && r.done).flatMap((r) => r.results.map((x) => x.a)));
    field = [...ids].map((a) => ({ a }));
  }
  const first = field.find((f) => f.order === 1)?.start;
  return field.map((f) => {
    const { rating, n } = rate(f.a);
    let r = rating;
    let gap = null;
    if (race.discipline === 'PU' && f.start && first) {
      gap = (Date.parse(`${f.start}Z`) - Date.parse(`${first}Z`)) / 1000;
      // Startpositionen i jaktstarten avgör mycket: väg ihop med log(startplats).
      r = 0.45 * rating + 0.55 * Math.log((f.order ?? 60) + 1);
    }
    return { ...f, rating: r, races: n, gap };
  });
}
