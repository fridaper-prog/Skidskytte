// Statistikberäkningar på normaliserad säsongsdata (se README för format).

export const DISC = { SP: 'Sprint', PU: 'Jaktstart', IN: 'Distans', SI: 'Kort distans', MS: 'Masstart' };
export const DISC_SHORT = { SP: 'SP', PU: 'JS', IN: 'DI', SI: 'KD', MS: 'MS' };

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export { mean, median };

// Lägger till placering i spår/vall/skytte och delta mot bäst.
export function prepare(season) {
  season.relays ??= [];
  for (const race of season.races) {
    race.done = race.status === 'done' && race.results.length > 0;
    if (!race.results.length) continue;
    for (const key of ['course', 'range', 'shoot']) {
      const valid = race.results.filter((r) => r[key] != null && !r.irm).sort((a, b) => a[key] - b[key]);
      const best = valid[0]?.[key];
      valid.forEach((r, i) => {
        r[`${key}Rank`] = i > 0 && valid[i - 1][key] === r[key] ? valid[i - 1][`${key}Rank`] : i + 1;
        r[`${key}Behind`] = r[key] - best;
        r[`${key}Pct`] = best ? (r[key] / best - 1) * 100 : null;
      });
      race[`${key}Best`] = valid[0] ?? null;
    }
    // Varvtider: placering per varv och bästa varv.
    // Varvtider finns bara när loppets detaljfil är laddad; varvplaceringarna kan komma färdiga från datan.
    const nLaps = Math.max(0, ...race.results.map((r) => r.laps?.length ?? 0));
    race.lapBest = [];
    for (let i = 0; i < nLaps; i++) {
      const v = race.results.filter((r) => r.laps?.[i] != null && !r.irm).sort((a, b) => a.laps[i] - b.laps[i]);
      race.lapBest[i] = v[0] ? { a: v[0].a, t: v[0].laps[i] } : null;
      v.forEach((r, k) => { (r.lapRanks ??= [])[i] = k + 1; });
    }
    for (const r of race.results) {
      if (race.discipline === 'PU' && r.startOrder && r.rank) r.gain = r.startOrder - r.rank;
      const lr = r.lapRanks?.filter(Boolean);
      if (lr?.length) r.bestLapRank = Math.min(...lr);
    }
    race.winner = race.results.find((r) => r.rank === 1) ?? null;
  }
  return season;
}

export function racesFor(season, gender, disc) {
  return season.races.filter((r) => r.gender === gender && (!disc || r.discipline === disc));
}

function blank(id, athlete) {
  return {
    id, ...athlete, starts: 0, finishes: 0, pts: 0, wins: 0, podiums: 0, top10: 0, best: null,
    ranks: [], byDisc: {},
    shots: { P: { n: 0, h: 0 }, S: { n: 0, h: 0 } }, stages: 0, clean: 0,
    shootTimes: [], shootStageTimes: [], rangeStageTimes: [],
    courseRanks: [], coursePcts: [], courseWins: 0, courseTop10: 0,
    rangeRanks: [], shootRanks: [], cleanRaces: 0, cleanStreak: 0, curStreak: 0, timeline: [],
    proneShoot: [], standShoot: [], lastLapRanks: [], lapWins: 0, gains: [],
  };
}

