import { DISC, DISC_SHORT, prepare, racesFor, aggregate, standings, nations, cumulative, ranked } from './stats.js';
import { esc, el, fmtTime, fmtBehind, fmtPct, fmtNum, fmtSec, fmtDate, rankBadge, shotsHtml, barCell, table, lineChart } from './ui.js';

const app = document.getElementById('app');
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* privat läge */ } },
};
const state = { gender: store.get('gender', 'W'), season: null };
const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];

// "BØ Johannes Thingnes" -> "Johannes Thingnes Bø"
function displayName(name) {
  if (!name) return 'Okänd';
  const parts = name.split(/\s+/);
  const isUpper = (w) => w === w.toUpperCase() && /\p{L}/u.test(w);
  const fam = parts.filter(isUpper), given = parts.filter((w) => !isUpper(w));
  if (!fam.length || !given.length) return name;
  const cap = (w) => w.toLowerCase().replace(/(^|[-'\s])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return `${given.join(' ')} ${fam.map(cap).join(' ')}`;
}
const A = (id) => state.season.athletes[id] ?? { name: id, nat: '' };
const nameOf = (id) => displayName(A(id).name);
const who = (id, short = false) => `<a href="#/akare/${encodeURIComponent(id)}">${esc(nameOf(id))}</a>${short ? '' : `<span class="nat">${esc(A(id).nat)}</span>`}`;
const raceTitle = (r) => `${DISC[r.discipline] ?? r.discipline}${r.km ? ` ${String(r.km).replace('.', ',')} km` : ''}`;
const raceLink = (r) => `<a href="#/tavling/${encodeURIComponent(r.id)}">${esc(r.location)} – ${esc(raceTitle(r))}</a>`;
const G = () => (state.gender === 'M' ? 'herrar' : 'damer');
const done = () => racesFor(state.season, state.gender).filter((r) => r.done);
const minRacesDefault = () => Math.max(1, Math.min(3, Math.ceil(done().length / 4)));

function segmented(options, current, onPick) {
  const s = el(`<div class="seg" role="group">${options.map(([v, l]) => `<button data-v="${v}" class="${v === current ? 'on' : ''}">${l}</button>`).join('')}</div>`);
  s.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) onPick(b.dataset.v); });
  return s;
}
const discOptions = (withAll = true) => {
  const present = new Set(racesFor(state.season, state.gender).map((r) => r.discipline));
  return [...(withAll ? [['', 'Alla']] : []), ...Object.entries(DISC).filter(([k]) => present.has(k))];
};
function card(title, body, extra = '') {
  const c = el(`<section class="card"><div class="card-head"><h2>${title}</h2>${extra}</div></section>`);
  if (body instanceof Node) c.append(body); else if (body) c.insertAdjacentHTML('beforeend', body);
  return c;
}
const tiles = (items) => `<div class="tiles">${items.map(([k, v, s]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s ?? ''}</div></div>`).join('')}</div>`;
const header = (title, sub) => el(`<div><h1>${title}</h1><p class="sub">${sub}</p></div>`);
function minFilter(value, onChange) {
  const l = el(`<label class="inline">Minst <input type="number" min="1" max="99" value="${value}" style="width:64px"> lopp</label>`);
  l.querySelector('input').addEventListener('change', (e) => onChange(Math.max(1, Number(e.target.value) || 1)));
  return l;
}

// ---------- Vyer ----------

function viewOverview() {
  const s = state.season, all = racesFor(s, state.gender), fin = done();
  const st = standings(s, state.gender);
  const agg = [...aggregate(s, all).values()];
  const min = minRacesDefault();
  const shooters = ranked(agg.filter((a) => a.stages >= min * 2), 'hitPct');
  const skiers = ranked(agg.filter((a) => a.courseRanks.length >= min).map((a) => ({ ...a, v: a.medCoursePct })), 'v', 'asc');
  const last = [...fin].sort((a, b) => b.date.localeCompare(a.date))[0];
  const next = all.filter((r) => !r.done).sort((a, b) => a.date.localeCompare(b.date))[0];
  app.append(header(`Världscupen ${s.season}`, `Läget för ${G()} efter ${fin.length} av ${all.length} individuella lopp.`));
  app.insertAdjacentHTML('beforeend', tiles([
    ['Totalledare', st[0] ? `${st[0].pts} p` : '–', st[0] ? `${esc(nameOf(st[0].id))} · ${st[0].wins} segrar` : ''],
    ['Träffsäkrast', shooters[0] ? fmtPct(shooters[0].hitPct) : '–', shooters[0] ? esc(nameOf(shooters[0].id)) : ''],
    ['Snabbast i spåret', skiers[0] ? `+${fmtNum(skiers[0].v)} %` : '–', skiers[0] ? `${esc(nameOf(skiers[0].id))} · median efter bästa` : ''],
    ['Flest segrar', (ranked(agg, 'wins')[0]?.wins ?? 0) || '–', ranked(agg, 'wins')[0]?.wins ? esc(nameOf(ranked(agg, 'wins')[0].id)) : ''],
  ]));
  const g1 = el('<div class="grid"></div>');
  g1.append(card('Världscupen – topp 10', table({
    rows: st, limit: 10, sortKey: 'pts',
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'name', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'pts', label: 'Poäng', r: true },
      { key: 'gap', label: 'Efter', r: true, html: (r) => (r.pts === st[0].pts ? '' : `−${st[0].pts - r.pts}`), sort: false },
    ],
  }), '<a href="#/stallning">Hela ställningen →</a>'));
  if (last) {
    g1.append(card(`Senaste: ${esc(last.location)}`, table({
      rows: last.results.filter((r) => r.rank), limit: 10, sortKey: 'rank', asc: true,
      cols: [
        { key: 'rank', label: '#', html: (r) => rankBadge(r.rank), asc: true },
        { key: 'a', label: 'Åkare', html: (r) => who(r.a), sort: false },
        { key: 'misses', label: 'Skytte', html: (r) => shotsHtml(r.misses, last.stages), sort: false, cls: 'hide-sm' },
        { key: 'behind', label: 'Tid', r: true, html: (r) => (r.rank === 1 ? fmtTime(r.total) : fmtBehind(r.behind)), asc: true },
      ],
    }), `<span class="muted">${raceTitle(last)} · ${fmtDate(last.date)} · <a href="#/tavling/${encodeURIComponent(last.id)}">Allt om loppet →</a></span>`));
  }
  app.append(g1);
  const g2 = el('<div class="grid"></div>');
  g2.append(card('Bäst skytte', table({
    rows: shooters, limit: 5, sortKey: 'hitPct',
    cols: [
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), sort: false },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) },
      { key: 'pronePct', label: 'Ligg', r: true, html: (r) => fmtPct(r.pronePct) },
      { key: 'standPct', label: 'Stå', r: true, html: (r) => fmtPct(r.standPct) },
    ],
  }), '<a href="#/skytte">Mer skytte →</a>'));
  g2.append(card('Snabbast i spåret', table({
    rows: skiers, limit: 5, sortKey: 'v', asc: true,
    cols: [
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), sort: false },
      { key: 'v', label: 'Efter bästa', r: true, html: (r) => `+${fmtNum(r.v)} %`, asc: true },
      { key: 'courseWins', label: 'Bästa åktid', r: true },
    ],
  }), '<a href="#/spar">Mer spårstatistik →</a>'));
  if (next) g2.append(card('Nästa lopp', `<p style="margin:0"><b>${esc(raceTitle(next))}</b><br>${esc(next.location)} · ${fmtDate(next.date, true)}${next.start ? ` · ${next.start.slice(11, 16)}` : ''}</p>`, '<a href="#/tavlingar">Kalender →</a>'));
  app.append(g2);
}

function viewStandings(params) {
  const disc = params.get('d') || '';
  app.append(header('Världscupställning', `${disc ? DISC[disc] : 'Totalt'} · ${G()} · världscuppoäng från individuella lopp.`));
  const f = el('<div class="filters"></div>');
  f.append(segmented(discOptions(), disc, (v) => go(`#/stallning${v ? `?d=${v}` : ''}`)));
  app.append(f);
  const st = standings(state.season, state.gender, disc || undefined);
  const leader = st[0]?.pts ?? 0;
  const discCols = disc ? [] : discOptions(false).map(([k, l]) => ({ key: `d_${k}`, label: DISC_SHORT[k] ?? k, r: true, cls: 'hide-sm', val: (r) => r.byDisc[k]?.pts ?? 0, html: (r) => r.byDisc[k]?.pts ?? '' }));
  if (st.length) {
    const top = st.slice(0, 3);
    const curves = top.map((s) => cumulative(state.season, state.gender, s.id).filter((p) => !disc || p.race.discipline === disc));
    let acc = top.map(() => 0);
    const vals = top.map((_, k) => curves[k].map((p) => (acc[k] += p.r?.pts ?? 0)));
    const labels = curves[0].map((p) => fmtDate(p.race.date));
    app.append(card('Poängutveckling – topp 3', lineChart({
      labels, series: top.map((s, k) => ({ name: nameOf(s.id), color: SERIES[k], values: vals[k] })),
      tipTitle: (i) => `${curves[0][i].race.location} – ${raceTitle(curves[0][i].race)}`,
      tipValue: (k, i) => `${vals[k][i]} p${curves[k][i].r?.rank ? ` (${curves[k][i].r.rank}:a, +${curves[k][i].r.pts})` : ' (ej start)'}`,
    })));
  }
  app.append(card('Ställning', table({
    rows: st, sortKey: 'pts',
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'name', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'pts', label: 'Poäng', r: true, html: (r) => `<b>${r.pts}</b>` },
      { key: 'gap', label: 'Efter', r: true, val: (r) => leader - r.pts, html: (r) => (r.pts === leader ? '' : `−${leader - r.pts}`), asc: true },
      ...discCols,
      { key: 'starts', label: 'Starter', r: true, cls: 'hide-sm' },
      { key: 'wins', label: 'Segrar', r: true },
      { key: 'podiums', label: 'Pallar', r: true },
      { key: 'top10', label: 'Topp 10', r: true, cls: 'hide-sm' },
      { key: 'avgRank', label: 'Snittplac.', r: true, html: (r) => fmtNum(r.avgRank), asc: true, cls: 'hide-sm' },
    ],
  })));
}

