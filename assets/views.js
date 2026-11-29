import { DISC, DISC_SHORT, RELAY_NAME, aggregate, cumulative, nations, prepare, racesFor, ranked, standings } from './stats.js';
import { barCell, el, esc, fmtBehind, fmtDate, fmtNum, fmtPct, fmtSec, fmtTime, lineChart, rankBadge, relayShotsHtml, shotsHtml, table } from './ui.js';
import { eloRanking, forecastTrack, lastStanding, simulateWorldCup } from './analysis.js';
import { A, F, G, SERIES, allSeasons, app, avatar, card, discAndMinFilters, discOptions, done, fieldPrev, fmtWhen, grid, hasAnalysis, header, href, isFav, later, minRacesDefault, nameOf, noAnalysisCard, photoOf, prevNote, raceLink, raceTitle, segmented, state, sw, tiles, time, toggleFav, who, whoPic, wp, wpNat } from './core.js';
import { fmtOdds, myRelays, newsList, pct0, raceForecast, relayItem, teamNames, viewPreview } from './views2.js';
import { careerCard, go, render, setGender, shareButton } from './app.js';
import { arenaCard, weatherCard } from './views3.js';

// ---------- Vyer ----------

function viewOverview() {
  const s = state.season, all = racesFor(s, state.gender), fin = done();
  const st = standings(s, state.gender);
  const agg = [...aggregate(s, all).values()];
  const min = minRacesDefault();
  const shooters = ranked(agg.filter((a) => a.stages >= min * 2), 'hitPct');
  const skiers = ranked(agg.filter((a) => a.courseRanks.length >= min).map((a) => ({ ...a, v: a.medCoursePct })), 'v', 'asc');
  const rangers = ranked(agg.filter((a) => a.rangeStageTimes.length >= min), 'avgRange', 'asc');
  const winners = ranked(agg, 'wins');
  const last = [...fin].sort((a, b) => b.date.localeCompare(a.date))[0];
  const next = all.filter((r) => !r.done).sort((a, b) => a.date.localeCompare(b.date))[0];

  app.append(header(`Världscupen ${s.season}`, `${fin.length} av ${all.length} individuella lopp avklarade för ${G()}.`, G()));
  const blocks = [];
  if (st[0]) {
    const lead = st[0], second = st[1];
    blocks.push(el(`<section class="card leader">
      <div class="leader-pic">${photoOf(lead.id) ? avatar(lead.id, 64) : '<div class="bib" aria-label="Gula nummerlappen">1</div>'}${photoOf(lead.id) ? '<span class="bib sm" aria-label="Gula nummerlappen">1</span>' : ''}</div>
      <div><p class="eyebrow">Bär gula nummerlappen</p><div class="who"><a href="${href('akare', lead.id)}">${esc(nameOf(lead.id))}</a></div>
      <div class="meta">${esc(lead.nat)} · ${lead.wins} segrar · ${lead.podiums} pallar</div></div>
      <div class="pts">${lead.pts}<small>${second ? `${lead.pts - second.pts} p före ${esc(nameOf(second.id))}` : 'poäng'}</small></div>
    </section>`));
  }
  const favs = [...state.favs].filter((id) => A(id)?.gender === state.gender || !A(id)?.gender);
  if (favs.length) {
    const rows = favs.map((id) => {
      const s2 = agg.find((x) => x.id === id);
      const last = s2?.timeline.at(-1);
      return { id, rank: st.find((x) => x.id === id)?._rank ?? null, pts: s2?.pts ?? 0, last, form: s2?.form ?? null };
    });
    blocks.push(card('Dina favoriter', table({
      rows, sortKey: 'rank', asc: true,
      cols: [
        { key: 'id', label: 'Åkare', html: (r) => whoPic(r.id), sort: false },
        { key: 'rank', label: 'VC', r: true, html: (r) => (r.rank ? `${r.rank}:a` : '–'), asc: true },
        { key: 'pts', label: 'Poäng', r: true },
        { key: 'form', label: 'Form', r: true, html: (r) => fmtNum(r.form), asc: true },
        { key: 'last', label: 'Senast', html: (r) => (r.last ? `${r.last.r.rank ? `${r.last.r.rank}:a` : esc(r.last.r.irm ?? '')} <span class="muted">${esc(r.last.race.location)} ${DISC[r.last.race.discipline]?.toLowerCase() ?? ''}</span>` : '–'), sort: false },
      ],
    }), 'Stjärnmärk åkare på deras profilsida'));
  }
  const swe = st.find((x) => x.nat === 'SWE');
  blocks.push(tiles([
    ['Bästa svensk', swe ? `${swe._rank}:a` : '–', swe ? `${esc(nameOf(swe.id))} · ${swe.pts} p` : 'ingen med poäng än'],
    ['Träffsäkrast', shooters[0] ? fmtPct(shooters[0].hitPct) : '–', shooters[0] ? esc(nameOf(shooters[0].id)) : ''],
    ...(hasAnalysis() ? [
      ['Snabbast i spåret', skiers[0] ? `+${fmtNum(skiers[0].v)}%` : '–', skiers[0] ? esc(nameOf(skiers[0].id)) : ''],
      ['Snabbast på vallen', rangers[0] ? fmtSec(rangers[0].avgRange) : '–', rangers[0] ? `${esc(nameOf(rangers[0].id))} · per serie` : ''],
    ] : []),
    ['Flest segrar', winners[0]?.wins || '–', winners[0]?.wins ? esc(nameOf(winners[0].id)) : ''],
  ]));
  const stand = card('Världscupen', table({
    rows: sw(st), limit: 10, sortKey: 'pts', stick: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => (r._rank === 1 ? '<span class="bib sm">1</span>' : rankBadge(r._rank)), asc: true },
      { key: 'name', label: 'Åkare', html: (r) => whoPic(r.id), val: (r) => nameOf(r.id) },
      { key: 'pts', label: 'Poäng', r: true, html: (r) => time(r.pts) },
      { key: 'gap', label: 'Efter', r: true, html: (r) => (r.pts === st[0].pts ? '' : `−${st[0].pts - r.pts}`), sort: false },
    ],
  }), `<a href="#stallning">Hela ställningen</a>`);
  const latest = last && card(`Senast · ${esc(last.location)}`, table({
    rows: last.results.filter((r) => r.rank), limit: 10, sortKey: 'rank', asc: true, stick: true,
    cols: [
      { key: 'rank', label: '#', html: (r) => rankBadge(r.rank), asc: true },
      { key: 'a', label: 'Åkare', html: (r) => who(r.a), sort: false },
      { key: 'misses', label: 'Skytte', html: (r) => shotsHtml(r.misses, last.stages), sort: false, cls: 'hide-sm' },
      { key: 'behind', label: 'Tid', r: true, html: (r) => time(r.rank === 1 ? fmtTime(r.total) : fmtBehind(r.behind)), asc: true },
    ],
  }), `${raceTitle(last)} · <a href="${href('tavling', last.id)}">Hela loppet</a>`);
  blocks.push(grid(stand, latest));
  const newsItems = (state.news?.items ?? []).filter((n) => !state.swe || n.lang === 'sv');
  if (newsItems.length) blocks.push(card('Senaste nyheterna', newsList(newsItems.slice(0, 6)), '<a href="#nyheter">Alla nyheter</a>'));
  const shoot = card('Bäst skytte', table({
    rows: shooters, limit: 5, sortKey: 'hitPct',
    cols: [
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), sort: false },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => time(fmtPct(r.hitPct)) },
      { key: 'pronePct', label: 'L', r: true, html: (r) => fmtPct(r.pronePct, 0) + wp(r.id, 'pronePct', (v) => fmtPct(v, 0)) },
      { key: 'standPct', label: 'S', r: true, html: (r) => fmtPct(r.standPct, 0) + wp(r.id, 'standPct', (v) => fmtPct(v, 0)) },
    ],
  }), '<a href="#skytte">Mer skytte</a>');
  const ski = card('Snabbast i spåret', table({
    rows: skiers, limit: 5, sortKey: 'v', asc: true,
    cols: [
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), sort: false },
      { key: 'v', label: 'Efter bästa', r: true, html: (r) => time(`+${fmtNum(r.v)}%`), asc: true },
      { key: 'courseWins', label: 'Bästa åktid', r: true },
    ],
  }), '<a href="#spar">Mer om spåret</a>');
  const lastRelay = myRelays().filter((r) => r.status === 'done').sort((a, b) => (b.start || b.date).localeCompare(a.start || a.date))[0];
  const relayCard = lastRelay && card(`Senaste stafett · ${esc(lastRelay.location)}`, table({
    rows: lastRelay.results.filter((r) => r.rank), limit: 5, sortKey: 'rank', asc: true,
    cols: [
      { key: 'rank', label: '#', html: (r) => rankBadge(r.rank), asc: true },
      { key: 'nat', label: 'Lag', html: (r) => `<b>${esc(r.nat)}</b><span class="team">${teamNames(r)}</span>`, sort: false },
      ...(lastRelay.results.some((r) => r.total != null) ? [{ key: 'total', label: 'Tid', r: true, html: (r) => time(r.rank === 1 ? fmtTime(r.total) : fmtBehind(r.behind)), sort: false }] : []),
    ],
  }), `${RELAY_NAME[lastRelay.category]} · <a href="${href('stafett', lastRelay.id)}">Hela stafetten</a>`);
  blocks.push(grid(shoot, hasAnalysis() ? ski : relayCard || null));
  if (hasAnalysis() && relayCard) blocks.push(relayCard);
  if (next) {
    const fav = raceForecast(next).slice(0, 3);
    blocks.unshift(card(next.live ? 'Pågår nu' : 'Nästa lopp', `<a class="race-item" href="${href('tavling', next.id)}"><span class="when">${fmtWhen(next)}</span><span class="what">${esc(next.location)} · ${esc(raceTitle(next))}</span>${next.live ? '<span class="badge live">Pågår</span>' : `<span class="badge next">${next.startList ? 'Startlista klar' : 'Kommande'}</span>`}</a>
      ${fav.length ? `<div style="margin-top:10px;display:grid;gap:4px">${fav.map((f, i) => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${i + 1}. ${who(f.a)}</span><span class="muted">${pct0(f.win)} · odds ${fmtOdds(f.win)}</span></div>`).join('')}<a href="${href('tavling', next.id)}" style="font-size:14px;margin-top:4px">Favoriter och startlista</a></div>` : ''}`, '<a href="#tavlingar">Hela kalendern</a>'));
  }
  app.append(el('<div class="stack"></div>'));
  app.lastChild.append(...blocks);
}

function viewStandings() {
  const f = F('stallning');
  const disc = f.d;
  app.append(header('Världscupställning', `${disc ? DISC[disc] : 'Totalt'} · världscuppoäng från individuella lopp.`, G()));
  const st = standings(state.season, state.gender, disc || undefined);
  const leader = st[0]?.pts ?? 0;
  const out = el('<div class="stack"></div>');
  const fl = el('<div class="filters"></div>');
  fl.append(segmented(discOptions(), disc, (v) => { f.d = v; render(false); }));
  out.append(fl);
  if (st.length && done().length > 1) {
    const top = st.slice(0, 3);
    const curves = top.map((s) => cumulative(state.season, state.gender, s.id).filter((p) => !disc || p.race.discipline === disc));
    const acc = top.map(() => 0);
    const vals = top.map((_, k) => curves[k].map((p) => (acc[k] += p.r?.pts ?? 0)));
    out.append(card('Poängutveckling, topp 3', lineChart({
      labels: curves[0].map((p) => fmtDate(p.race.date)),
      series: top.map((s, k) => ({ name: nameOf(s.id), color: SERIES[k], values: vals[k] })),
      tipTitle: (i) => `${curves[0][i].race.location} · ${raceTitle(curves[0][i].race)}`,
      tipValue: (k, i) => `${vals[k][i]} p${curves[k][i].r?.rank ? ` (${curves[k][i].r.rank}:a, +${curves[k][i].r.pts})` : ' (ej start)'}`,
    })));
  }
  const discCols = disc ? [] : discOptions(false).map(([k]) => ({ key: `d_${k}`, label: DISC_SHORT[k] ?? k, r: true, cls: 'hide-sm', val: (r) => r.byDisc[k]?.pts ?? 0, html: (r) => r.byDisc[k]?.pts ?? '' }));
  if (!disc && state.isCurrent !== false && racesFor(state.season, state.gender).some((r) => !r.done)) {
    const sim = card('Chans att vinna världscupen', '<p class="muted" style="margin:0">Räknar…</p>', '<a href="#odds">Alla odds</a>');
    out.append(sim);
    later('wcsim', () => simulateWorldCup(state.season, state.gender, { prior: state.prior }), (res) => {
      sim.querySelector('p')?.remove();
      sim.querySelector('.tbl-wrap')?.parentElement.remove();
      sim.append(table({
        rows: sw(res.rows.filter((r) => r.title >= 0.005 || r.top3 >= 0.02)).slice(0, 15), sortKey: 'title', stick: true,
        cols: [
          { key: 'n', label: '#', html: (r, i) => i + 1, sort: false },
          { key: 'id', label: 'Åkare', html: (r) => whoPic(r.id), sort: false },
          { key: 'title', label: 'Vinner', r: true, html: (r) => time(pct0(r.title)) },
          { key: 'top3', label: 'Topp 3', r: true, html: (r) => pct0(r.top3) },
          { key: 'pts', label: 'Poäng nu', r: true },
          { key: 'expPts', label: 'Väntat slut', r: true, html: (r) => Math.round(r.expPts) },
        ],
      }));
      sim.append(el(`<p class="muted" style="margin:8px 0 0;font-size:13px">${res.racesLeft} lopp kvar. Resten av säsongen spelas 800 gånger med prognosmodellen. Ju fler lopp som körs, desto säkrare blir siffrorna.</p>`));
    });
  }
  out.append(card('Ställning', table({
    rows: sw(st), sortKey: 'pts', stick: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => (r._rank === 1 ? `<span class="bib sm" title="${disc ? 'Röda nummerlappen' : 'Gula nummerlappen'}" style="${disc ? 'background:var(--miss);color:#fff' : ''}">1</span>` : rankBadge(r._rank)), asc: true },
      { key: 'name', label: 'Åkare', html: (r) => whoPic(r.id), val: (r) => nameOf(r.id) },
      { key: 'pts', label: 'Poäng', r: true, html: (r) => time(r.pts) },
      { key: 'gap', label: 'Efter', r: true, val: (r) => leader - r.pts, html: (r) => (r.pts === leader ? '' : `−${leader - r.pts}`), asc: true },
      ...discCols,
      { key: 'wins', label: 'Segrar', r: true },
      { key: 'podiums', label: 'Pallar', r: true },
      { key: 'form', label: 'Form', r: true, html: (r) => fmtNum(r.form), asc: true },
      { key: 'top10', label: 'Topp 10', r: true, cls: 'hide-sm' },
      { key: 'starts', label: 'Starter', r: true, cls: 'hide-sm' },
      { key: 'avgRank', label: 'Snittplac.', r: true, html: (r) => fmtNum(r.avgRank) + wp(r.id, 'avgRank', fmtNum, disc), asc: true, cls: 'hide-sm' },
    ],
  }), disc ? 'Röda nummerlappen bärs av disciplinledaren' : 'Gula nummerlappen bärs av totalledaren'));
  app.append(out);
}

function viewCalendar() {
  const races = [...racesFor(state.season, state.gender), ...myRelays().map((r) => ({ ...r, relay: true }))]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || ''));
  app.append(header('Tävlingar', 'Säsongens världscuplopp, stafetter inräknade.', G()));
  if (done().length) {
    const pc = card('Så träffade prognosen', '<p class="muted" style="margin:0">Räknar…</p>', 'Modellens bedömning före varje avgjort lopp');
    app.append(pc);
    later('track', () => forecastTrack(state.season, state.gender, state.prior), (tr) => {
      const n = tr.length, fav = tr.filter((t) => t.favWon).length, top5 = tr.filter((t) => t.winnerModelRank >= 1 && t.winnerModelRank <= 5).length;
      const avg = tr.reduce((a, t) => a + t.winnerProb, 0) / (n || 1), pod = tr.reduce((a, t) => a + t.podiumHits, 0);
      pc.querySelector('p')?.remove();
      pc.append(tiles([
        ['Favoriten vann', `${fav} av ${n}`, 'modellens största favorit'],
        ['Vinnaren i topp 5', `${top5} av ${n}`, 'bland modellens favoriter'],
        ['Vinnarens chans', pct0(avg), 'i snitt före loppet'],
        ['Rätt på pallen', `${pod} av ${n * 3}`, 'modellens topp 3 som tog pall'],
      ]));
    });
    app.append(el('<div style="height:20px"></div>'));
  }
  const nextId = races.find((r) => (r.relay ? r.status !== 'done' : !r.done))?.id;
  const byEvent = new Map();
  for (const r of races) { if (!byEvent.has(r.eventId)) byEvent.set(r.eventId, []); byEvent.get(r.eventId).push(r); }
  const out = el('<div class="stack" style="gap:24px"></div>');
  for (const list of byEvent.values()) {
    const ev = el(`<section class="event"><div class="event-head"><h2>${esc(list[0].location)}</h2><span class="nat">${esc(list[0].nat ?? '')}</span><span class="muted">${fmtDate(list[0].date)}–${fmtDate(list.at(-1).date)}</span></div></section>`);
    ev.insertAdjacentHTML('beforeend', list.map((r) => (r.relay ? relayItem(r, false) : `<a class="race-item" href="${href('tavling', r.id)}">
      <span class="when">${fmtWhen(r)}</span><span class="what">${esc(raceTitle(r))}</span>
      ${r.done && r.winner ? `<span class="win"><span class="dot-gold"></span>${esc(nameOf(r.winner.a))}</span>` : r.status === 'live' ? '<span class="badge live">Pågår</span>' : `<span class="badge${r.id === nextId ? ' next' : ''}">${r.id === nextId ? 'Nästa' : 'Kommande'}</span>`}
    </a>`)).join(''));
    out.append(ev);
  }
  if (!races.length) out.append(el('<p class="muted">Inga lopp i kalendern ännu.</p>'));
  app.append(out);
}

function viewRace(id) {
  const race = [...state.season.races, ...(state.season.champ?.races ?? [])].find((r) => r.id === id);
  if (!race) { app.append(el('<p>Loppet hittades inte. <a href="#tavlingar">Till kalendern</a></p>')); return; }
  if (race.gender !== state.gender) setGender(race.gender, false);
  const liveInfo = race.live ? ` · <span class="live-dot"></span><b>Live</b>, uppdaterad ${new Date(race.liveUpdated).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })}` : '';
  app.append(header(`${esc(race.location)} · ${esc(raceTitle(race))}`, `${fmtDate(race.date, true)}${race.start ? ` · ${new Date(`${race.start}Z`).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })}` : ''} · skjutning ${race.stages.map((p) => (p === 'P' ? 'L' : 'S')).join('-')}${liveInfo}`, race.gender === 'M' ? 'Herrar' : 'Damer'));
  if (!race.results.length) { viewPreview(race); return; }
  // Hämta varvtider och vall per serie för loppet (egen fil) första gången det öppnas.
  if (race.detail && !race.detailLoaded) {
    race.detailLoaded = true;
    fetch(`data/races/${encodeURIComponent(race.id)}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return;
      for (const r of race.results) if (d[r.a]) Object.assign(r, d[r.a]);
      prepare(state.season);
      if (location.hash === `#tavling-${race.id}`) render(false);
    }).catch(() => {});
  }
  const res = race.results;
  const out = el('<div class="stack"></div>');
  out.append(shareButton(`${race.location} · ${raceTitle(race)} ${race.gender === 'M' ? 'herrar' : 'damer'}`));
  const wx = weatherCard(race);
  if (wx) out.append(wx);
  const podium = res.filter((r) => r.rank && r.rank <= 3).sort((a, b) => a.rank - b.rank);
  if (podium.length) {
    const C = ['var(--gold)', 'var(--silver)', 'var(--bronze)'], L = race.live ? ['Leder', '2:a', '3:a'] : ['Guld', 'Silver', 'Brons'];
    out.append(el(`<div class="podium">${podium.map((r) => `<div class="pod" style="--c:${C[r.rank - 1]}">
      <div class="place">${L[r.rank - 1]}</div><div class="pod-pic">${avatar(r.a, 44)}</div><div class="who">${who(r.a)}</div>
      <div class="time">${r.rank === 1 ? fmtTime(r.total) : fmtBehind(r.behind)}</div>${shotsHtml(r.misses, race.stages)}</div>`).join('')}</div>`));
  }
  const shotsN = res.filter((r) => r.misses?.length).length * race.stages.length * 5;
  const missN = res.reduce((a, r) => a + (r.misses?.reduce((x, y) => x + y, 0) ?? 0), 0);
  const clean = res.filter((r) => r.misses?.length && r.misses.every((m) => m === 0));
  const analysis = res.some((r) => r.course != null || r.range != null);
  if (race.done) {
    const note = el('<p class="muted" style="margin:0;font-size:14px"></p>');
    out.append(note);
    later('track', () => forecastTrack(state.season, race.gender, state.prior), (tr) => {
      const t = tr.find((x) => x.race.id === race.id);
      if (t) note.innerHTML = `Före loppet var <b>${esc(nameOf(t.favorite))}</b> modellens favorit. ${t.favWon ? 'Favoriten vann.' : `Vinnaren ${esc(nameOf(t.winner))} hade ${pct0(t.winnerProb)} chans (modellens ${t.winnerModelRank}:a).`}`;
    });
  }
  if (analysis) out.append(tiles([
    ['Bästa åktid', race.courseBest ? fmtTime(race.courseBest.course) : '–', race.courseBest ? esc(nameOf(race.courseBest.a)) : ''],
    ['Bästa vallentid', race.rangeBest ? fmtTime(race.rangeBest.range) : '–', race.rangeBest ? esc(nameOf(race.rangeBest.a)) : ''],
    ['Snabbast på mattan', race.shootBest ? fmtTime(race.shootBest.shoot) : '–', race.shootBest ? esc(nameOf(race.shootBest.a)) : ''],
    ['Fältets träff', shotsN ? fmtPct(((shotsN - missN) / shotsN) * 100) : '–', `${clean.length} med fullt skytte`],
  ]));
  else out.append(tiles([
    ['Startande', res.length, `${res.filter((r) => r.rank).length} i mål`],
    ['Fältets träff', shotsN ? fmtPct(((shotsN - missN) / shotsN) * 100) : '–', `${res.filter((r) => r.misses?.length).length} åkare med skytte`],
    ['Fullt skytte', clean.length, clean.slice(0, 3).map((r) => esc(nameOf(r.a))).join(', ')],
  ]));
  if (race.live) {
    // Ute på banan: senaste passage (mellantid), placering där och skytte hittills.
    const onCourse = res.filter((r) => r.live).sort((x, y) => (y.live.km ?? 0) - (x.live.km ?? 0) || (x.live.rank ?? 999) - (y.live.rank ?? 999));
    if (onCourse.length) out.append(card(`På banan · ${onCourse.length}`, table({
      rows: sw(onCourse), limit: 25,
      cols: [
        { key: 'a', label: 'Åkare', html: (r) => whoPic(r.a), val: (r) => nameOf(r.a) },
        { key: 'km', label: 'Läge', r: true, html: (r) => (r.live.shooting ? '<span class="live-dot"></span>Skjuter' : r.live.km != null ? `${fmtNum(r.live.km)} km<br><span class="muted">${r.live.rank ?? '–'}:a ${r.live.rank === 1 ? '' : esc(r.live.behind ?? '')}</span>` : '–'), val: (r) => r.live.km },
        { key: 'misses', label: 'Skytte', html: (r) => shotsHtml(r.misses, race.stages.slice(0, r.misses?.length ?? 0)), val: (r) => r.misses?.reduce((a, b) => a + b, 0), asc: true },
      ],
    }), 'Placering och tid vid senaste mellantid · uppdateras varje minut'));
  }
  const rows = (race.live ? res.filter((r) => r.rank || (r.irm && !r.live)) : res).map((r) => ({ ...r, missTot: r.misses?.reduce((x, y) => x + y, 0) ?? null }));
  out.append(card(race.live ? 'I mål' : 'Resultat', table({
    rows: sw(rows), sortKey: 'rank', asc: true, stick: true,
    cols: [
      { key: 'rank', label: '#', html: (r) => (r.rank ? rankBadge(r.rank) : `<span class="irm">${esc(r.irm ?? '')}</span>`), asc: true },
      { key: 'a', label: 'Åkare', html: (r) => whoPic(r.a), val: (r) => nameOf(r.a) },
      { key: 'total', label: 'Tid', r: true, html: (r) => time(r.rank === 1 ? fmtTime(r.total) : r.rank ? fmtBehind(r.behind) : ''), asc: true },
      { key: 'misses', label: 'Skytte', html: (r) => shotsHtml(r.misses, race.stages), val: (r) => r.missTot, asc: true },
      ...(analysis ? [
        { key: 'course', label: 'Åktid', r: true, html: (r) => (r.course ? `${time(fmtTime(r.course))} <span class="muted">${r.courseRank}</span>` : '–'), asc: true },
        { key: 'range', label: 'Vallen', r: true, html: (r) => (r.range ? `${time(fmtTime(r.range))} <span class="muted">${r.rangeRank}</span>` : '–'), asc: true },
        { key: 'shoot', label: 'Mattan', r: true, html: (r) => (r.shoot ? `${time(fmtTime(r.shoot))} <span class="muted">${r.shootRank}</span>` : '–'), asc: true },
      ] : []),
      ...(race.discipline === 'PU' && rows.some((r) => r.gain != null) ? [{ key: 'gain', label: '+/−', r: true, html: (r) => (r.gain == null ? '' : `<span class="${r.gain > 0 ? 'up' : r.gain < 0 ? 'down' : 'muted'}">${r.gain > 0 ? '+' : r.gain < 0 ? '−' : '±'}${Math.abs(r.gain)}</span>`) }] : []),
      { key: 'pts', label: 'VC-p', r: true },
    ],
  }), analysis ? `Små siffror = placering i momentet.${race.discipline === 'PU' ? ' +/− = placeringar vunna från start.' : ''} Tryck på en rubrik för att sortera.` : 'Tryck på en rubrik för att sortera.'));
  const lapRows = rows.filter((r) => r.laps?.some((x) => x != null));
  if (lapRows.length) {
    const nLaps = race.lapBest.length;
    out.append(card('Varvtider', table({
      rows: sw(lapRows), sortKey: 'rank', asc: true, stick: true, limit: 30,
      cols: [
        { key: 'rank', label: '#', html: (r) => rankBadge(r.rank), asc: true },
        { key: 'a', label: 'Åkare', html: (r) => who(r.a), val: (r) => nameOf(r.a) },
        ...Array.from({ length: nLaps }, (_, i) => ({
          key: `lap${i}`, label: `Varv ${i + 1}`, r: true, asc: true, val: (r) => r.laps?.[i],
          html: (r) => (r.laps?.[i] == null ? '–' : `<span class="${r.lapRanks?.[i] === 1 ? 'best-cell' : ''}">${fmtTime(r.laps[i])}</span> <span class="muted">${r.lapRanks?.[i] ?? ''}</span>`),
        })),
        { key: 'bestLapRank', label: 'Bästa', r: true, asc: true, cls: 'hide-sm' },
      ],
    }), 'Snabbaste tid på varvet i fetstil · liten siffra = placering på varvet'));
  }
  const stageRows = rows.filter((r) => r.shootStages?.some((x) => x != null));
  if (stageRows.length) {
    out.append(card('Skjutning serie för serie', table({
      rows: sw(stageRows), sortKey: 'shoot', asc: true, stick: true, limit: 30,
      cols: [
        { key: 'rank', label: '#', html: (r) => rankBadge(r.rank), asc: true },
        { key: 'a', label: 'Åkare', html: (r) => who(r.a), val: (r) => nameOf(r.a) },
        ...race.stages.map((pos, i) => ({
          key: `st${i}`, label: `${i + 1}: ${pos === 'P' ? 'L' : 'S'}`, r: true, asc: true, val: (r) => r.shootStages?.[i],
          html: (r) => `${fmtSec(r.shootStages?.[i])} <span class="muted">${r.misses?.[i] ? `${r.misses[i]} bom` : ''}</span>`,
        })),
        { key: 'shoot', label: 'Totalt', r: true, html: (r) => time(fmtTime(r.shoot)), asc: true },
      ],
    }), 'Tid på skjutmattan per serie, och antal bom'));
  }
  app.append(out);
}

