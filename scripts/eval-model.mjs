// Bakåttest av prognosmodellen: för varje avgjort lopp (alla säsonger) räknas
// modellens sannolikhet för det faktiska prispallen (Plackett-Luce, exakt), med
// bara information som fanns före loppet. Jämför parameterval via log-likelihood.
//
//   node scripts/eval-model.mjs

import { readFileSync, existsSync } from 'node:fs';
import { prepare, standings } from '../assets/stats.js';

const load = (f) => prepare(JSON.parse(readFileSync(f, 'utf8')));
const seasons = ['2324', '2425', '2526'].map((s) => `data/seasons/${s}.json`).filter(existsSync).map(load);
seasons.push(load('data/season.json'));
seasons.sort((a, b) => String(a.season).localeCompare(String(b.season)));

function evaluate(p, only) {
  let ll = 0, llWin = 0, n = 0, favWon = 0;
  for (let si = 1; si < seasons.length; si++) {
    const s = seasons[si], prev = seasons[si - 1];
    if (only && !only(si)) continue;
    for (const g of ['M', 'W']) {
      const prior = new Map(standings(prev, g).map((x) => [x.id, x._rank]));
      const races = s.races.filter((r) => r.gender === g && r.done && r.results.some((x) => x.rank === 1)).sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
      const acc = new Map();
      races.forEach((race, i) => {
        const neutral = Math.log(p.neutral);
        const rate = (id) => {
          const a = acc.get(id);
          const base = prior.has(id) ? p.blend * Math.log(prior.get(id) + 1) + (1 - p.blend) * neutral : neutral;
          return a ? (a.sum + base * p.pw) / (a.w + p.pw) : base;
        };
        let st = race.results.map((x) => {
          let r = rate(x.a);
          if (race.discipline === 'PU' && x.startOrder) r = p.pu * r + (1 - p.pu) * Math.log(x.startOrder + 1);
          return { a: x.a, s: -p.K * r, rank: x.rank };
        });
        const podium = [1, 2, 3].map((k) => st.find((x) => x.rank === k)).filter(Boolean);
        let pool = [...st];
        podium.forEach((w, k) => {
          const z = pool.reduce((m, x) => m + Math.exp(x.s), 0);
          const lp = w.s - Math.log(z);
          ll += lp; if (k === 0) llWin += lp;
          pool = pool.filter((x) => x !== w);
        });
        if (st.reduce((b, x) => (x.s > b.s ? x : b)).rank === 1) favWon++;
        n++;
        // uppdatera styrkor efter loppet (recency: nyare väger mer)
        for (const a of acc.values()) { a.sum *= p.decay; a.w *= p.decay; }
        for (const x of race.results) {
          const v = x.rank ? Math.log(x.rank + 1) : Math.log(p.dnf);
          const a = acc.get(x.a) ?? { sum: 0, w: 0 };
          a.sum += v; a.w += 1; acc.set(x.a, a);
        }
      });
    }
  }
  return { ll: ll / n, llWin: llWin / n, fav: favWon / n, n };
}

const base = { K: 2.1, pw: 2, neutral: 45, blend: 0.7, dnf: 90, pu: 0.45, decay: 0.97 };
const show = (p, r) => console.log(`${JSON.stringify(p)}  pall-LL ${r.ll.toFixed(3)}  vinnar-LL ${r.llWin.toFixed(3)}  favorit vann ${(r.fav * 100).toFixed(0)} %  (${r.n} lopp)`);
show(base, evaluate(base));
// Koordinatvis sökning.
const grid = { K: [1.6, 1.8, 2.0, 2.1, 2.3, 2.5, 2.8, 3.1], pw: [0.5, 1, 2, 3, 5, 8], neutral: [30, 45, 60, 80, 100], blend: [0.4, 0.5, 0.7, 0.85, 1], dnf: [50, 70, 90, 120, 160], pu: [0.3, 0.45, 0.6, 0.75], decay: [0.8, 0.85, 0.9, 0.94, 0.97, 1] };
// Träna på tidigare säsonger, testa på innevarande (säsongen modellen inte sett).
const last = seasons.length - 1;
const train = (si) => si < last, test = (si) => si === last;
let best = { ...base }, bestLL = evaluate(best, train).ll;
for (let round = 0; round < 3; round++) for (const [k, vals] of Object.entries(grid)) for (const v of vals) {
  const cand = { ...best, [k]: v };
  const r = evaluate(cand, train).ll;
  if (r > bestLL + 1e-4) { best = cand; bestLL = r; }
}
console.log('Bäst på tidigare säsonger:'); show(best, evaluate(best, train));
console.log('Test på innevarande säsong – nuvarande vs nya:'); show(base, evaluate(base, test)); show(best, evaluate(best, test));

// Stabilitet: samma jämförelse säsong för säsong (bättre = närmare noll).
console.log('\nPer säsong (pall-LL):', seasons.slice(1).map((s) => s.season).join('  '));
for (const [name, p] of [['nuvarande', base], ['n60 d160', { ...base, neutral: 60, dnf: 160 }], ['+K 2.3', { ...base, neutral: 60, dnf: 160, K: 2.3 }], ['+pu 0.6', { ...base, neutral: 60, dnf: 160, pu: 0.6 }], ['+pw 3', { ...base, neutral: 60, dnf: 160, pw: 3 }], ['+blend .5', { ...base, neutral: 60, dnf: 160, blend: 0.5 }]]) {
  console.log(name.padEnd(12), seasons.slice(1).map((_, i) => evaluate(p, (x) => x === i + 1).ll.toFixed(3)).join('  '));
}