function viewCalendar() {
  const races = racesFor(state.season, state.gender).sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
  app.append(header('Tävlingar', `Säsongens individuella världscuplopp för ${G()}.`));
  const byEvent = new Map();
  for (const r of races) { if (!byEvent.has(r.eventId)) byEvent.set(r.eventId, []); byEvent.get(r.eventId).push(r); }
  for (const list of byEvent.values()) {
    const ev = el(`<div class="event"><h3>${esc(list[0].location)} <span class="nat">${esc(list[0].nat ?? '')}</span> <span class="muted" style="font-weight:400">${fmtDate(list[0].date)}–${fmtDate(list.at(-1).date)}</span></h3><div class="race-list"></div></div>`);
    ev.querySelector('.race-list').innerHTML = list.map((r) => `<a class="race-item" href="#/tavling/${encodeURIComponent(r.id)}">
      <span class="when">${fmtDate(r.date, true)}</span><span class="what">${esc(raceTitle(r))}</span>
      ${r.done && r.winner ? `<span class="win">🥇 ${esc(nameOf(r.winner.a))}</span>` : r.status === 'live' ? '<span class="badge live">Pågår</span>' : '<span class="badge">Kommande</span>'}
    </a>`).join('');
    app.append(ev);
  }
  if (!races.length) app.append(el('<p class="muted">Inga lopp i kalendern ännu.</p>'));
}