function viewShooting() {
  const f = F('skytte');
  const disc = f.d, min = f.min || minRacesDefault();
  app.append(header('Skytte', `Träffprocent, nollor och tid på mattan${disc ? ` i ${DISC[disc].toLowerCase()}` : ''}.`, G()));
  const agg = [...aggregate(state.season, racesFor(state.season, state.gender, disc || undefined)).values()].filter((a) => a.starts >= min && a.stages);
  const best = ranked(agg, 'hitPct');
  const fast = ranked(agg.filter((a) => a.avgShoot != null), 'avgShoot', 'asc');
  const streak = ranked(agg, 'cleanStreak')[0];
  const sum = (k) => agg.reduce((x, a) => x + k(a), 0);
  const pN = sum((a) => a.shots.P.n), sN = sum((a) => a.shots.S.n), pH = sum((a) => a.shots.P.h), sH = sum((a) => a.shots.S.h);
  const out = el('<div class="stack"></div>');
  out.append(discAndMinFilters('skytte'), tiles([
    ['Fältet totalt', fmtPct(((pH + sH) / (pN + sN || 1)) * 100), `${(pN + sN).toLocaleString('sv')} skott${fieldPrev('all', disc)}`],
    ['Liggande', fmtPct((pH / (pN || 1)) * 100), `fältets snitt${fieldPrev('P', disc)}`],
    ['Stående', fmtPct((sH / (sN || 1)) * 100), `fältets snitt${fieldPrev('S', disc)}`],
    ['Längsta nollsvit', streak?.cleanStreak ?? '–', streak ? `serier i rad · ${esc(nameOf(streak.id))}` : ''],
  ]));
  out.append(card('Träffsäkerhet', table({
    rows: sw(best), sortKey: 'hitPct', stick: true, limit: 30,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'hitPct', label: 'Träff', html: (r) => barCell(r.hitPct, 100, fmtPct(r.hitPct) + wp(r.id, 'hitPct', fmtPct, disc)) },
      { key: 'pronePct', label: 'Ligg', r: true, html: (r) => fmtPct(r.pronePct) + wp(r.id, 'pronePct', fmtPct, disc) },
      { key: 'standPct', label: 'Stå', r: true, html: (r) => fmtPct(r.standPct) + wp(r.id, 'standPct', fmtPct, disc) },
      { key: 'cleanPct', label: 'Nollor', r: true, html: (r) => fmtPct(r.cleanPct, 0) + wp(r.id, 'cleanPct', (v) => fmtPct(v, 0), disc) },
      { key: 'cleanStreak', label: 'Nollsvit', r: true },
      { key: 'cleanRaces', label: 'Fullt', r: true, cls: 'hide-sm' },
      { key: 'shotsTotal', label: 'Skott', r: true, cls: 'hide-sm' },
    ],
  }), [`Minst ${min} lopp · Nollor = andel serier utan bom`, prevNote()].filter(Boolean).join(' · ')));
  const ls = lastStanding(state.season, state.gender).filter((a) => a.races >= Math.max(1, Math.ceil(min / 2)));
  if (ls.length) {
    out.append(card('Sista ståendet', table({
      rows: sw(ls), sortKey: 'lastPct', stick: true, limit: 15,
      cols: [
        { key: 'races', label: 'Lopp', r: true },
        { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
        { key: 'lastPct', label: 'Träff sista', r: true, html: (r) => time(fmtPct(r.lastPct, 0)) },
        { key: 'otherPct', label: 'Övriga serier', r: true, html: (r) => fmtPct(r.otherPct, 0) },
        { key: 'diff', label: 'Skillnad', r: true, html: (r) => (r.diff == null ? '–' : `<span class="${r.diff > 0 ? 'up' : r.diff < 0 ? 'down' : 'muted'}">${r.diff > 0 ? '+' : r.diff < 0 ? '−' : '±'}${fmtNum(Math.abs(r.diff), 0)}</span>`) },
        { key: 'cleanPct', label: 'Nolla', r: true, html: (r) => fmtPct(r.cleanPct, 0) },
      ],
    }), 'Sista skjutningen i jaktstart och masstart, där loppen ofta avgörs. Skillnad = procentenheter mot åkarens övriga serier'));
  }
  out.append(card('Snabbast på mattan', table({
    rows: sw(fast), limit: 15, sortKey: 'avgShoot', asc: true, stick: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'avgShoot', label: 'Snitt', r: true, html: (r) => time(fmtSec(r.avgShoot)) + wp(r.id, 'avgShoot', fmtSec, disc), asc: true },
      { key: 'avgProneShoot', label: 'Ligg', r: true, html: (r) => fmtSec(r.avgProneShoot), asc: true },
      { key: 'avgStandShoot', label: 'Stå', r: true, html: (r) => fmtSec(r.avgStandShoot), asc: true },
      { key: 'bestShoot', label: 'Bästa', r: true, html: (r) => fmtSec(r.bestShoot), asc: true, cls: 'hide-sm' },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) + wp(r.id, 'hitPct', fmtPct, disc) },
    ],
  }), ['Tid på skjutmattan per serie', prevNote()].filter(Boolean).join(' · ')));
  app.append(out);
}