// Sammanställer allt per åkare för en lista lopp (kronologiskt).
export function aggregate(season, races) {
  const map = new Map();
  const sorted = [...races].filter((r) => r.done).sort((a, b) => a.date.localeCompare(b.date));
  for (const race of sorted) {
    for (const r of race.results) {
      let s = map.get(r.a);
      if (!s) { s = blank(r.a, season.athletes[r.a]); map.set(r.a, s); }
      s.starts++;
      s.pts += r.pts || 0;
      const d = (s.byDisc[race.discipline] ??= { pts: 0, starts: 0, wins: 0, podiums: 0, ranks: [] });
      d.pts += r.pts || 0; d.starts++;
      if (r.rank) {
        s.finishes++; s.ranks.push(r.rank); d.ranks.push(r.rank);
        if (r.rank === 1) { s.wins++; d.wins++; }
        if (r.rank <= 3) { s.podiums++; d.podiums++; }
        if (r.rank <= 10) s.top10++;
        s.best = s.best == null ? r.rank : Math.min(s.best, r.rank);
      }
      const n = race.stages.length;
      if (r.misses?.length === n) {
        let raceMiss = 0;
        r.misses.forEach((m, i) => {
          const pos = race.stages[i];
          s.shots[pos].n += 5; s.shots[pos].h += 5 - m;
          s.stages++; raceMiss += m;
          if (m === 0) { s.clean++; s.curStreak++; s.cleanStreak = Math.max(s.cleanStreak, s.curStreak); } else s.curStreak = 0;
        });
        if (raceMiss === 0) s.cleanRaces++;
      }
      if (r.shoot != null) { s.shootStageTimes.push(r.shoot / n); s.shootTimes.push(r.shoot); }
      if (r.range != null) s.rangeStageTimes.push(r.range / n);
      if (r.courseRank) {
        s.courseRanks.push(r.courseRank); s.coursePcts.push(r.coursePct);
        if (r.courseRank === 1) s.courseWins++;
        if (r.courseRank <= 10) s.courseTop10++;
      }
      if (r.rangeRank) s.rangeRanks.push(r.rangeRank);
      r.shootStages?.forEach((t, i) => { if (t != null) (race.stages[i] === 'P' ? s.proneShoot : s.standShoot).push(t); });
      if (r.lapRanks?.length) { const last = r.lapRanks[r.lapRanks.length - 1]; if (last) s.lastLapRanks.push(last); s.lapWins += r.lapRanks.filter((x) => x === 1).length; }
      if (r.gain != null) s.gains.push(r.gain);
      if (r.shootRank) s.shootRanks.push(r.shootRank);
      s.timeline.push({ race, r, cum: s.pts });
    }
  }
  for (const s of map.values()) {
    const tot = s.shots.P.n + s.shots.S.n;
    s.shotsTotal = tot;
    s.hitPct = tot ? ((s.shots.P.h + s.shots.S.h) / tot) * 100 : null;
    s.pronePct = s.shots.P.n ? (s.shots.P.h / s.shots.P.n) * 100 : null;
    s.standPct = s.shots.S.n ? (s.shots.S.h / s.shots.S.n) * 100 : null;
    s.cleanPct = s.stages ? (s.clean / s.stages) * 100 : null;
    s.avgShoot = mean(s.shootStageTimes);
    s.bestShoot = s.shootStageTimes.length ? Math.min(...s.shootStageTimes) : null;
    s.avgRange = mean(s.rangeStageTimes);
    s.avgCourseRank = mean(s.courseRanks);
    s.medCoursePct = median(s.coursePcts);
    s.avgCoursePct = mean(s.coursePcts);
    s.avgRangeRank = mean(s.rangeRanks);
    s.avgRank = mean(s.ranks);
    s.avgProneShoot = mean(s.proneShoot);
    s.avgStandShoot = mean(s.standShoot);
    s.avgLastLap = mean(s.lastLapRanks);
    s.avgGain = mean(s.gains);
    s.totalGain = s.gains.length ? s.gains.reduce((a, b) => a + b, 0) : null;
    const recent = s.ranks.slice(-5);
    s.form = recent.length ? mean(recent) : null;
  }
  return map;
}

// Rangordnar med delade placeringar.
// dir: 'desc' (högst först) eller 'asc'. Poster utan värde tas bort.
export function ranked(list, key, dir = 'desc') {
  const sign = dir === 'asc' ? 1 : -1;
  const out = list.filter((s) => s[key] != null).map((s) => ({ ...s }))
    .sort((a, b) => sign * (a[key] - b[key]) || (b.wins ?? 0) - (a.wins ?? 0));
  out.forEach((s, i) => { s._rank = i > 0 && out[i - 1][key] === s[key] ? out[i - 1]._rank : i + 1; });
  return out;
}

export function standings(season, gender, disc) {
  const agg = aggregate(season, racesFor(season, gender, disc));
  const rows = [...agg.values()].map((s) => (disc ? { ...s, pts: s.byDisc[disc]?.pts ?? 0 } : s)).filter((s) => s.pts > 0);
  return ranked(rows, 'pts');
}