function viewRace(id) {
  const race = state.season.races.find((r) => r.id === id);
  if (!race) { app.append(el('<p>Loppet hittades inte.</p>')); return; }
  if (race.gender !== state.gender) setGender(race.gender, false);
  app.append(header(`${esc(race.location)} – ${esc(raceTitle(race))}`, `${race.gender === 'M' ? 'Herrar' : 'Damer'} · ${fmtDate(race.date, true)} · Skjutning: ${race.stages.map((p) => (p === 'P' ? 'L' : 'S')).join('-')}`));
  if (!race.results.length) { app.append(card('Inga resultat ännu', '<p class="muted">Loppet är inte avgjort. Resultaten dyker upp här efter målgång.</p>')); return; }
  const res = race.results;
  const shotsN = res.filter((r) => r.misses?.length).length * race.stages.length * 5;
  const missN = res.reduce((a, r) => a + (r.misses?.reduce((x, y) => x + y, 0) ?? 0), 0);
  const clean = res.filter((r) => r.misses?.length && r.misses.every((m) => m === 0));
  app.insertAdjacentHTML('beforeend', tiles([
    ['Segrare', race.winner ? fmtTime(race.winner.total) : '–', race.winner ? esc(nameOf(race.winner.a)) : ''],
    ['Bästa åktid', race.courseBest ? fmtTime(race.courseBest.course) : '–', race.courseBest ? esc(nameOf(race.courseBest.a)) : ''],
    ['Bästa vallentid', race.rangeBest ? fmtTime(race.rangeBest.range) : '–', race.rangeBest ? esc(nameOf(race.rangeBest.a)) : ''],
    ['Snabbast skytt', race.shootBest ? fmtTime(race.shootBest.shoot) : '–', race.shootBest ? esc(nameOf(race.shootBest.a)) : ''],
    ['Fältets träff', shotsN ? fmtPct(((shotsN - missN) / shotsN) * 100) : '–', `${clean.length} fullträff`],
  ]));
  const rows = res.map((r) => ({ ...r, missTot: r.misses?.reduce((x, y) => x + y, 0) ?? null }));
  app.append(card('Resultat', table({
    rows, sortKey: 'rank', asc: true,
    cols: [
      { key: 'rank', label: '#', html: (r) => (r.rank ? rankBadge(r.rank) : `<span class="irm">${esc(r.irm ?? '')}</span>`), asc: true },
      { key: 'a', label: 'Åkare', html: (r) => who(r.a), val: (r) => nameOf(r.a) },
      { key: 'total', label: 'Tid', r: true, html: (r) => (r.rank === 1 ? fmtTime(r.total) : r.rank ? fmtBehind(r.behind) : ''), asc: true },
      { key: 'misses', label: 'Skytte', html: (r) => shotsHtml(r.misses, race.stages), val: (r) => r.missTot, asc: true },
      { key: 'missTot', label: 'Bom', r: true, asc: true },
      { key: 'course', label: 'Åktid', r: true, html: (r) => (r.course ? `${fmtTime(r.course)} <span class="muted">(${r.courseRank})</span>` : '–'), asc: true },
      { key: 'range', label: 'Vallen', r: true, html: (r) => (r.range ? `${fmtTime(r.range)} <span class="muted">(${r.rangeRank})</span>` : '–'), asc: true },
      { key: 'shoot', label: 'Skjuttid', r: true, html: (r) => (r.shoot ? `${fmtTime(r.shoot)} <span class="muted">(${r.shootRank})</span>` : '–'), asc: true, cls: 'hide-sm' },
      { key: 'pts', label: 'VC-p', r: true },
    ],
  })));
}