function viewCourse() {
  const f = F('spar');
  const disc = f.d, min = f.min || minRacesDefault();
  app.append(header('Spåret', `Åktid utan vallen och straffrundor${disc ? `, ${DISC[disc].toLowerCase()}` : ''}.`, G()));
  if (!hasAnalysis()) { app.append(noAnalysisCard('Åktider')); return; }
  const races = racesFor(state.season, state.gender, disc || undefined);
  const agg = ranked([...aggregate(state.season, races).values()].filter((a) => a.courseRanks.length >= min), 'medCoursePct', 'asc');
  const maxPct = Math.max(...agg.map((a) => a.medCoursePct), 1);
  const out = el('<div class="stack"></div>');
  out.append(discAndMinFilters('spar'));
  out.append(card('Rankning på åktid', table({
    rows: sw(agg), sortKey: 'medCoursePct', asc: true, stick: true, limit: 30,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'medCoursePct', label: 'Efter bästa', html: (r) => barCell(r.medCoursePct, maxPct, `+${fmtNum(r.medCoursePct)}%` + wp(r.id, 'medCoursePct', (v) => `+${fmtNum(v)}%`, disc)), asc: true },
      { key: 'avgCourseRank', label: 'Snittplac.', r: true, html: (r) => fmtNum(r.avgCourseRank) + wp(r.id, 'avgCourseRank', fmtNum, disc), asc: true },
      { key: 'courseWins', label: 'Bäst', r: true },
      { key: 'avgLastLap', label: 'Sista varvet', r: true, html: (r) => fmtNum(r.avgLastLap), asc: true },
      { key: 'lapWins', label: 'Varvsegrar', r: true, cls: 'hide-sm' },
      { key: 'courseTop10', label: 'Topp 10', r: true, cls: 'hide-sm' },
      { key: 'n', label: 'Lopp', r: true, val: (r) => r.courseRanks.length, html: (r) => r.courseRanks.length, cls: 'hide-sm' },
    ],
  }), ['Median av procent efter loppets bästa åktid · Sista varvet = snittplacering på sista varvet', prevNote()].filter(Boolean).join(' · ')));
  const per = races.filter((r) => r.done && r.courseBest).sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
    const second = r.results.find((x) => x.courseRank === 2);
    return { race: r, best: r.courseBest, margin: second ? second.course - r.courseBest.course : null };
  });
  out.append(card('Bästa åktid per lopp', table({
    rows: per,
    cols: [
      { key: 'date', label: 'Datum', val: (r) => r.race.date, html: (r) => fmtDate(r.race.date) },
      { key: 'race', label: 'Lopp', html: (r) => raceLink(r.race), sort: false },
      { key: 'who', label: 'Snabbast', html: (r) => who(r.best.a), sort: false },
      { key: 'time', label: 'Åktid', r: true, html: (r) => time(fmtTime(r.best.course)), sort: false },
      { key: 'margin', label: 'Marginal', r: true, html: (r) => fmtBehind(r.margin) },
      { key: 'res', label: 'Slutplac.', r: true, html: (r) => r.best.rank ?? '', val: (r) => r.best.rank, asc: true },
    ],
  })));
  app.append(out);
}

