// Genererar en fiktiv demosäsong (data/season.json) så att plattformen går att
// använda och utveckla innan riktig data finns. Alla åkare är påhittade.
//
//   node scripts/generate-demo.mjs [antal-avklarade-tävlingshelger]

import { writeFileSync, mkdirSync } from 'node:fs';
import { STAGES, pointsFor, round1 } from './lib/common.mjs';

const DONE_EVENTS = Number(process.argv[2] ?? 5);

let seed = 20262027;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const NATIONS = ['NOR', 'NOR', 'FRA', 'FRA', 'GER', 'GER', 'SWE', 'SWE', 'ITA', 'AUT', 'SUI', 'FIN',
  'CZE', 'USA', 'CAN', 'UKR', 'SLO', 'EST', 'LAT', 'POL', 'BUL', 'KAZ', 'BEL', 'JPN', 'SVK', 'LTU'];
const MEN = ['Anders', 'Bjarne', 'Casper', 'Dorian', 'Elias', 'Fabian', 'Gaute', 'Hugo', 'Ivar', 'Jonas',
  'Kasper', 'Linus', 'Mattis', 'Noah', 'Oskar', 'Petter', 'Quentin', 'Rasmus', 'Sander', 'Tobias',
  'Ulrik', 'Viktor', 'Wilhelm', 'Yannick', 'Emil', 'Felix', 'Leon', 'Arvid', 'Milo', 'Teo'];
const WOMEN = ['Alva', 'Britt', 'Clara', 'Dagny', 'Elin', 'Frida', 'Greta', 'Hanna', 'Ida', 'Julie',
  'Karin', 'Lina', 'Maja', 'Nora', 'Olivia', 'Pia', 'Ronja', 'Saga', 'Tilde', 'Ulla',
  'Vera', 'Wilma', 'Ylva', 'Ebba', 'Signe', 'Thea', 'Liv', 'Astrid', 'Mira', 'Selma'];
const LAST = ['Aldén', 'Brekke', 'Corvin', 'Dahlqvist', 'Eklund', 'Falk', 'Grimstad', 'Holm', 'Isaksen',
  'Jarl', 'Kvist', 'Lindahl', 'Moreau', 'Nyberg', 'Ostrova', 'Pellegrin', 'Quist', 'Rønning', 'Strand',
  'Torvik', 'Ullmann', 'Varga', 'Westin', 'Ylitalo', 'Zeller', 'Berger', 'Laurent', 'Novak', 'Kowal',
  'Sørlie', 'Hagen', 'Mäkelä', 'Dubois', 'Fischer', 'Rossi', 'Marek', 'Tamm', 'Ozols', 'Petrov', 'Sato'];

const athletes = {};
const field = { M: [], W: [] };
for (const g of ['M', 'W']) {
  const used = new Set();
  for (let i = 0; i < 64; i++) {
    let name;
    do { name = `${pick(LAST).toUpperCase()} ${pick(g === 'M' ? MEN : WOMEN)}`; } while (used.has(name));
    used.add(name);
    const id = `DEMO${g}${String(i + 1).padStart(3, '0')}`;
    const tier = i / 64; // lägre = bättre
    athletes[id] = { name, nat: pick(NATIONS), gender: g };
    field[g].push({
      id,
      ski: 1 + tier * 0.06 + gauss() * 0.012, // faktor på åktid
      prone: clamp(0.93 - tier * 0.08 + gauss() * 0.03, 0.7, 0.99),
      stand: clamp(0.88 - tier * 0.1 + gauss() * 0.04, 0.6, 0.97),
      shoot: clamp(27 + tier * 8 + gauss() * 3, 21, 42), // sekunder på mattan
      range: clamp(9 + gauss() * 1.2, 6.5, 12), // tid in/ut på vallen utöver skjutning
    });
  }
}

// Fiktiv kalender för demo – inte den officiella IBU-kalendern.
const EVENTS = [
  ['Östersund', 'SWE', '2026-11-28', ['IN', 'SP', 'PU']],
  ['Hochfilzen', 'AUT', '2026-12-05', ['SP', 'PU']],
  ['Annecy-Le Grand-Bornand', 'FRA', '2026-12-12', ['SP', 'PU', 'MS']],
  ['Oberhof', 'GER', '2027-01-08', ['SP', 'PU']],
  ['Ruhpolding', 'GER', '2027-01-15', ['SI', 'SP', 'MS']],
  ['Antholz-Anterselva', 'ITA', '2027-01-22', ['SP', 'PU', 'MS']],
  ['Nove Mesto na Morave', 'CZE', '2027-03-05', ['SP', 'PU', 'MS']],
  ['Kontiolahti', 'FIN', '2027-03-12', ['IN', 'SP', 'PU']],
  ['Oslo Holmenkollen', 'NOR', '2027-03-19', ['SP', 'PU', 'MS']],
];
const KM = { M: { SP: 10, PU: 12.5, IN: 20, SI: 15, MS: 15 }, W: { SP: 7.5, PU: 10, IN: 15, SI: 12.5, MS: 12.5 } };
const SEC_PER_KM = { M: 138, W: 153 };