function viewShooting(params) {
  const disc = params.get('d') || '';
  const min = Number(params.get('min')) || minRacesDefault();
  app.append(header('Skyttestatistik', `Träffprocent, nollor och skjuttid för ${G()}${disc ? ` i ${DISC[disc].toLowerCase()}` : ''}.`));
  const f = el('<div class="filters"></div>');
  const nav = (d, m) => go(`#/skytte?${new URLSearchParams({ ...(d ? { d } : {}), min: m })}`);
  f.append(segmented(discOptions(), disc, (v) => nav(v, min)), minFilter(min, (m) => nav(disc, m)));
  app.append(f);
  const agg = [...aggregate(state.season, racesFor(state.season, state.gender, disc || undefined)).values()].filter((a) => a.starts >= min && a.stages);
  const best = ranked(agg, 'hitPct');
  const fast = ranked(agg.filter((a) => a.avgShoot != null), 'avgShoot', 'asc');
  const sum = (k) => agg.reduce((x, a) => x + k(a), 0);
  const pN = sum((a) => a.shots.P.n), sN = sum((a) => a.shots.S.n);
  app.insertAdjacentHTML('beforeend', tiles([
    ['Fältet totalt', fmtPct(((sum((a) => a.shots.P.h) + sum((a) => a.shots.S.h)) / (pN + sN || 1)) * 100), `${(pN + sN).toLocaleString('sv')} skott`],
    ['Liggande', fmtPct((sum((a) => a.shots.P.h) / (pN || 1)) * 100), 'fältets snitt'],
    ['Stående', fmtPct((sum((a) => a.shots.S.h) / (sN || 1)) * 100), 'fältets snitt'],
    ['Längsta nollsvit', ranked(agg, 'cleanStreak')[0]?.cleanStreak ?? '–', ranked(agg, 'cleanStreak')[0] ? `serier i rad · ${esc(nameOf(ranked(agg, 'cleanStreak')[0].id))}` : ''],
  ]));
  app.append(card('Träffsäkerhet', table({
    rows: best, sortKey: 'hitPct',
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'hitPct', label: 'Träff', html: (r) => barCell(r.hitPct, 100, fmtPct(r.hitPct)) },
      { key: 'pronePct', label: 'Liggande', r: true, html: (r) => fmtPct(r.pronePct) },
      { key: 'standPct', label: 'Stående', r: true, html: (r) => fmtPct(r.standPct) },
      { key: 'shotsTotal', label: 'Skott', r: true, cls: 'hide-sm' },
      { key: 'cleanPct', label: 'Nollor', r: true, html: (r) => fmtPct(r.cleanPct, 0) },
      { key: 'cleanRaces', label: 'Fullträff', r: true, cls: 'hide-sm' },
      { key: 'cleanStreak', label: 'Nollsvit', r: true },
    ],
  })));
  app.append(card('Snabbast på mattan', table({
    rows: fast, limit: 20, sortKey: 'avgShoot', asc: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'avgShoot', label: 'Snitt/serie', r: true, html: (r) => fmtSec(r.avgShoot), asc: true },
      { key: 'bestShoot', label: 'Bästa lopp', r: true, html: (r) => fmtSec(r.bestShoot), asc: true },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) },
    ],
  }), '<span class="muted">Skjuttid = tid på skjutmattan, per serie</span>'));
}