function viewRange() {
  const f = F('vallen');
  const disc = f.d, min = f.min || minRacesDefault();
  app.append(header('Vallen', 'Rangetime: tiden från att åkaren går in på skjutvallen tills hen lämnar den, per serie.', G()));
  if (!hasAnalysis()) { app.append(noAnalysisCard('Vallentider')); return; }
  const races = racesFor(state.season, state.gender, disc || undefined);
  const agg = ranked([...aggregate(state.season, races).values()].filter((a) => a.rangeStageTimes.length >= min), 'avgRange', 'asc');
  const out = el('<div class="stack"></div>');
  out.append(discAndMinFilters('vallen'));
  out.append(card('Snabbast genom vallen', table({
    rows: sw(agg), sortKey: 'avgRange', asc: true, stick: true, limit: 30,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'avgRange', label: 'Vallen', r: true, html: (r) => time(fmtSec(r.avgRange)) + wp(r.id, 'avgRange', fmtSec, disc), asc: true },
      { key: 'avgShoot', label: 'Mattan', r: true, html: (r) => fmtSec(r.avgShoot) + wp(r.id, 'avgShoot', fmtSec, disc), asc: true },
      { key: 'in', label: 'In/ut', r: true, val: (r) => (r.avgShoot != null ? r.avgRange - r.avgShoot : null), html: (r) => (r.avgShoot != null ? fmtSec(r.avgRange - r.avgShoot) : '–'), asc: true },
      { key: 'avgRangeRank', label: 'Snittplac.', r: true, html: (r) => fmtNum(r.avgRangeRank), asc: true, cls: 'hide-sm' },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) + wp(r.id, 'hitPct', fmtPct, disc) },
    ],
  }), ['Per serie · In/ut = vallentid minus tid på mattan', prevNote()].filter(Boolean).join(' · ')));
  const per = races.filter((r) => r.done && r.rangeBest).sort((a, b) => b.date.localeCompare(a.date));
  out.append(card('Bästa vallentid per lopp', table({
    rows: per,
    cols: [
      { key: 'date', label: 'Datum', html: (r) => fmtDate(r.date) },
      { key: 'race', label: 'Lopp', html: (r) => raceLink(r), sort: false },
      { key: 'who', label: 'Snabbast', html: (r) => who(r.rangeBest.a), sort: false },
      { key: 'rt', label: 'Vallentid', r: true, html: (r) => time(fmtTime(r.rangeBest.range)), sort: false },
      { key: 'sh', label: 'Skytte', html: (r) => shotsHtml(r.rangeBest.misses, r.stages), sort: false, cls: 'hide-sm' },
    ],
  })));
  app.append(out);
}