const races = [];
const totals = { M: {}, W: {} };

function simulateRace(g, disc, ev, dayIndex, sprintRace) {
  const stages = STAGES[disc];
  let starters;
  if (disc === 'MS') {
    starters = [...field[g]].sort((a, b) => (totals[g][b.id] ?? 0) - (totals[g][a.id] ?? 0)).slice(0, 30);
  } else if (disc === 'PU') {
    const ok = sprintRace.results.filter((r) => !r.irm).slice(0, 60);
    starters = ok.map((r) => ({ ...field[g].find((f) => f.id === r.a), gap: r.total - ok[0].total }));
  } else {
    starters = field[g].filter(() => rnd() > 0.05);
  }
  const wind = 1 + rnd() * 0.25; // svårare skytte vid blåst
  const snow = 1 + gauss() * 0.02;
  const base = KM[g][disc] * SEC_PER_KM[g] * snow * (disc === 'MS' ? 1.01 : 1);
  const results = starters.map((f) => {
    const form = gauss() * 0.012;
    const course = base * (f.ski + form) * (1 + (disc === 'PU' || disc === 'MS' ? 0.004 * rnd() : 0));
    const misses = stages.map((p) => {
      const pHit = clamp((p === 'P' ? f.prone : f.stand) - (wind - 1) * 0.35 + gauss() * 0.02, 0.4, 0.995);
      let m = 0; for (let s = 0; s < 5; s++) if (rnd() > pHit) m++;
      return m;
    });
    const shootStages = misses.map(() => f.shoot * (1 + gauss() * 0.06) * (disc === 'MS' || disc === 'PU' ? 0.97 : 1));
    const shoot = shootStages.reduce((a, b) => a + b, 0);
    const range = shoot + stages.length * f.range * (1 + gauss() * 0.05);
    const nMiss = misses.reduce((a, b) => a + b, 0);
    const penalty = disc === 'IN' ? nMiss * 60 : disc === 'SI' ? nMiss * 45 : nMiss * (24 + gauss() * 1.2);
    const gap = f.gap ?? 0;
    const total = gap + course + range + penalty;
    const r = { a: f.id, total, course, range, shoot, shootStages, misses, penalty };
    if (rnd() < 0.008) r.irm = 'DNF';
    return r;
  });
  results.sort((x, y) => (x.irm ? 1 : 0) - (y.irm ? 1 : 0) || x.total - y.total);
  const best = results[0].total;
  results.forEach((r, i) => {
    if (r.irm) { r.rank = null; r.pts = 0; return; }
    r.rank = i + 1;
    r.behind = round1(r.total - best);
    r.pts = pointsFor(r.rank);
    totals[g][r.a] = (totals[g][r.a] ?? 0) + r.pts;
  });
  return {
    id: `DEMO2627E${String(ev.index + 1).padStart(2, '0')}${g}${disc}`,
    eventId: `DEMO2627E${String(ev.index + 1).padStart(2, '0')}`,
    date: dayIndex,
    location: ev.location, nat: ev.nat, gender: g, discipline: disc, km: KM[g][disc],
    status: 'done', stages,
    results: results.map((r) => ({
      a: r.a, rank: r.rank, irm: r.irm ?? null, total: round1(r.total), behind: r.behind ?? null,
      course: round1(r.course), range: round1(r.range), shoot: round1(r.shoot),
      shootStages: r.shootStages.map(round1), misses: r.misses, pts: r.pts,
    })),
  };
}

EVENTS.forEach(([location, nat, start, discs], index) => {
  const ev = { location, nat, index };
  const done = index < DONE_EVENTS;
  let sprint = { M: null, W: null };
  discs.forEach((disc, d) => {
    for (const g of ['W', 'M']) {
      const date = new Date(`${start}T12:00:00Z`);
      date.setUTCDate(date.getUTCDate() + d + (index === 0 ? 1 : 0));
      const iso = date.toISOString().slice(0, 10);
      if (!done) {
        races.push({ id: `DEMO2627E${String(index + 1).padStart(2, '0')}${g}${disc}`, eventId: `DEMO2627E${String(index + 1).padStart(2, '0')}`,
          date: iso, location, nat, gender: g, discipline: disc, km: KM[g][disc], status: 'scheduled', stages: STAGES[disc], results: [] });
        continue;
      }
      const race = simulateRace(g, disc, ev, iso, sprint[g]);
      if (disc === 'SP') sprint[g] = race;
      races.push(race);
    }
  });
});

const out = {
  season: '2026/27', seasonId: '2627', source: 'demo',
  updated: new Date().toISOString(), athletes, races,
};
mkdirSync('data', { recursive: true });
writeFileSync('data/season.json', JSON.stringify(out));
console.log(`Demodata: ${races.filter((r) => r.status === 'done').length} avklarade lopp, ${races.length} totalt.`);