function viewCourse(params) {
  const disc = params.get('d') || '';
  const min = Number(params.get('min')) || minRacesDefault();
  app.append(header('Snabbast i spåret', `Åktid exklusive vallen och straffrundor, ${G()}${disc ? `, ${DISC[disc].toLowerCase()}` : ''}.`));
  const f = el('<div class="filters"></div>');
  const nav = (d, m) => go(`#/spar?${new URLSearchParams({ ...(d ? { d } : {}), min: m })}`);
  f.append(segmented(discOptions(), disc, (v) => nav(v, min)), minFilter(min, (m) => nav(disc, m)));
  app.append(f);
  const races = racesFor(state.season, state.gender, disc || undefined);
  const agg = ranked([...aggregate(state.season, races).values()].filter((a) => a.courseRanks.length >= min), 'medCoursePct', 'asc');
  const maxPct = Math.max(...agg.map((a) => a.medCoursePct), 1);
  app.append(card('Rankning på åktid', table({
    rows: agg, sortKey: 'medCoursePct', asc: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'medCoursePct', label: 'Efter bästa (median)', html: (r) => barCell(r.medCoursePct, maxPct, `+${fmtNum(r.medCoursePct)} %`), asc: true },
      { key: 'avgCourseRank', label: 'Snittplac.', r: true, html: (r) => fmtNum(r.avgCourseRank), asc: true },
      { key: 'courseWins', label: 'Bäst', r: true },
      { key: 'courseTop10', label: 'Topp 10', r: true, cls: 'hide-sm' },
      { key: 'n', label: 'Lopp', r: true, val: (r) => r.courseRanks.length, html: (r) => r.courseRanks.length, cls: 'hide-sm' },
    ],
  }), '<span class="muted">Procent efter loppets bästa åktid</span>'));
  const per = races.filter((r) => r.done && r.courseBest).sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
    const second = r.results.filter((x) => x.courseRank === 2)[0];
    return { race: r, best: r.courseBest, margin: second ? second.course - r.courseBest.course : null };
  });
  app.append(card('Bästa åktid per lopp', table({
    rows: per,
    cols: [
      { key: 'date', label: 'Datum', val: (r) => r.race.date, html: (r) => fmtDate(r.race.date) },
      { key: 'race', label: 'Lopp', html: (r) => raceLink(r.race), sort: false },
      { key: 'who', label: 'Snabbast', html: (r) => who(r.best.a), sort: false },
      { key: 'time', label: 'Åktid', r: true, html: (r) => fmtTime(r.best.course), sort: false },
      { key: 'margin', label: 'Marginal', r: true, html: (r) => fmtBehind(r.margin) },
      { key: 'res', label: 'Slutplac.', r: true, html: (r) => r.best.rank ?? '', val: (r) => r.best.rank, asc: true },
    ],
  })));
}

function viewRange(params) {
  const disc = params.get('d') || '';
  const min = Number(params.get('min')) || minRacesDefault();
  app.append(header('Vallen', `Rangetime – tiden från att åkaren går in på skjutvallen tills hen lämnar den, per serie.`));
  const f = el('<div class="filters"></div>');
  const nav = (d, m) => go(`#/vallen?${new URLSearchParams({ ...(d ? { d } : {}), min: m })}`);
  f.append(segmented(discOptions(), disc, (v) => nav(v, min)), minFilter(min, (m) => nav(disc, m)));
  app.append(f);
  const races = racesFor(state.season, state.gender, disc || undefined);
  const agg = ranked([...aggregate(state.season, races).values()].filter((a) => a.rangeStageTimes.length >= min), 'avgRange', 'asc');
  app.append(card('Snabbast genom vallen', table({
    rows: agg, sortKey: 'avgRange', asc: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
      { key: 'avgRange', label: 'Vallentid/serie', r: true, html: (r) => fmtSec(r.avgRange), asc: true },
      { key: 'avgShoot', label: 'Skjuttid/serie', r: true, html: (r) => fmtSec(r.avgShoot), asc: true },
      { key: 'in', label: 'In/ut', r: true, val: (r) => (r.avgShoot != null ? r.avgRange - r.avgShoot : null), html: (r) => (r.avgShoot != null ? fmtSec(r.avgRange - r.avgShoot) : '–'), asc: true, cls: 'hide-sm' },
      { key: 'avgRangeRank', label: 'Snittplac.', r: true, html: (r) => fmtNum(r.avgRangeRank), asc: true, cls: 'hide-sm' },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) },
    ],
  }), '<span class="muted">In/ut = vallentid minus tid på mattan</span>'));
  const per = races.filter((r) => r.done && r.rangeBest).sort((a, b) => b.date.localeCompare(a.date));
  app.append(card('Bästa vallentid per lopp', table({
    rows: per,
    cols: [
      { key: 'date', label: 'Datum', html: (r) => fmtDate(r.date) },
      { key: 'race', label: 'Lopp', html: (r) => raceLink(r), sort: false },
      { key: 'who', label: 'Snabbast', html: (r) => who(r.rangeBest.a), sort: false },
      { key: 'rt', label: 'Vallentid', r: true, html: (r) => fmtTime(r.rangeBest.range), sort: false },
      { key: 'sh', label: 'Skytte', html: (r) => shotsHtml(r.rangeBest.misses, r.stages), sort: false, cls: 'hide-sm' },
    ],
  })));
}