function viewAthletes() {
  app.append(header('Åkare', `Alla som startat i världscupen säsongen ${state.season.season}.`, G()));
  const f = el(`<div class="filters"><input id="athlete-search" type="search" placeholder="Sök åkare eller nation" value="${esc(state.q)}" aria-label="Sök åkare eller nation" autocomplete="off"></div>`);
  const agg = [...aggregate(state.season, racesFor(state.season, state.gender)).values()];
  const box = el('<div></div>');
  const draw = () => {
    const t = state.q.toLowerCase();
    const rows = agg.filter((a) => !t || nameOf(a.id).toLowerCase().includes(t) || (a.nat ?? '').toLowerCase().includes(t));
    box.replaceChildren(card(`${rows.length} åkare`, table({
      rows: sw(rows), sortKey: 'pts', stick: true,
      cols: [
        { key: 'pts', label: 'P', r: true, html: (r) => time(r.pts) },
        { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
        { key: 'starts', label: 'Starter', r: true },
        { key: 'best', label: 'Bästa', r: true, asc: true },
        { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) + wp(r.id, 'hitPct', fmtPct) },
        ...(hasAnalysis() ? [
          { key: 'medCoursePct', label: 'Åktid', r: true, html: (r) => (r.medCoursePct != null ? `+${fmtNum(r.medCoursePct)}%` : '–') + wp(r.id, 'medCoursePct', (v) => `+${fmtNum(v)}%`), asc: true },
          { key: 'avgRange', label: 'Vallen', r: true, html: (r) => fmtSec(r.avgRange) + wp(r.id, 'avgRange', fmtSec), asc: true },
        ] : []),
      ],
    })));
  };
  f.querySelector('input').addEventListener('input', (e) => { state.q = e.target.value; draw(); });
  const eloCard = card('Ranking (Elo)', '<p class="muted" style="margin:0">Räknar över alla säsonger…</p>', 'Alla lopp sedan 2023/24');
  allSeasons().then((list) => {
    const g = state.gender;
    const rows = eloRanking([...list].reverse(), g).filter((r) => A(r.id)?.gender === g || !A(r.id)?.gender)
      .filter((r) => state.season.athletes[r.id]); // bara åkare som är med i år
    rows.forEach((r, i) => { r.pos = i + 1; });
    eloCard.querySelector('p')?.remove();
    eloCard.append(table({
      rows: sw(rows), sortKey: 'elo', stick: true, limit: 20,
      cols: [
        { key: 'pos', label: '#', html: (r) => rankBadge(r.pos), asc: true },
        { key: 'id', label: 'Åkare', html: (r) => whoPic(r.id), val: (r) => nameOf(r.id) },
        { key: 'elo', label: 'Rating', r: true, html: (r) => time(Math.round(r.elo)) },
        { key: 'trend', label: 'Senaste 5', r: true, html: (r) => (r.trend == null ? '–' : `<span class="${r.trend > 0 ? 'up' : r.trend < 0 ? 'down' : 'muted'}">${r.trend > 0 ? '+' : r.trend < 0 ? '−' : '±'}${Math.round(Math.abs(r.trend))}</span>`) },
        { key: 'races', label: 'Lopp', r: true, cls: 'hide-sm' },
      ],
    }));
    eloCard.append(el('<p class="muted" style="margin:8px 0 0;font-size:13px">Elo: varje lopp räknas som möten mot alla andra i loppet. Att slå högt rankade åkare ger mer. Startvärde 1 500.</p>'));
  });
  const out = el('<div class="stack"></div>');
  out.append(f, eloCard, box);
  app.append(out);
  draw();
}