export function nations(season, gender) {
  const agg = aggregate(season, racesFor(season, gender));
  const by = new Map();
  for (const s of agg.values()) {
    const n = (by.get(s.nat) ?? { nat: s.nat, pts: 0, wins: 0, podiums: 0, athletes: 0, shotsN: 0, shotsH: 0, top: null });
    n.pts += s.pts; n.wins += s.wins; n.podiums += s.podiums; n.athletes++;
    n.shotsN += s.shotsTotal; n.shotsH += s.shots.P.h + s.shots.S.h;
    if (!n.top || s.pts > n.top.pts) n.top = s;
    by.set(s.nat, n);
  }
  for (const n of by.values()) n.hitPct = n.shotsN ? (n.shotsH / n.shotsN) * 100 : null;
  return ranked([...by.values()], 'pts');
}

// Kumulativa poäng per lopp för en åkare, med alla loppdatum som x-axel.
export function cumulative(season, gender, id) {
  const races = racesFor(season, gender).filter((r) => r.done).sort((a, b) => a.date.localeCompare(b.date));
  let cum = 0;
  return races.map((race, i) => {
    const r = race.results.find((x) => x.a === id);
    cum += r?.pts ?? 0;
    return { i, race, r, y: cum };
  });
}

// ---------- Stafetter ----------
// Grupp: 'M' (herrstafett), 'W' (damstafett), 'MX' (mixed + singelmixed).
export const RELAY_GROUP = { M: 'M', W: 'W', MX: 'MX', SMX: 'MX' };
export const RELAY_NAME = { M: 'Stafett herrar', W: 'Stafett damer', MX: 'Mixedstafett', SMX: 'Singelmixed' };

export function relaysFor(season, group) {
  return (season.relays ?? []).filter((r) => !group || RELAY_GROUP[r.category] === group);
}

const relayShooting = (res) => {
  let pen = 0, spare = 0, stages = 0, clean = 0;
  for (const leg of res.team) for (const s of leg.stages) { pen += s.pen; spare += s.spare; stages++; if (!s.pen && !s.spare) clean++; }
  return { pen, spare, stages, clean };
};
export { relayShooting };

// Stafettcupen per nation (poäng enligt samma skala som individuellt).
export function relayStandings(season, group) {
  const by = new Map();
  for (const race of relaysFor(season, group).filter((r) => r.status === 'done')) {
    for (const res of race.results) {
      const n = by.get(res.nat) ?? { nat: res.nat, pts: 0, wins: 0, podiums: 0, starts: 0, ranks: [], pen: 0, spare: 0, stages: 0, clean: 0, best: null };
      n.starts++; n.pts += res.pts || 0;
      if (res.rank) { n.ranks.push(res.rank); n.best = n.best == null ? res.rank : Math.min(n.best, res.rank); if (res.rank === 1) n.wins++; if (res.rank <= 3) n.podiums++; }
      const sh = relayShooting(res);
      n.pen += sh.pen; n.spare += sh.spare; n.stages += sh.stages; n.clean += sh.clean;
      by.set(res.nat, n);
    }
  }
  for (const n of by.values()) {
    n.avgRank = mean(n.ranks);
    n.sparePer = n.stages ? n.spare / n.stages : null;
    n.penPer = n.starts && n.stages ? n.pen / n.starts : null;
    n.cleanPct = n.stages ? (n.clean / n.stages) * 100 : null;
  }
  return ranked([...by.values()], 'pts');
}

// Per åkare: sträckor, skjutningar, extraskott och straffrundor.
export function relayAthletes(season, group) {
  const by = new Map();
  for (const race of relaysFor(season, group).filter((r) => r.status === 'done')) {
    for (const res of race.results) {
      for (const leg of res.team) {
        const a = by.get(leg.a) ?? { id: leg.a, nat: res.nat, legs: 0, stages: 0, spare: 0, pen: 0, clean: 0, best: null, wins: 0 };
        a.legs++;
        if (res.rank) { a.best = a.best == null ? res.rank : Math.min(a.best, res.rank); if (res.rank === 1) a.wins++; }
        for (const s of leg.stages) { a.stages++; a.spare += s.spare; a.pen += s.pen; if (!s.pen && !s.spare) a.clean++; }
        by.set(leg.a, a);
      }
    }
  }
  for (const a of by.values()) {
    a.sparePer = a.stages ? a.spare / a.stages : null;
    a.cleanPct = a.stages ? (a.clean / a.stages) * 100 : null;
  }
  return [...by.values()];
}