function viewAthletes(params) {
  const q = (params.get('q') || '').toLowerCase();
  app.append(header('Åkare', `Alla ${G()} som startat i världscupen säsongen ${state.season.season}.`));
  const f = el(`<div class="filters"><input type="search" placeholder="Sök åkare eller nation" value="${esc(q)}" aria-label="Sök"></div>`);
  const agg = [...aggregate(state.season, racesFor(state.season, state.gender)).values()];
  const box = el('<div></div>');
  const render = (term) => {
    const t = term.toLowerCase();
    const rows = agg.filter((a) => !t || nameOf(a.id).toLowerCase().includes(t) || (a.nat ?? '').toLowerCase().includes(t));
    box.replaceChildren(card(`${rows.length} åkare`, table({
      rows, sortKey: 'pts',
      cols: [
        { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
        { key: 'pts', label: 'Poäng', r: true },
        { key: 'starts', label: 'Starter', r: true },
        { key: 'best', label: 'Bästa', r: true, asc: true },
        { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) },
        { key: 'medCoursePct', label: 'Åktid', r: true, html: (r) => (r.medCoursePct != null ? `+${fmtNum(r.medCoursePct)} %` : '–'), asc: true, cls: 'hide-sm' },
        { key: 'avgRange', label: 'Vallen', r: true, html: (r) => fmtSec(r.avgRange), asc: true, cls: 'hide-sm' },
      ],
    })));
  };
  f.querySelector('input').addEventListener('input', (e) => render(e.target.value));
  app.append(f, box);
  render(q);
}