function viewAthlete(id) {
  const a = state.season.athletes[id];
  if (!a) { app.append(el('<p>Åkaren hittades inte. <a href="#akare">Alla åkare</a></p>')); return; }
  if (a.gender && a.gender !== state.gender) setGender(a.gender, false);
  const races = racesFor(state.season, a.gender ?? state.gender);
  const s = aggregate(state.season, races).get(id);
  const rank = standings(state.season, a.gender ?? state.gender).find((x) => x.id === id)?._rank;
  app.append(header(esc(nameOf(id)), `<span class="nat">${esc(a.nat)}</span> &nbsp;<a href="${href('jamfor', id)}">Jämför med annan åkare</a>`, a.gender === 'M' ? 'Herrar' : 'Damer'));
  const ph = photoOf(id);
  const head = app.lastChild;
  head.classList.add('profile-head');
  head.insertAdjacentHTML('afterbegin', `<div class="profile-pic">${avatar(id, 112)}</div>`);
  if (ph) head.insertAdjacentHTML('beforeend', `<p class="credit">Foto: <a href="${esc(ph.page)}" target="_blank" rel="noopener">${esc(ph.artist)}</a> · ${esc(ph.license)} · Wikimedia Commons</p>`);
  const favBtn = el(`<button type="button" class="fav-btn${isFav(id) ? ' on' : ''}" aria-pressed="${isFav(id)}">${isFav(id) ? '★ Favorit' : '☆ Lägg till som favorit'}</button>`);
  favBtn.onclick = () => toggleFav(id);
  const btns = el('<div class="btn-row"></div>');
  btns.append(favBtn, shareButton(nameOf(id)));
  app.lastChild.append(btns);
  if (!s) {
    const rel = (state.season.relays ?? []).filter((r) => r.status === 'done' && r.results.some((x) => x.team.some((t) => t.a === id)));
    app.append(card(rel.length ? 'Stafetter' : 'Inga starter', rel.length ? `<div class="race-list" style="display:grid;gap:8px">${rel.map((r) => { const res = r.results.find((x) => x.team.some((t) => t.a === id)); return `<a class="race-item" href="${href('stafett', r.id)}"><span class="when">${fmtWhen(r)}</span><span class="what">${esc(r.location)} · ${RELAY_NAME[r.category]}</span><span class="win">${res.rank ? `${res.rank}:a` : esc(res.irm ?? '')}</span></a>`; }).join('')}</div>` : '<p class="muted" style="margin:0">Inga avklarade lopp den här säsongen.</p>'));
    return;
  }
  const out = el('<div class="stack"></div>');
  out.append(tiles([
    ['Världscupen', rank ? `${rank}:a` : '–', `${s.pts} poäng`],
    ['Segrar / pallar', `${s.wins} / ${s.podiums}`, `${s.top10} topp 10 · bästa ${s.best ?? '–'}`],
    ['Träff', fmtPct(s.hitPct), `L ${fmtPct(s.pronePct, 0)} · S ${fmtPct(s.standPct, 0)}${wp(id, 'hitPct', fmtPct) ? ` · i fjol${wp(id, 'hitPct', fmtPct)}` : ''}`],
    ...(s.courseRanks.length ? [
      ['Åktid', `+${fmtNum(s.medCoursePct)}%`, `snittplac. ${fmtNum(s.avgCourseRank)} i spåret`],
      ['Vallen', fmtSec(s.avgRange), `mattan ${fmtSec(s.avgShoot)} per serie`],
    ] : []),
    ['Nollsvit', s.cleanStreak, `${s.clean} av ${s.stages} serier felfria`],
  ]));
  const placed = s.timeline.filter((t) => t.r.rank);
  if (placed.length > 1) {
    out.append(card('Formkurva', lineChart({
      labels: placed.map((t) => fmtDate(t.race.date)),
      series: [{ name: 'Placering', color: SERIES[0], values: placed.map((t) => t.r.rank) }],
      invert: true, minY: 1,
      tipTitle: (i) => `${placed[i].race.location} · ${raceTitle(placed[i].race)}`,
      tipValue: (_, i) => `${placed[i].r.rank}:a${placed[i].r.misses?.length ? ` · ${placed[i].r.misses.reduce((x, y) => x + y, 0)} bom` : ''}`,
    }), `Placering per lopp · snitt senaste 5: ${fmtNum(s.form)}`));
  }
  const cum = cumulative(state.season, a.gender, id);
  if (cum.length > 1) {
    out.append(card('Poäng över säsongen', lineChart({
      labels: cum.map((p) => fmtDate(p.race.date)),
      series: [{ name: nameOf(id), color: SERIES[0], values: cum.map((p) => p.y) }],
      tipTitle: (i) => `${cum[i].race.location} · ${raceTitle(cum[i].race)}`,
      tipValue: (_, i) => `${cum[i].y} p ${cum[i].r ? (cum[i].r.rank ? `(${cum[i].r.rank}:a, +${cum[i].r.pts})` : `(${cum[i].r.irm})`) : '(ej start)'}`,
    })));
  }
  const myNews = (state.news?.items ?? []).filter((n) => n.athletes.includes(id));
  if (myNews.length) out.append(card(`Nyheter om ${esc(nameOf(id))}`, newsList(myNews.slice(0, 8))));
  if (state.seasons?.length > 1) { out.append(careerCard(id)); out.append(arenaCard(id)); }
  out.append(card('Lopp för lopp', table({
    rows: s.timeline.slice().reverse(), sortKey: 'date', stick: true,
    cols: [
      { key: 'rank', label: '#', val: (t) => t.r.rank, html: (t) => (t.r.rank ? rankBadge(t.r.rank) : `<span class="irm">${esc(t.r.irm)}</span>`), asc: true },
      { key: 'race', label: 'Lopp', html: (t) => raceLink(t.race), val: (t) => t.race.location },
      { key: 'date', label: 'Datum', val: (t) => t.race.date, html: (t) => fmtDate(t.race.date) },
      { key: 'sh', label: 'Skytte', html: (t) => shotsHtml(t.r.misses, t.race.stages), val: (t) => t.r.misses?.reduce((x, y) => x + y, 0), asc: true },
      { key: 'behind', label: 'Efter', r: true, val: (t) => t.r.behind, html: (t) => fmtBehind(t.r.behind), asc: true },
      { key: 'course', label: 'Åktid', r: true, val: (t) => t.r.courseRank, html: (t) => t.r.courseRank ?? '–', asc: true },
      { key: 'range', label: 'Vallen', r: true, val: (t) => t.r.range, html: (t) => (t.r.range ? `${fmtTime(t.r.range)} <span class="muted">${t.r.rangeRank}</span>` : '–'), asc: true },
      { key: 'pts', label: 'VC-p', r: true, val: (t) => t.r.pts, html: (t) => t.r.pts },
    ],
  }), 'Åktid = placering i spåret'));
  const myRelays = (state.season.relays ?? []).filter((r) => r.status === 'done').flatMap((r) => r.results.flatMap((res) => res.team.filter((t) => t.a === id).map((t) => ({ race: r, res, t }))));
  if (myRelays.length) {
    out.append(card('Stafetter', table({
      rows: myRelays.reverse(), sortKey: 'date',
      cols: [
        { key: 'date', label: 'Datum', val: (x) => x.race.date, html: (x) => fmtDate(x.race.date) },
        { key: 'race', label: 'Stafett', html: (x) => `<a href="${href('stafett', x.race.id)}">${esc(x.race.location)} · ${RELAY_NAME[x.race.category]}</a>`, sort: false },
        { key: 'rank', label: 'Plac.', r: true, val: (x) => x.res.rank, html: (x) => rankBadge(x.res.rank), asc: true },
        { key: 'sh', label: 'Skytte', html: (x) => relayShotsHtml(x.t.stages), sort: false },
      ],
    })));
  }
  const discRows = Object.entries(s.byDisc).map(([k, d]) => ({ k, ...d, avg: d.ranks.length ? d.ranks.reduce((x, y) => x + y, 0) / d.ranks.length : null, best: d.ranks.length ? Math.min(...d.ranks) : null }));
  out.append(card('Per disciplin', table({
    rows: discRows, sortKey: 'pts',
    cols: [
      { key: 'k', label: 'Disciplin', html: (r) => DISC[r.k] ?? r.k },
      { key: 'starts', label: 'Starter', r: true },
      { key: 'pts', label: 'Poäng', r: true },
      { key: 'wins', label: 'Segrar', r: true },
      { key: 'podiums', label: 'Pallar', r: true },
      { key: 'best', label: 'Bästa', r: true, asc: true },
      { key: 'avg', label: 'Snitt', r: true, html: (r) => fmtNum(r.avg), asc: true },
    ],
  })));
  app.append(out);
}

function viewCompare(argId) {
  if (argId && state.season.athletes[argId]?.gender && state.season.athletes[argId].gender !== state.gender) setGender(state.season.athletes[argId].gender, false);
  const agg = aggregate(state.season, racesFor(state.season, state.gender));
  const list = [...agg.values()].sort((x, y) => y.pts - x.pts);
  let aId = argId, bId = state.cmpB;
  if (!agg.has(aId)) aId = list[0]?.id;
  if (!agg.has(bId) || bId === aId) bId = list.find((x) => x.id !== aId)?.id;
  app.append(header('Jämför', 'Två åkare sida vid sida: säsongens siffror och inbördes möten.', G()));
  if (!aId || !bId) { app.append(el('<p class="muted">För lite data för att jämföra.</p>')); return; }
  const opts = (sel) => list.map((x) => `<option value="${esc(x.id)}"${x.id === sel ? ' selected' : ''}>${esc(nameOf(x.id))} (${esc(x.nat)})</option>`).join('');
  const f = el(`<div class="cmp-pick"><select id="cmp-a" aria-label="Åkare 1">${opts(aId)}</select><span class="muted">mot</span><select id="cmp-b" aria-label="Åkare 2">${opts(bId)}</select></div>`);
  const [sa, sb] = f.querySelectorAll('select');
  sa.onchange = () => { state.cmpB = sb.value; go(href('jamfor', sa.value)); };
  sb.onchange = () => { state.cmpB = sb.value; render(false); };
  const A1 = agg.get(aId), B1 = agg.get(bId);
  let aAhead = 0, bAhead = 0;
  for (const r of racesFor(state.season, state.gender).filter((x) => x.done)) {
    const ra = r.results.find((x) => x.a === aId), rb = r.results.find((x) => x.a === bId);
    if (!ra?.rank || !rb?.rank) continue;
    if (ra.rank < rb.rank) aAhead++; else bAhead++;
  }
  const rows = [
    ['Poäng', A1.pts, B1.pts, (v) => v, 1],
    ['Inbördes', aAhead, bAhead, (v) => v, 1],
    ['Segrar', A1.wins, B1.wins, (v) => v, 1],
    ['Pallar', A1.podiums, B1.podiums, (v) => v, 1],
    ['Snittplac.', A1.avgRank, B1.avgRank, (v) => fmtNum(v), -1],
    ['Träff', A1.hitPct, B1.hitPct, (v) => fmtPct(v), 1],
    ['Liggande', A1.pronePct, B1.pronePct, (v) => fmtPct(v), 1],
    ['Stående', A1.standPct, B1.standPct, (v) => fmtPct(v), 1],
    ['Åktid', A1.medCoursePct, B1.medCoursePct, (v) => (v == null ? '–' : `+${fmtNum(v)}%`), -1],
    ['Vallen', A1.avgRange, B1.avgRange, (v) => fmtSec(v), -1],
    ['Mattan', A1.avgShoot, B1.avgShoot, (v) => fmtSec(v), -1],
  ];
  const cls = (x, y, dir, side) => (x == null || y == null || x === y ? '' : (dir * (x - y) > 0) === (side === 0) ? 'best' : '');
  const out = el('<div class="stack"></div>');
  out.append(f, card('Säsongen', `<div class="cmp">
    <div class="l hd">${who(aId, false)}</div><div></div><div class="rt hd">${who(bId, false)}</div>
    ${rows.map(([l, x, y, fmt, dir]) => `<div class="l ${cls(x, y, dir, 0)}">${fmt(x)}</div><div class="lbl">${l}</div><div class="rt ${cls(x, y, dir, 1)}">${fmt(y)}</div>`).join('')}
  </div>`, 'Bättre värde markerat'));
  const h2h = card('Inbördes möten, alla säsonger', '<p class="muted" style="margin:0">Laddar tidigare säsonger…</p>');
  out.append(h2h);
  allSeasons().then((list) => {
    const rows = list.map((ss) => {
      let a = 0, b = 0;
      for (const r of ss.races.filter((x) => x.done)) {
        const ra = r.results.find((x) => x.a === aId), rb = r.results.find((x) => x.a === bId);
        if (!ra?.rank || !rb?.rank) continue;
        if (ra.rank < rb.rank) a++; else b++;
      }
      return { season: ss.season, a, b };
    }).filter((r) => r.a + r.b);
    h2h.querySelector('p')?.remove();
    if (!rows.length) { h2h.append(el('<p class="muted" style="margin:0">De har inte mötts i någon säsong i datan.</p>')); return; }
    const ta = rows.reduce((x, r) => x + r.a, 0), tb = rows.reduce((x, r) => x + r.b, 0);
    h2h.append(el(`<p style="margin:0 0 8px"><b>${esc(nameOf(aId))} ${ta}</b> – <b>${tb} ${esc(nameOf(bId))}</b> <span class="muted">(gick i mål före den andra)</span></p>`));
    h2h.append(table({ rows, sortKey: 'season', cols: [
      { key: 'season', label: 'Säsong' },
      { key: 'a', label: esc(nameOf(aId)), r: true },
      { key: 'b', label: esc(nameOf(bId)), r: true },
    ] }));
  });
  const ca = cumulative(state.season, state.gender, aId), cb = cumulative(state.season, state.gender, bId);
  if (ca.length > 1) {
    out.append(card('Poängutveckling', lineChart({
      labels: ca.map((p) => fmtDate(p.race.date)),
      series: [{ name: nameOf(aId), color: SERIES[0], values: ca.map((p) => p.y) }, { name: nameOf(bId), color: SERIES[1], values: cb.map((p) => p.y) }],
      tipTitle: (i) => `${ca[i].race.location} · ${raceTitle(ca[i].race)}`,
      tipValue: (k, i) => { const p = (k ? cb : ca)[i]; return `${p.y} p${p.r?.rank ? ` (${p.r.rank}:a)` : ''}`; },
    })));
  }
  app.append(out);
}