function viewAthlete(id) {
  const a = state.season.athletes[id];
  if (!a) { app.append(el('<p>Åkaren hittades inte.</p>')); return; }
  if (a.gender && a.gender !== state.gender) setGender(a.gender, false);
  const races = racesFor(state.season, a.gender ?? state.gender);
  const s = aggregate(state.season, races).get(id);
  const rank = standings(state.season, a.gender ?? state.gender).find((x) => x.id === id)?._rank;
  app.append(header(esc(nameOf(id)), `${esc(a.nat)} · ${a.gender === 'M' ? 'Herrar' : 'Damer'} · <a href="#/jamfor?a=${encodeURIComponent(id)}">Jämför med annan åkare</a>`));
  if (!s) { app.append(card('Inga starter', '<p class="muted">Inga avklarade lopp den här säsongen.</p>')); return; }
  app.insertAdjacentHTML('beforeend', tiles([
    ['Världscupen', rank ? `${rank}:a` : '–', `${s.pts} poäng`],
    ['Segrar / pallar', `${s.wins} / ${s.podiums}`, `${s.top10} topp 10 · bästa ${s.best ?? '–'}`],
    ['Träff', fmtPct(s.hitPct), `L ${fmtPct(s.pronePct, 0)} · S ${fmtPct(s.standPct, 0)}`],
    ['Åktid', s.medCoursePct != null ? `+${fmtNum(s.medCoursePct)} %` : '–', `snittplac. ${fmtNum(s.avgCourseRank)} i spåret`],
    ['Vallen', fmtSec(s.avgRange), `skjuttid ${fmtSec(s.avgShoot)} / serie`],
    ['Nollsvit', s.cleanStreak, `${s.clean} av ${s.stages} serier felfria`],
  ]));
  const cum = cumulative(state.season, a.gender, id);
  if (cum.length > 1) {
    app.append(card('Poäng över säsongen', lineChart({
      labels: cum.map((p) => fmtDate(p.race.date)),
      series: [{ name: nameOf(id), color: SERIES[0], values: cum.map((p) => p.y) }],
      tipTitle: (i) => `${cum[i].race.location} – ${raceTitle(cum[i].race)}`,
      tipValue: (_, i) => `${cum[i].y} p ${cum[i].r ? (cum[i].r.rank ? `(${cum[i].r.rank}:a, +${cum[i].r.pts})` : `(${cum[i].r.irm})`) : '(ej start)'}`,
    })));
  }
  const discRows = Object.entries(s.byDisc).map(([k, d]) => ({ k, ...d, avg: d.ranks.length ? d.ranks.reduce((x, y) => x + y, 0) / d.ranks.length : null, best: d.ranks.length ? Math.min(...d.ranks) : null }));
  app.append(card('Per disciplin', table({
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
  app.append(card('Lopp för lopp', table({
    rows: s.timeline.slice().reverse(), sortKey: 'date',
    cols: [
      { key: 'date', label: 'Datum', val: (t) => t.race.date, html: (t) => fmtDate(t.race.date) },
      { key: 'race', label: 'Lopp', html: (t) => raceLink(t.race), sort: false },
      { key: 'rank', label: 'Plac.', r: true, val: (t) => t.r.rank, html: (t) => (t.r.rank ? rankBadge(t.r.rank) : `<span class="irm">${esc(t.r.irm)}</span>`), asc: true },
      { key: 'sh', label: 'Skytte', html: (t) => shotsHtml(t.r.misses, t.race.stages), val: (t) => t.r.misses?.reduce((x, y) => x + y, 0), asc: true },
      { key: 'behind', label: 'Efter', r: true, val: (t) => t.r.behind, html: (t) => fmtBehind(t.r.behind), asc: true, cls: 'hide-sm' },
      { key: 'course', label: 'Åktid plac.', r: true, val: (t) => t.r.courseRank, html: (t) => t.r.courseRank ?? '–', asc: true },
      { key: 'range', label: 'Vallen', r: true, val: (t) => t.r.range, html: (t) => (t.r.range ? `${fmtTime(t.r.range)} <span class="muted">(${t.r.rangeRank})</span>` : '–'), asc: true, cls: 'hide-sm' },
      { key: 'pts', label: 'VC-p', r: true, val: (t) => t.r.pts, html: (t) => t.r.pts },
    ],
  })));
}

function viewCompare(params) {
  const agg = aggregate(state.season, racesFor(state.season, state.gender));
  const list = [...agg.values()].sort((x, y) => y.pts - x.pts);
  let aId = params.get('a'), bId = params.get('b');
  if (aId && state.season.athletes[aId]?.gender && state.season.athletes[aId].gender !== state.gender) { setGender(state.season.athletes[aId].gender, false); return viewCompare(params); }
  if (!agg.has(aId)) aId = list[0]?.id;
  if (!agg.has(bId) || bId === aId) bId = list.find((x) => x.id !== aId)?.id;
  app.append(header('Jämför åkare', 'Två åkare sida vid sida – säsongens siffror och inbördes möten.'));
  if (!aId || !bId) { app.append(el('<p class="muted">För lite data för att jämföra.</p>')); return; }
  const opts = (sel) => list.map((x) => `<option value="${esc(x.id)}"${x.id === sel ? ' selected' : ''}>${esc(nameOf(x.id))} (${esc(x.nat)})</option>`).join('');
  const f = el(`<div class="filters"><select aria-label="Åkare 1">${opts(aId)}</select><span class="muted">mot</span><select aria-label="Åkare 2">${opts(bId)}</select></div>`);
  const [sa, sb] = f.querySelectorAll('select');
  const nav = () => go(`#/jamfor?a=${encodeURIComponent(sa.value)}&b=${encodeURIComponent(sb.value)}`);
  sa.onchange = nav; sb.onchange = nav;
  app.append(f);
  const A1 = agg.get(aId), B1 = agg.get(bId);
  let aAhead = 0, bAhead = 0;
  for (const r of racesFor(state.season, state.gender).filter((x) => x.done)) {
    const ra = r.results.find((x) => x.a === aId), rb = r.results.find((x) => x.a === bId);
    if (!ra?.rank || !rb?.rank) continue;
    if (ra.rank < rb.rank) aAhead++; else bAhead++;
  }
  const rows = [
    ['Världscuppoäng', A1.pts, B1.pts, (v) => v, 1],
    ['Inbördes möten', aAhead, bAhead, (v) => v, 1],
    ['Segrar', A1.wins, B1.wins, (v) => v, 1],
    ['Pallplatser', A1.podiums, B1.podiums, (v) => v, 1],
    ['Snittplacering', A1.avgRank, B1.avgRank, (v) => fmtNum(v), -1],
    ['Träff totalt', A1.hitPct, B1.hitPct, (v) => fmtPct(v), 1],
    ['Liggande', A1.pronePct, B1.pronePct, (v) => fmtPct(v), 1],
    ['Stående', A1.standPct, B1.standPct, (v) => fmtPct(v), 1],
    ['Åktid efter bästa', A1.medCoursePct, B1.medCoursePct, (v) => (v == null ? '–' : `+${fmtNum(v)} %`), -1],
    ['Vallentid/serie', A1.avgRange, B1.avgRange, (v) => fmtSec(v), -1],
    ['Skjuttid/serie', A1.avgShoot, B1.avgShoot, (v) => fmtSec(v), -1],
  ];
  const cls = (x, y, dir, side) => (x == null || y == null || x === y ? '' : (dir * (x - y) > 0) === (side === 0) ? 'best' : '');
  app.append(card(`${esc(nameOf(aId))} – ${esc(nameOf(bId))}`, `<div class="cmp">
    <div class="l"><b>${who(aId)}</b></div><div></div><div class="rt"><b>${who(bId)}</b></div>
    ${rows.map(([l, x, y, fmt, dir]) => `<div class="l ${cls(x, y, dir, 0)}">${fmt(x)}</div><div class="lbl">${l}</div><div class="rt ${cls(x, y, dir, 1)}">${fmt(y)}</div>`).join('')}
  </div>`));
  const ca = cumulative(state.season, state.gender, aId), cb = cumulative(state.season, state.gender, bId);
  if (ca.length > 1) {
    app.append(card('Poängutveckling', lineChart({
      labels: ca.map((p) => fmtDate(p.race.date)),
      series: [{ name: nameOf(aId), color: SERIES[0], values: ca.map((p) => p.y) }, { name: nameOf(bId), color: SERIES[1], values: cb.map((p) => p.y) }],
      tipTitle: (i) => `${ca[i].race.location} – ${raceTitle(ca[i].race)}`,
      tipValue: (k, i) => { const p = (k ? cb : ca)[i]; return `${p.y} p${p.r?.rank ? ` (${p.r.rank}:a)` : ''}`; },
    })));
  }
}

function viewNations() {
  app.append(header('Nationer', `Summerade världscuppoäng och skytte per nation, ${G()}. (Inte IBU:s officiella nationscup, som även räknar stafetter.)`));
  const rows = nations(state.season, state.gender);
  const max = rows[0]?.pts ?? 1;
  app.append(card('Nationer', table({
    rows, sortKey: 'pts',
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'nat', label: 'Nation', html: (r) => `<b>${esc(r.nat)}</b>` },
      { key: 'pts', label: 'Poäng', html: (r) => barCell(r.pts, max, r.pts) },
      { key: 'wins', label: 'Segrar', r: true },
      { key: 'podiums', label: 'Pallar', r: true },
      { key: 'athletes', label: 'Åkare', r: true, cls: 'hide-sm' },
      { key: 'hitPct', label: 'Träff', r: true, html: (r) => fmtPct(r.hitPct) },
      { key: 'top', label: 'Bäst', html: (r) => who(r.top.id, true), sort: false, cls: 'hide-sm' },
    ],
  })));
}

// ---------- Router ----------

const routes = [
  [/^\/$/, viewOverview], [/^\/stallning$/, viewStandings], [/^\/tavlingar$/, viewCalendar],
  [/^\/tavling\/(.+)$/, viewRace], [/^\/skytte$/, viewShooting], [/^\/spar$/, viewCourse],
  [/^\/vallen$/, viewRange], [/^\/akare$/, viewAthletes], [/^\/akare\/(.+)$/, viewAthlete],
  [/^\/jamfor$/, viewCompare], [/^\/nationer$/, viewNations],
];

function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

function setGender(g, rerender = true) {
  state.gender = g; store.set('gender', g);
  document.querySelectorAll('[data-gender]').forEach((b) => b.classList.toggle('on', b.dataset.gender === g));
  if (rerender) render();
}

function render() {
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(query);
  app.replaceChildren();
  document.querySelectorAll('.tabs a').forEach((a) => {
    const p = a.getAttribute('href').slice(1);
    a.classList.toggle('on', p === '/' ? path === '/' : (path === p || path.startsWith(`${p}/`)));
  });
  for (const [re, view] of routes) {
    const m = path.match(re);
    if (m) { view(...m.slice(1).map(decodeURIComponent), params); window.scrollTo(0, 0); return; }
  }
  app.append(el('<p>Sidan finns inte. <a href="#/">Till översikten</a></p>'));
}

async function init() {
  document.querySelectorAll('[data-gender]').forEach((b) => b.addEventListener('click', () => setGender(b.dataset.gender)));
  setGender(state.gender, false);
  try {
    const res = await fetch(`data/season.json?t=${Date.now()}`);
    if (!res.ok) throw new Error(res.status);
    state.season = prepare(await res.json());
  } catch (e) {
    app.innerHTML = `<p>Kunde inte läsa säsongsdata (${esc(e.message)}).</p>`;
    return;
  }
  const s = state.season;
  if (s.source === 'demo') {
    document.getElementById('banner').innerHTML = '<div class="banner"><b>Demoläge:</b> åkare och resultat är påhittade för att visa plattformen. Riktig data kopplas in via IBU-hämtaren (se README).</div>';
  }
  document.getElementById('foot').innerHTML = `Data: ${s.source === 'ibu' ? 'IBU / biathlonresults.com' : 'demodata'} · senast uppdaterad ${new Date(s.updated).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })}`;
  window.addEventListener('hashchange', render);
  render();
}

init();