function viewNations() {
  const official = state.season.cups?.[`${state.gender}NC`];
  app.append(header('Nationer', official?.length ? 'IBU:s officiella nationscup (individuella lopp och stafetter), plus poäng och skytte per nation.' : 'Summerade världscuppoäng och skytte per nation.', G()));
  const ours = new Map(nations(state.season, state.gender).map((n) => [n.nat, n]));
  const rows = official?.length
    ? official.map((o) => ({ ...(ours.get(o.nat) ?? { nat: o.nat, pts: 0, wins: 0, podiums: 0, athletes: 0, hitPct: null }), nc: o.score, _rank: o.rank }))
    : [...ours.values()];
  const key = official?.length ? 'nc' : 'pts';
  const max = Math.max(1, ...rows.map((r) => r[key] ?? 0));
  app.append(card(official?.length ? 'Nationscupen' : 'Nationer', table({
    rows, sortKey: key, stick: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'nat', label: 'Nation', html: (r) => `<b>${esc(r.nat)}</b>` },
      ...(official?.length ? [{ key: 'nc', label: 'Nationscup', html: (r) => barCell(r.nc, max, r.nc) }] : []),
      { key: 'pts', label: 'VC-poäng', r: true },
      { key: 'wins', label: 'Segrar', r: true },
      { key: 'podiums', label: 'Pallar', r: true },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) + wpNat(r.nat) },
      { key: 'athletes', label: 'Åkare', r: true, cls: 'hide-sm' },
      { key: 'top', label: 'Bäst', html: (r) => (r.top ? who(r.top.id, false) : '–'), sort: false },
    ],
  }), official?.length ? 'Nationscup = IBU:s officiella poäng · VC-poäng = summan av åkarnas individuella världscuppoäng' : ''));
}

export { viewAthlete, viewAthletes, viewCalendar, viewCompare, viewCourse, viewNations, viewOverview, viewRace, viewRange, viewShooting, viewStandings };
