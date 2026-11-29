import { DISC, DISC_SHORT, prepare, racesFor, aggregate, standings, nations, cumulative, ranked, RELAY_GROUP, RELAY_NAME, relaysFor, relayStandings, relayAthletes, relayShooting } from './stats.js';
import { startLive, allRaces } from './live.js';
import { forecast, raceEntries, toOdds } from './model.js';
import { simulateWorldCup, oddsHistory, CUP_DISCS, lastStanding, eloRanking, forecastTrack } from './analysis.js';
import { esc, el, fmtTime, fmtBehind, fmtPct, fmtNum, fmtSec, fmtDate, rankBadge, shotsHtml, relayShotsHtml, barCell, table, lineChart } from './ui.js';

const app = document.getElementById('app');
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* privat läge */ } },
};
// Filter hålls i minnet per vy (adresserna är enkla #namn så att de fungerar överallt).
const state = { gender: store.get('gender', 'W'), season: null, f: {}, cmpB: null, q: '', swe: store.get('swe', '0') === '1', favs: new Set(JSON.parse(store.get('favs', '[]'))) };
// Sverige-filtret: visa bara svenska åkare i åkartabeller (placeringarna behålls).
const natOfRow = (r) => r.nat ?? A(r.a ?? r.id)?.nat;
const sw = (rows) => (state.swe ? rows.filter((r) => natOfRow(r) === 'SWE') : rows);
const isFav = (id) => state.favs.has(id);
function toggleFav(id) {
  if (state.favs.has(id)) state.favs.delete(id); else state.favs.add(id);
  store.set('favs', JSON.stringify([...state.favs]));
  render(false);
}
const F = (view) => (state.f[view] ??= { d: '', min: 0 });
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
const href = (view, arg) => `#${view}${arg ? `-${encodeURIComponent(arg)}` : ''}`;
// Åkarbild (Wikimedia Commons) eller initialer.
const photoOf = (id) => state.photos?.[id];
function avatar(id, size = 28) {
  const p = photoOf(id);
  const ini = nameOf(id).split(/\s+/).map((w) => w[0]).filter(Boolean);
  const initials = `<span class="avatar ini" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px" aria-hidden="true">${esc((ini[0] ?? '') + (ini.at(-1) ?? ''))}</span>`;
  // Går bilden inte att ladda visas initialerna i stället.
  if (p) return `<img class="avatar" src="${esc(p.src)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" style="width:${size}px;height:${size}px" title="Foto: ${esc(p.artist)} (${esc(p.license)})" onerror="this.outerHTML=this.dataset.fallback" data-fallback="${esc(initials)}">`;
  return initials;
}
const whoPic = (id, nat = true) => `<span class="with-pic">${avatar(id)}${who(id, nat)}</span>`;
const who = (id, nat = true) => `<span class="name${isFav(id) ? ' fav' : ''}">${isFav(id) ? '<span class="star" aria-label="Favorit">★</span>' : ''}<a href="${href('akare', id)}">${esc(nameOf(id))}</a>${nat ? `<span class="nat">${esc(A(id).nat)}</span>` : ''}</span>`;
const raceTitle = (r) => `${DISC[r.discipline] ?? r.discipline}${r.km ? ` ${String(r.km).replace('.', ',')} km` : ''}`;
const raceLink = (r) => `<a href="${href('tavling', r.id)}">${esc(r.location)} · ${esc(raceTitle(r))}</a>`;
const G = () => (state.gender === 'M' ? 'herrar' : 'damer');
const done = () => racesFor(state.season, state.gender).filter((r) => r.done);
const minRacesDefault = () => Math.max(1, Math.min(3, Math.ceil(done().length / 4)));
const time = (s) => `<span class="time">${s}</span>`;
// "sön 29 nov · 13:00" (lokal tid)
const fmtWhen = (r) => `${fmtDate(r.date, true)}${r.start ? ` · ${new Date(`${r.start}Z`).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })}` : ''}`;
// Finns åktider/vallentider (IBU-analys) för vald klass?
const hasAnalysis = () => done().some((r) => r.results.some((x) => x.course != null || x.range != null));
const noAnalysisCard = (what) => card(`${what} saknas än`, `<p class="muted" style="margin:0;max-width:60ch">${what} kommer från IBU:s detaljerade tidtagning. Wikipedia, som är källan just nu, har bara placering, tid och skytte. Så fort IBU-nyckeln är inlagd fylls den här sidan i automatiskt.</p>`);

function segmented(options, current, onPick) {
  const s = el(`<div class="seg" role="group">${options.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === current ? 'on' : ''}" aria-pressed="${v === current}">${l}</button>`).join('')}</div>`);
  s.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) onPick(b.dataset.v); });
  return s;
}
const discOptions = (withAll = true) => {
  const present = new Set(racesFor(state.season, state.gender).map((r) => r.discipline));
  return [...(withAll ? [['', 'Alla']] : []), ...Object.entries(DISC).filter(([k]) => present.has(k))];
};
function card(title, body, aside = '') {
  const c = el(`<section class="card"><div class="card-head"><h2>${title}</h2>${aside ? `<span class="aside">${aside}</span>` : ''}</div></section>`);
  if (body instanceof Node) c.append(body); else if (body) c.insertAdjacentHTML('beforeend', body);
  return c;
}
const tiles = (items) => el(`<div class="tiles">${items.map(([k, v, s]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s ?? ''}</div></div>`).join('')}</div>`);
const header = (title, sub, eyebrow = '') => el(`<div>${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}<h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>`);
const grid = (...children) => { const g = el('<div class="grid"></div>'); g.append(...children.filter(Boolean)); return g; };
function minFilter(value, onChange) {
  const l = el(`<label class="inline" for="min-races">Minst <input id="min-races" type="number" inputmode="numeric" min="1" max="99" value="${value}" style="width:64px"> lopp</label>`);
  l.querySelector('input').addEventListener('change', (e) => onChange(Math.max(1, Number(e.target.value) || 1)));
  return l;
}
function discAndMinFilters(view) {
  const f = F(view);
  const box = el('<div class="filters"></div>');
  box.append(segmented(discOptions(), f.d, (v) => { f.d = v; render(false); }), minFilter(f.min || minRacesDefault(), (m) => { f.min = m; render(false); }));
  return box;
}

// ---------- Jämförelse med föregående säsong ----------
// Värdet från föregående säsong visas inom parentes: "87,5 % (84,1 %)".
const prevCache = new Map();
function prevAgg(gender, disc) {
  const ps = state.prevSeason;
  if (!ps) return null;
  const k = `${ps.seasonId}|${gender}|${disc || ''}`;
  if (!prevCache.has(k)) prevCache.set(k, aggregate(ps, racesFor(ps, gender, disc || undefined)));
  return prevCache.get(k);
}
function wp(id, key, fmt, disc) {
  const v = prevAgg(state.gender, disc)?.get(id)?.[key];
  return v == null ? '' : ` <span class="prev" title="${esc(state.prevSeason.season)}">(${fmt(v)})</span>`;
}
function wpNat(nat) {
  const ps = state.prevSeason;
  if (!ps) return '';
  const k = `nat|${ps.seasonId}|${state.gender}`;
  if (!prevCache.has(k)) prevCache.set(k, new Map(nations(ps, state.gender).map((n) => [n.nat, n])));
  const v = prevCache.get(k).get(nat)?.hitPct;
  return v == null ? '' : ` <span class="prev">(${fmtPct(v)})</span>`;
}
function fieldPrev(kind, disc) {
  const m = prevAgg(state.gender, disc);
  if (!m) return '';
  let n = 0, h = 0;
  for (const a of m.values()) {
    for (const p of kind === 'all' ? ['P', 'S'] : [kind]) { n += a.shots[p].n; h += a.shots[p].h; }
  }
  return n ? ` · ${esc(state.prevSeason.season)}: ${fmtPct((h / n) * 100)}` : '';
}
const prevNote = () => (state.prevSeason ? `Inom parentes: ${esc(state.prevSeason.season)}` : '');

// Tunga beräkningar görs efter att sidan ritats och sparas tills datan ändras.
const calcCache = new Map();
function later(key, compute, fill) {
  const k = `${key}|${state.season.seasonId}|${state.season.updated}|${state.gender}|${state.prior?.size ?? 0}`;
  if (calcCache.has(k)) { fill(calcCache.get(k)); return; }
  setTimeout(() => { const v = compute(); calcCache.set(k, v); fill(v); }, 30);
}
const allSeasons = () => Promise.all((state.seasons ?? []).map((e) => fetchSeason(e.file).catch(() => null))).then((l) => l.filter(Boolean));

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
    blocks.unshift(card(next.live ? 'Pågår nu' : 'Nästa lopp', `<a class="race-item" href="${href('tavling', next.id)}"><span class="when">${fmtWhen(next)}</span><span class="what">${esc(next.location)} · ${esc(raceTitle(next))}</span><span class="badge next">${next.startList ? 'Startlista klar' : 'Kommande'}</span></a>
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
  const rows = res.map((r) => ({ ...r, missTot: r.misses?.reduce((x, y) => x + y, 0) ?? null }));
  out.append(card('Resultat', table({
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
  if (state.seasons?.length > 1) out.append(careerCard(id));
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

// ---------- Mästerskap (VM/OS) ----------

function viewChamp(id) {
  const ch = state.season.champ;
  if (!ch) { app.append(el('<p class="muted">Inget mästerskap den här säsongen.</p>')); return; }
  const year = (ch.races[0]?.date ?? '').slice(0, 4);
  app.append(header(`${ch.title} ${year} · ${esc(ch.location)}`, `${ch.title === 'OS' ? 'Olympiska spelen' : 'Världsmästerskapen'} räknas inte in i världscupen.`, 'Mästerskap'));
  const out = el('<div class="stack"></div>');
  const all = [...ch.races.map((r) => ({ ...r, kind: 'race' })), ...ch.relays.map((r) => ({ ...r, kind: 'relay' }))].sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date));
  // Medaljtabell
  const medals = new Map();
  const ath = new Map();
  for (const r of all.filter((x) => x.status === 'done' || x.done)) {
    for (const res of r.results.filter((x) => x.rank && x.rank <= 3)) {
      const nat = res.nat ?? A(res.a)?.nat;
      const m = medals.get(nat) ?? { nat, g: 0, s: 0, b: 0 };
      m[['g', 's', 'b'][res.rank - 1]]++;
      medals.set(nat, m);
      const people = res.team ? res.team.map((t) => t.a) : [res.a];
      for (const p of new Set(people)) {
        const x = ath.get(p) ?? { id: p, g: 0, s: 0, b: 0 };
        x[['g', 's', 'b'][res.rank - 1]]++;
        ath.set(p, x);
      }
    }
  }
  const sortM = (a, b) => b.g - a.g || b.s - a.s || b.b - a.b;
  const medalCols = (first) => [first,
    { key: 'g', label: 'Guld', r: true, html: (r) => `<span class="medal g">${r.g}</span>` },
    { key: 's', label: 'Silver', r: true, html: (r) => `<span class="medal s">${r.s}</span>` },
    { key: 'b', label: 'Brons', r: true, html: (r) => `<span class="medal b">${r.b}</span>` },
    { key: 'tot', label: 'Totalt', r: true, val: (r) => r.g + r.s + r.b, html: (r) => r.g + r.s + r.b }];
  if (medals.size) {
    out.append(grid(
      card('Medaljtabell', table({ rows: [...medals.values()].sort(sortM), sortKey: 'g', cols: medalCols({ key: 'nat', label: 'Nation', html: (r) => `<b>${esc(r.nat)}</b>` }) })),
      card('Flest medaljer', table({ rows: sw([...ath.values()].sort(sortM)), sortKey: 'g', limit: 10, cols: medalCols({ key: 'id', label: 'Åkare', html: (r) => who(r.id), sort: false }) })),
    ));
  } else {
    out.append(card('Medaljtabell', '<p class="muted" style="margin:0">Fylls i när mästerskapet börjar.</p>'));
  }
  const list = all.map((r) => {
    const w = r.results.find((x) => x.rank === 1);
    const title = r.kind === 'relay' ? RELAY_NAME[r.category] : `${raceTitle(r)} ${r.gender === 'M' ? 'herrar' : 'damer'}`;
    return `<a class="race-item" href="${href(r.kind === 'relay' ? 'stafett' : 'tavling', r.id)}"><span class="when">${fmtWhen(r)}</span><span class="what">${esc(title)}</span>
      ${w ? `<span class="win"><span class="dot-gold"></span>${esc(w.nat ?? nameOf(w.a))}</span>` : '<span class="badge">Kommande</span>'}</a>`;
  }).join('');
  out.append(card('Program', `<div class="race-list" style="display:grid;gap:8px">${list}</div>`));
  app.append(out);
}


// ---------- Nyheter ----------

function ago(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60e3);
  if (m < 60) return `${Math.max(1, m)} min sedan`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} tim sedan`;
  const d = Math.round(h / 24);
  return d === 1 ? 'i går' : `${d} dagar sedan`;
}
function newsList(items) {
  if (!items.length) return '<p class="muted" style="margin:0">Inga nyheter just nu.</p>';
  return `<ul class="news">${items.map((n) => `<li>
    <a class="news-title" href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>
    <div class="news-meta"><span>${esc(n.source ?? '')}</span><span>${ago(n.date)}</span>${n.lang === 'en' ? '<span class="nat">EN</span>' : ''}
      ${n.athletes.filter((id) => state.season.athletes[id]).map((id) => `<a class="chip" href="${href('akare', id)}">${esc(nameOf(id))}</a>`).join('')}</div>
  </li>`).join('')}</ul>`;
}

function viewNews() {
  const items = state.news?.items ?? [];
  const f = (state.f.news ??= { k: 'alla' });
  app.append(header('Nyheter', 'Rubriker om skidskytte från svenska och internationella medier. Artiklarna öppnas hos källan.', 'Nyheter'));
  const out = el('<div class="stack"></div>');
  const fl = el('<div class="filters"></div>');
  fl.append(segmented([['alla', 'Alla'], ['sv', 'Svenska'], ['en', 'Engelska'], ['akare', 'Med åkare'], ...(state.favs.size ? [['fav', 'Mina favoriter']] : [])], f.k, (v) => { f.k = v; render(false); }));
  out.append(fl);
  const list = items.filter((n) => f.k === 'alla' || n.lang === f.k || (f.k === 'akare' && n.athletes.length) || (f.k === 'fav' && n.athletes.some((id) => state.favs.has(id))))
    .filter((n) => !state.swe || n.lang === 'sv' || n.athletes.some((id) => A(id).nat === 'SWE'));
  out.append(card(`${list.length} nyheter`, newsList(list.slice(0, 80)), state.news ? `Uppdaterad ${ago(state.news.updated)}` : 'Laddar…'));
  app.append(out);
}


// ---------- Notiser och app ----------

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });

function viewApp() {
  const topic = state.config?.ntfyTopic;
  const ntfyWeb = topic ? `https://ntfy.sh/${encodeURIComponent(topic)}` : null;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  app.append(header('Notiser och app', 'Ha sajten som en app på hemskärmen och få notiser när loppen startar och avgörs.', 'Appen'));
  const out = el('<div class="stack"></div>');
  const inst = card('Lägg till på hemskärmen', standalone
    ? '<p style="margin:0">Du använder redan appen från hemskärmen.</p>'
    : `<ol class="steps">${ios
      ? '<li>Öppna sajten i <b>Safari</b>.</li><li>Tryck på dela-knappen (fyrkanten med en pil uppåt).</li><li>Välj <b>Lägg till på hemskärmen</b> och tryck <b>Lägg till</b>.</li>'
      : '<li>Öppna sajten i <b>Chrome</b>.</li><li>Tryck på knappen nedan, eller välj <b>Installera app</b> i menyn med tre prickar.</li>'}</ol>
      ${ios ? '' : '<button type="button" class="fav-btn on" id="install-btn">Installera appen</button>'}`);
  out.append(inst);
  inst.querySelector('#install-btn')?.addEventListener('click', async () => {
    if (!installPrompt) { alertInline(inst, 'Välj Installera app i webbläsarens meny (tre prickar).'); return; }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
  });
  out.append(card('Notiser', topic ? `
    <p style="margin:0 0 10px;max-width:65ch">Notiserna skickas via <b>ntfy</b>, en gratis notistjänst. Du får en notis 15 minuter före varje världscuplopp och när loppet är avgjort, med pallen och bästa svensk.</p>
    <ol class="steps">
      <li>Installera appen <b>ntfy</b> (finns i App Store och Google Play).</li>
      <li>Tryck på <b>+</b> och prenumerera på kanalen <code id="topic">${esc(topic)}</code> <button type="button" class="link" id="copy-topic">Kopiera</button></li>
      <li>Klart. Vill du hellre ha notiser i datorn: öppna <a href="${esc(ntfyWeb)}" target="_blank" rel="noopener">${esc(ntfyWeb.replace('https://', ''))}</a> och tryck på klockan för att slå på notiser i webbläsaren.</li>
    </ol>` : '<p class="muted" style="margin:0">Notiser är inte inställda.</p>'));
  out.querySelector('#copy-topic')?.addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(topic); e.target.textContent = 'Kopierat'; } catch { const r = document.createRange(); r.selectNodeContents(out.querySelector('#topic')); getSelection().removeAllRanges(); getSelection().addRange(r); }
  });
  app.append(out);
}
function alertInline(box, msg) { box.querySelector('.inline-msg')?.remove(); box.append(el(`<p class="inline-msg muted" style="margin:8px 0 0">${esc(msg)}</p>`)); }


// ---------- Odds ----------

function viewOdds() {
  app.append(header('Odds', 'Sajtens egna odds, framräknade genom att spela resten av säsongen 800 gånger med prognosmodellen. Uppdateras efter varje lopp. Inte spelbolagens odds.', G()));
  const out = el('<div class="stack"></div>');
  const all = racesFor(state.season, state.gender);
  if (!all.some((r) => !r.done) || state.isCurrent === false) {
    out.append(card('Säsongen är avgjord', '<p class="muted" style="margin:0">Det finns inga lopp kvar att räkna odds på.</p>'));
    app.append(out);
    return;
  }
  const main = card('Världscupen totalt', '<p class="muted" style="margin:0">Räknar…</p>');
  const cups = el('<div class="grid"></div>');
  const next = all.filter((r) => !r.done).sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date))[0];
  const nextCard = next && card(`Nästa lopp · ${esc(next.location)}`, table({
    rows: sw(raceForecast(next)).slice(0, 8), sortKey: 'win', stick: true,
    cols: [
      { key: 'n', label: '#', html: (r, i) => i + 1, sort: false },
      { key: 'a', label: 'Åkare', html: (r) => whoPic(r.a), sort: false },
      { key: 'win', label: 'Vinner', r: true, html: (r) => `<span class="odds">${fmtOdds(r.win)}</span>` },
      { key: 'podium', label: 'Pall', r: true, html: (r) => `<span class="odds">${fmtOdds(r.podium)}</span>` },
      { key: 'top10', label: 'Topp 10', r: true, html: (r) => fmtOdds(r.top10) },
    ],
  }), `${esc(raceTitle(next))} · ${fmtWhen(next)} · <a href="${href('tavling', next.id)}">Startlista</a>`);
  const hist = card('Oddsutveckling', '<p class="muted" style="margin:0">Räknar…</p>', 'Chans att vinna totalen efter varje lopp');
  out.append(main, cups, nextCard, hist);
  app.append(out);

  later('wcsim', () => simulateWorldCup(state.season, state.gender, { prior: state.prior }), (res) => {
    const prevKey = (state.season.races.filter((r) => r.gender === state.gender && r.done).sort((a, b) => (b.start || b.date).localeCompare(a.start || a.date))[0]);
    main.querySelector('p')?.remove();
    const rows = sw(res.rows.filter((r) => r.title >= 0.002 || r.top3 >= 0.02)).slice(0, 20);
    const fav = rows[0];
    main.before(tiles([
      ['Favorit', fav ? esc(nameOf(fav.id)) : '–', fav ? `odds ${fmtOdds(fav.title)} · ${pct0(fav.title)}` : ''],
      ['Lopp kvar', res.racesLeft, `${res.racesDone} avgjorda`],
      ['Bästa svensk', (() => { const s2 = res.rows.find((r) => A(r.id).nat === 'SWE'); return s2 ? esc(nameOf(s2.id)) : '–'; })(), (() => { const s2 = res.rows.find((r) => A(r.id).nat === 'SWE'); return s2 ? `odds ${fmtOdds(s2.title)}` : ''; })()],
    ]));
    main.append(table({
      rows, sortKey: 'title', stick: true,
      cols: [
        { key: 'n', label: '#', html: (r, i) => i + 1, sort: false },
        { key: 'id', label: 'Åkare', html: (r) => whoPic(r.id), sort: false },
        { key: 'title', label: 'Odds', r: true, html: (r) => `<span class="odds">${fmtOdds(r.title)}</span>` },
        { key: 'pct', label: 'Chans', r: true, val: (r) => r.title, html: (r) => pct0(r.title) },
        { key: 'top3', label: 'Topp 3', r: true, html: (r) => fmtOdds(r.top3) },
        { key: 'pts', label: 'Poäng', r: true },
      ],
    }));
    main.append(el('<p class="muted" style="margin:8px 0 0;font-size:13px">Odds = 1 / chans, utan spelbolagsmarginal. Odds 4,00 betyder 25 % chans. Topp 3 visas också som odds.</p>'));
    for (const d of CUP_DISCS) {
      if (!all.some((r) => (r.discipline === d || (d === 'IN' && r.discipline === 'SI')) && !r.done)) continue;
      const dr = sw([...res.rows].sort((a, b) => b.disc[d] - a.disc[d])).filter((r) => r.disc[d] >= 0.005).slice(0, 5);
      cups.append(card(`${DISC[d]}cupen`, table({
        rows: dr, sortKey: 'o',
        cols: [
          { key: 'id', label: 'Åkare', html: (r) => who(r.id), sort: false },
          { key: 'o', label: 'Odds', r: true, val: (r) => r.disc[d], html: (r) => `<span class="odds">${fmtOdds(r.disc[d])}</span>` },
          { key: 'p', label: 'Poäng', r: true, val: (r) => r.discPts[d], html: (r) => r.discPts[d] },
        ],
      })));
    }
    // Oddsutveckling för de fem största favoriterna.
    const ids = res.rows.slice(0, 5).map((r) => r.id);
    later(`oddshist|${ids.join(',')}`, () => oddsHistory(state.season, state.gender, { prior: state.prior, ids }), (h) => {
      hist.querySelector('p')?.remove();
      if (h.length < 2) { hist.append(el('<p class="muted" style="margin:0">Kurvan växer fram efter hand som loppen körs.</p>')); return; }
      const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', '#f2a600', '#6a4ce2'];
      hist.append(lineChart({
        labels: h.map((p) => (p.race ? fmtDate(p.race.date) : 'Start')),
        series: ids.map((id, k) => ({ name: nameOf(id), color: COLORS[k], values: h.map((p) => Math.round(p.probs[id] * 100)) })),
        yFmt: (v) => `${v} %`,
        tipTitle: (i) => (h[i].race ? `Efter ${h[i].race.location} · ${raceTitle(h[i].race)}` : 'Före säsongen'),
        tipValue: (k, i) => `${pct0(h[i].probs[ids[k]])} · odds ${fmtOdds(h[i].probs[ids[k]])}`,
      }));
    });
  });
}

// ---------- Inför loppet ----------

const fmtOdds = (p) => { const o = toOdds(p); return o == null ? '–' : o >= 100 ? Math.round(o).toString() : o.toFixed(2).replace('.', ','); };
const pct0 = (p) => (p >= 0.995 ? '>99 %' : p < 0.005 ? '<1 %' : `${Math.round(p * 100)} %`);
const clock = (iso) => (iso ? new Date(`${iso}Z`).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
const forecastCache = new Map();
function raceForecast(race) {
  const key = `${race.id}|${state.season.updated}|${race.startList?.length ?? 0}|${state.prior?.size ?? 0}`;
  if (!forecastCache.has(key)) forecastCache.set(key, forecast(raceEntries(state.season, race, state.prior)).sort((a, b) => b.win - a.win));
  return forecastCache.get(key);
}
function formOf(agg, id, n = 5) {
  const t = agg.get(id)?.timeline.filter((x) => x.r.rank).slice(-n) ?? [];
  return t.length ? t.reduce((a, x) => a + x.r.rank, 0) / t.length : null;
}

function viewPreview(race) {
  const out = el('<div class="stack"></div>');
  const fc = raceForecast(race);
  const agg = aggregate(state.season, racesFor(state.season, race.gender));
  const st = new Map(standings(state.season, race.gender).map((x) => [x.id, x._rank]));
  const hasList = !!race.startList?.length;
  const first = race.startList?.find((x) => x.order === 1);
  out.append(tiles([
    ['Start', race.start ? new Date(`${race.start}Z`).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' }) : '–', fmtDate(race.date, true)],
    ['Startande', hasList ? race.startList.length : '–', hasList ? 'enligt startlistan' : 'startlistan kommer dagen före'],
    ...(race.discipline === 'PU' && first ? [['Startar först', esc(nameOf(first.a)), 'ledare efter sprinten']] : []),
    ['Favorit', fc[0] ? esc(nameOf(fc[0].a)) : '–', fc[0] ? `${pct0(fc[0].win)} vinstchans · odds ${fmtOdds(fc[0].win)}` : ''],
  ]));
  out.append(card('Favoriter', table({
    rows: fc.slice(0, 10), sortKey: 'win', stick: true,
    cols: [
      { key: 'bib', label: 'Nr', r: true, html: (r) => r.bib ?? '' },
      { key: 'a', label: 'Åkare', html: (r) => whoPic(r.a), sort: false },
      { key: 'win', label: 'Vinst', r: true, html: (r) => `${time(pct0(r.win))} <span class="muted">${fmtOdds(r.win)}</span>` },
      { key: 'podium', label: 'Pall', r: true, html: (r) => `${pct0(r.podium)} <span class="muted">${fmtOdds(r.podium)}</span>` },
      { key: 'top10', label: 'Topp 10', r: true, html: (r) => pct0(r.top10) },
    ],
  }), 'Sajtens modell, inte spelbolagens odds. Grå siffra = odds utan marginal'));
  if (hasList) {
    const rows = fc.map((f) => {
      const s = agg.get(f.a);
      return { ...f, wc: st.get(f.a) ?? null, form: formOf(agg, f.a), hit: s?.hitPct ?? null, ski: s?.medCoursePct ?? null };
    });
    const pursuit = race.discipline === 'PU';
    out.append(card(pursuit ? 'Startordning' : 'Startlista', table({
      rows, sortKey: pursuit ? 'order' : 'bib', asc: true, stick: true,
      cols: [
        { key: pursuit ? 'order' : 'bib', label: pursuit ? 'Pos' : 'Nr', r: true, html: (r) => (pursuit ? r.order : r.bib) ?? '', asc: true },
        { key: 'a', label: 'Åkare', html: (r) => who(r.a), val: (r) => nameOf(r.a) },
        { key: 'start', label: pursuit ? 'Efter' : 'Start', r: true, html: (r) => (pursuit ? (r.gap ? `+${fmtTime(r.gap, 0)}` : '0') : clock(r.start)), val: (r) => r.start, asc: true },
        { key: 'wc', label: 'VC', r: true, asc: true },
        { key: 'form', label: 'Form', r: true, html: (r) => fmtNum(r.form), asc: true },
        { key: 'hit', label: 'Träff', r: true, html: (r) => fmtPct(r.hit, 0) },
        { key: 'ski', label: 'Åktid', r: true, html: (r) => (r.ski == null ? '–' : `+${fmtNum(r.ski)}%`), asc: true, cls: 'hide-sm' },
        { key: 'win', label: 'Vinst', r: true, html: (r) => pct0(r.win) },
      ],
    }), 'VC = placering i världscupen · Form = snittplacering senaste 5 loppen'));
  } else {
    const note = race.discipline === 'MS'
      ? 'Till masstarten kvalar de 20 bästa i världscupen och de 10 bästa på poäng från tävlingsortens tidigare lopp. Startlistan publiceras dagen före.'
      : race.discipline === 'PU' ? 'Jaktstarten startas i sprintens resultatordning med tidsskillnaderna från sprinten. Startordningen syns här när sprinten är avgjord.'
        : 'Startlistan publiceras normalt dagen före loppet och visas här med form och statistik för alla som startar.';
    out.append(card('Startlista', `<p class="muted" style="margin:0;max-width:65ch">${note}</p>`));
  }
  app.append(out);
}

// ---------- Stafett ----------

const myRelays = () => (state.season.relays ?? []).filter((r) => r.category === state.gender || r.category === 'MX' || r.category === 'SMX');
const relayItem = (r, withLoc = true) => {
  const w = r.results.find((x) => x.rank === 1);
  const s = r.results.find((x) => x.nat === 'SWE');
  return `<a class="race-item" href="${href('stafett', r.id)}"><span class="when">${fmtWhen(r)}</span>
    <span class="what">${withLoc ? `${esc(r.location)} · ` : ''}${relayTitle(r)}${s?.rank ? ` <span class="muted" style="font-weight:400">· SWE ${s.rank}:a</span>` : ''}</span>
    ${w ? `<span class="win"><span class="dot-gold"></span>${esc(w.nat)}</span>` : r.status === 'live' ? '<span class="badge live">Pågår</span>' : '<span class="badge">Kommande</span>'}</a>`;
};

const natCell = (nat) => `<span class="nat" style="font-size:12px;padding:1px 6px">${esc(nat)}</span>`;
const teamNames = (res) => res.team.filter((t, i, all) => all.findIndex((x) => x.a === t.a) === i).map((t) => `<a href="${href('akare', t.a)}">${esc(nameOf(t.a))}</a>`).join(' · ');
const relayTitle = (r) => `${RELAY_NAME[r.category]}${r.km ? ` ${esc(r.km)}` : ''}`;
const fmtPer = (x) => (x == null ? '–' : x.toFixed(2).replace('.', ','));

function viewRelays(id) {
  if (id) return viewRelay(id);
  // Öppna på den klass som senast hade stafett.
  const newest = (state.season.relays ?? []).filter((r) => r.status === 'done').sort((a, b) => (b.start || b.date).localeCompare(a.start || a.date))[0];
  const f = (state.f.stafett ??= { g: newest ? RELAY_GROUP[newest.category] : state.gender });
  const group = f.g;
  const all = relaysFor(state.season, group);
  const fin = all.filter((r) => r.status === 'done');
  app.append(header('Stafett', 'Stafettcupen, lagens resultat och skyttet sträcka för sträcka.', 'Stafetter'));
  const out = el('<div class="stack"></div>');
  const latest = (state.season.relays ?? []).filter((r) => r.status === 'done').sort((a, b) => (b.start || b.date).localeCompare(a.start || a.date)).slice(0, 4);
  if (latest.length) out.append(card('Senaste stafetterna', `<div class="race-list" style="display:grid;gap:8px">${latest.map(relayItem).join('')}</div>`, 'Alla klasser'));
  const fl = el('<div class="filters"></div>');
  fl.append(segmented([['W', 'Damer'], ['M', 'Herrar'], ['MX', 'Mixed']], group, (v) => { f.g = v; render(false); }));
  out.append(fl);
  const st0 = relayStandings(state.season, group);
  const offRelay = state.season.cups?.[group === 'MX' ? 'MXRL' : `${group}RL`];
  const st = offRelay?.length ? (() => {
    const by = new Map(offRelay.map((o) => [o.nat, o]));
    const rows = st0.map((n) => ({ ...n, pts: by.get(n.nat)?.score ?? n.pts, _rank: by.get(n.nat)?.rank ?? n._rank }));
    return rows.sort((a, b) => (a._rank ?? 99) - (b._rank ?? 99));
  })() : st0;
  const swe = st.find((n) => n.nat === 'SWE');
  const tot = st.reduce((a, n) => ({ spare: a.spare + n.spare, stages: a.stages + n.stages }), { spare: 0, stages: 0 });
  out.append(tiles([
    ['Avgjorda', `${fin.length} av ${all.length}`, group === 'MX' ? 'mixed och singelmixed' : 'stafetter'],
    ['Leder stafettcupen', st[0] ? esc(st[0].nat) : '–', st[0] ? `${st[0].pts} p · ${st[0].wins} segrar` : ''],
    ['Sverige', swe ? `${swe._rank}:a` : '–', swe ? `${swe.pts} p · ${swe.podiums} pallar` : 'inga resultat än'],
    ['Extraskott', tot.stages ? fmtPer(tot.spare / tot.stages) : '–', 'per skjutning, hela fältet'],
  ]));
  out.append(card(group === 'MX' ? 'Mixedstafettcupen' : 'Stafettcupen', table({
    rows: st, sortKey: 'pts', stick: true,
    cols: [
      { key: '_rank', label: '#', html: (r) => rankBadge(r._rank), asc: true },
      { key: 'nat', label: 'Nation', html: (r) => `<b>${esc(r.nat)}</b>` },
      { key: 'pts', label: 'Poäng', r: true, html: (r) => time(r.pts) },
      { key: 'wins', label: 'Segrar', r: true },
      { key: 'podiums', label: 'Pallar', r: true },
      { key: 'avgRank', label: 'Snittplac.', r: true, html: (r) => fmtNum(r.avgRank), asc: true },
      { key: 'sparePer', label: 'Extra/skj.', r: true, html: (r) => fmtPer(r.sparePer), asc: true },
      { key: 'penPer', label: 'Straff/lopp', r: true, html: (r) => fmtNum(r.penPer), asc: true },
      { key: 'starts', label: 'Starter', r: true, cls: 'hide-sm' },
    ],
  }), `${offRelay?.length ? 'Officiella poäng från IBU' : 'Poäng enligt världscupskalan'}. Extra = extraskott per skjutning`));
  const list = el('<div class="race-list" style="display:grid;gap:8px"></div>');
  list.innerHTML = all.map(relayItem).join('') || '<p class="muted">Inga stafetter i kalendern.</p>';
  out.append(card('Lopp', list));
  const ath = relayAthletes(state.season, group).filter((a) => a.stages);
  if (ath.length) {
    out.append(card('Skyttet i stafett', table({
      rows: sw(ath), sortKey: 'sparePer', asc: true, stick: true, limit: 25,
      cols: [
        { key: 'legs', label: 'Str.', r: true },
        { key: 'id', label: 'Åkare', html: (r) => who(r.id), val: (r) => nameOf(r.id) },
        { key: 'sparePer', label: 'Extra/skj.', r: true, html: (r) => time(fmtPer(r.sparePer)), asc: true },
        { key: 'cleanPct', label: 'Felfria', r: true, html: (r) => fmtPct(r.cleanPct, 0) },
        { key: 'pen', label: 'Straff', r: true, asc: true },
        { key: 'stages', label: 'Skjutn.', r: true, cls: 'hide-sm' },
        { key: 'best', label: 'Bästa', r: true, asc: true, cls: 'hide-sm' },
      ],
    }), 'Felfria = skjutningar utan extraskott och straffrunda'));
  }
  app.append(out);
}

function viewRelay(id) {
  const race = [...(state.season.relays ?? []), ...(state.season.champ?.relays ?? [])].find((r) => r.id === id);
  if (!race) { app.append(el('<p>Stafetten hittades inte. <a href="#stafett">Alla stafetter</a></p>')); return; }
  const tab = document.querySelector('.tabs a[data-tab="stafett"]'); tab?.classList.add('on');
  app.append(header(`${esc(race.location)} · ${relayTitle(race)}`, `${fmtDate(race.date, true)}${race.start ? ` · ${race.start.slice(11, 16)}` : ''}${race.order ? ` · startordning ${race.order === 'W-M' ? 'damer–herrar' : 'herrar–damer'}` : ''}`, 'Stafett'));
  if (race.status !== 'done') { app.append(card('Inga resultat ännu', '<p class="muted" style="margin:0">Stafetten är inte avgjord. Resultaten kommer här efter målgång.</p>')); return; }
  const out = el('<div class="stack"></div>');
  if (race.partial) out.append(el('<div class="banner" style="margin:0">Hittills finns bara pallen. Hela resultatlistan med skytte fylls i när Wikipedia har uppdaterat loppet.</div>'));
  const C = ['var(--gold)', 'var(--silver)', 'var(--bronze)'], L = ['Guld', 'Silver', 'Brons'];
  const pod = race.results.filter((r) => r.rank && r.rank <= 3).sort((a, b) => a.rank - b.rank);
  out.append(el(`<div class="podium">${pod.map((r) => `<div class="pod" style="--c:${C[r.rank - 1]}"><div class="place">${L[r.rank - 1]}</div>
    <div class="who" style="font:700 22px var(--font-num)">${esc(r.nat)}</div><div class="team" style="min-width:0">${teamNames(r)}</div>
    ${r.total != null ? `<div class="time" style="margin-top:6px">${r.rank === 1 ? fmtTime(r.total) : fmtBehind(r.behind)}</div>` : ''}</div>`).join('')}</div>`));
  const rows = race.results.map((r) => ({ ...r, ...relayShooting(r) }));
  const hasShoot = rows.some((r) => r.stages);
  out.append(card('Resultat', table({
    rows, sortKey: 'rank', asc: true, stick: true,
    cols: [
      { key: 'rank', label: '#', html: (r) => (r.rank ? rankBadge(r.rank) : `<span class="irm">${esc(r.irm ?? '')}</span>`), asc: true },
      { key: 'nat', label: 'Lag', html: (r) => `<b>${esc(r.nat)}</b><span class="team">${teamNames(r)}</span>` },
      ...(rows.some((r) => r.total != null) ? [{ key: 'total', label: 'Tid', r: true, html: (r) => time(r.rank === 1 ? fmtTime(r.total) : fmtBehind(r.behind)), asc: true }] : []),
      ...(hasShoot ? [
        { key: 'pen', label: 'Straff', r: true, asc: true },
        { key: 'spare', label: 'Extra', r: true, asc: true },
      ] : []),
      { key: 'pts', label: 'P', r: true },
    ],
  })));
  if (hasShoot) {
    const legs = race.results.flatMap((r) => r.team.map((t, i) => ({ ...t, leg: i + 1, nat: r.nat, rank: r.rank, pen: t.stages.reduce((a, x) => a + x.pen, 0), spare: t.stages.reduce((a, x) => a + x.spare, 0) })));
    out.append(card('Sträcka för sträcka', table({
      rows: legs, sortKey: legs.some((l) => l.time != null) ? 'time' : 'spare', asc: true, stick: true,
      cols: [
        { key: 'leg', label: 'Str.', r: true },
        { key: 'a', label: 'Åkare', html: (r) => who(r.a), val: (r) => nameOf(r.a) },
        ...(legs.some((l) => l.time != null) ? [
          { key: 'time', label: 'Sträcktid', r: true, html: (r) => time(fmtTime(r.time)), asc: true },
          { key: 'legRank', label: 'Plac.', r: true, asc: true },
        ] : []),
        { key: 'sh', label: 'Skytte', html: (r) => relayShotsHtml(r.stages), val: (r) => r.spare + r.pen * 3, asc: true },
        { key: 'spare', label: 'Extra', r: true, asc: true },
        { key: 'pen', label: 'Straff', r: true, asc: true },
        { key: 'rank', label: 'Lagets plac.', r: true, asc: true, cls: 'hide-sm' },
      ],
    }), 'Vit = träff, svart = straffrunda, streck = extraskott'));
  }
  app.append(out);
}

// ---------- Router: #vy eller #vy-argument ----------

const views = {
  oversikt: viewOverview, stallning: viewStandings, tavlingar: viewCalendar, tavling: viewRace,
  skytte: viewShooting, spar: viewCourse, vallen: viewRange, akare: (id) => (id ? viewAthlete(id) : viewAthletes()),
  jamfor: viewCompare, nationer: viewNations, stafett: viewRelays, mastskap: viewChamp, nyheter: viewNews, notiser: viewApp, odds: viewOdds,
};
const tabOf = { tavling: 'tavlingar' };

function parseHash() {
  // Äldre länkar av typen #/akare/ID stöds fortfarande.
  const raw = decodeURIComponent(location.hash.slice(1)).replace(/^\//, '').replace('/', '-').split('?')[0];
  const i = raw.indexOf('-');
  const view = (i < 0 ? raw : raw.slice(0, i)) || 'oversikt';
  return { view: views[view] ? view : null, arg: i < 0 ? null : raw.slice(i + 1) };
}

function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

function setGender(g, rerender = true) {
  state.gender = g; store.set('gender', g);
  document.querySelectorAll('[data-gender]').forEach((b) => { b.classList.toggle('on', b.dataset.gender === g); b.setAttribute('aria-pressed', b.dataset.gender === g); });
  if (rerender) render(false);
}

// ---------- Sök ----------
function openSearch(open = true) {
  const box = document.getElementById('search');
  box.hidden = !open;
  if (open) { const i = document.getElementById('search-input'); i.value = ''; runSearch(''); i.focus(); }
}
function runSearch(q) {
  const ul = document.getElementById('search-results');
  const t = q.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const fold = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (t.length < 2) { ul.innerHTML = '<li class="muted">Skriv minst två bokstäver.</li>'; return; }
  const ath = Object.entries(state.season.athletes).filter(([, a]) => fold(a.name).includes(t)).slice(0, 8)
    .map(([id, a]) => ({ h: href('akare', id), html: `${avatar(id, 28)}<span><b>${esc(nameOf(id))}</b> <span class="nat">${esc(a.nat)}</span><br><span class="muted">${a.gender === 'M' ? 'Herrar' : a.gender === 'W' ? 'Damer' : 'Åkare'}</span></span>` }));
  const races = allRaces(state.season).filter((r) => fold(r.location).includes(t) || fold(r.category ? RELAY_NAME[r.category] : DISC[r.discipline]).includes(t)).slice(0, 6)
    .map((r) => ({ h: href(r.category ? 'stafett' : 'tavling', r.id), html: `<span class="search-ico">🏁</span><span><b>${esc(r.location)}</b> · ${r.category ? RELAY_NAME[r.category] : `${esc(raceTitle(r))} ${r.gender === 'M' ? 'herrar' : 'damer'}`}<br><span class="muted">${fmtWhen(r)}</span></span>` }));
  const nats = [...new Set(Object.values(state.season.athletes).map((a) => a.nat))].filter((n) => fold(n).includes(t)).slice(0, 3)
    .map((n) => ({ h: '#nationer', html: `<span class="search-ico nat">${esc(n)}</span><span><b>${esc(n)}</b><br><span class="muted">Nation</span></span>` }));
  const all = [...ath, ...races, ...nats];
  ul.innerHTML = all.length ? all.map((x) => `<li><a href="${x.h}">${x.html}</a></li>`).join('') : '<li class="muted">Inga träffar.</li>';
}

// Dela en sida (telefonens delningsmeny, annars kopiera länken).
function shareButton(title) {
  const b = el('<button type="button" class="fav-btn share-btn">Dela</button>');
  b.onclick = async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title, text: `${title} – Skidskyttestatistik`, url });
      else { await navigator.clipboard.writeText(url); b.textContent = 'Länken kopierad'; }
    } catch { /* avbrutet */ }
  };
  return b;
}

// Utfällbar meny på mobil.
function setMenu(open) {
  const nav = document.getElementById('side-nav');
  if (!nav) return;
  nav.classList.toggle('open', open);
  document.querySelector('.nav-backdrop').hidden = !open;
  document.querySelector('.menu-btn')?.setAttribute('aria-expanded', open);
  if (open) nav.querySelector('a.on, a')?.focus();
}

function syncChampTab() {
  const ch = state.season?.champ;
  document.querySelectorAll('[data-tab="mastskap"]').forEach((tab) => {
    tab.hidden = !ch;
    if (ch) tab.textContent = ch.title;
  });
}

function render(scrollTop = true) {
  syncChampTab();
  const { view, arg } = parseHash();
  const y = window.scrollY;
  app.replaceChildren();
  const tab = tabOf[view] ?? view;
  document.querySelectorAll('[data-tab]').forEach((a) => {
    const on = a.dataset.tab === tab;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  // Markera Meny-knappen när sidan bara finns i den utfällbara menyn.
  document.querySelector('.menu-btn')?.classList.toggle('on', !['oversikt', 'stallning', 'tavlingar', 'nyheter'].includes(tab));
  setMenu(false);
  if (!view) { app.append(el('<p>Sidan finns inte. <a href="#oversikt">Till översikten</a></p>')); return; }
  if (state.swe) {
    const note = el('<div class="filter-note"><span class="flag-se"></span>Visar bara svenska åkare. <button type="button" class="link">Visa alla</button></div>');
    note.querySelector('button').onclick = () => document.getElementById('swe-toggle').click();
    app.append(note);
  }
  views[view](arg);
  window.scrollTo(0, scrollTop ? 0 : y);
}

function updateLiveBanner() {
  const live = allRaces(state.season).filter((r) => r.live);
  let el2 = document.getElementById('live-banner');
  if (!live.length) { el2?.remove(); return; }
  if (!el2) { el2 = document.createElement('div'); el2.id = 'live-banner'; document.getElementById('banner').before(el2); }
  const t = live[0].liveUpdated ? new Date(live[0].liveUpdated).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' }) : '';
  el2.innerHTML = `<div class="banner live-banner"><span class="live-dot"></span><b>Live</b> ${live.map((r) => `<a href="${href(r.category ? 'stafett' : 'tavling', r.id)}">${esc(r.location)} · ${r.category ? RELAY_NAME[r.category] : `${esc(raceTitle(r))} ${r.gender === 'M' ? 'herrar' : 'damer'}`}</a>`).join(', ')} <span class="muted">· uppdateras varje minut · senast ${t}</span></div>`;
}

// ---------- Säsonger och historik ----------

const seasonCache = new Map();
async function fetchSeason(file) {
  if (!seasonCache.has(file)) {
    seasonCache.set(file, fetch(`${file}?t=${Date.now()}`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }).then(prepare));
  }
  return seasonCache.get(file);
}

function setupSeasonSelect() {
  const sel = document.getElementById('season-select');
  if (!sel || state.seasons.length < 2) return;
  sel.hidden = false;
  sel.innerHTML = state.seasons.map((x) => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  sel.onchange = async () => {
    const e = state.seasons.find((x) => x.id === sel.value);
    state.season = await fetchSeason(e.file);
    state.isCurrent = !!e.current;
    // Jämför alltid med säsongen före den som visas.
    const i = state.seasons.indexOf(e);
    state.prevSeason = state.seasons[i + 1] ? await fetchSeason(state.seasons[i + 1].file).catch(() => null) : null;
    updateSeasonNote();
    render(false);
  };
}

function updateSeasonNote() {
  let n = document.getElementById('season-note');
  if (state.isCurrent !== false) { n?.remove(); return; }
  if (!n) { n = document.createElement('div'); n.id = 'season-note'; document.getElementById('banner').after(n); }
  n.innerHTML = `<div class="banner">Du tittar på säsongen <b>${esc(state.season.season)}</b>. <button type="button" class="link">Till innevarande säsong</button></div>`;
  n.querySelector('button').onclick = () => { const sel = document.getElementById('season-select'); sel.value = state.seasons[0].id; sel.onchange(); };
}

// Förra säsongens slutplacering = utgångsläge i prognosmodellen.
async function loadPrior() {
  const prev = state.seasons[1];
  if (!prev) return;
  try {
    const ps = await fetchSeason(prev.file);
    state.prior = new Map(['M', 'W'].flatMap((g) => standings(ps, g).map((x) => [x.id, x._rank])));
    state.prevSeason = ps;
    forecastCache.clear();
    if (!document.activeElement?.matches('input, select')) render(false);
  } catch { /* ingen historik */ }
}

// Karriär: åkarens siffror säsong för säsong (alla säsonger som finns i data).
function careerCard(id) {
  const box = card('Säsong för säsong', '<p class="muted" style="margin:0">Laddar tidigare säsonger…</p>');
  (async () => {
    const rows = [];
    for (const e of state.seasons) {
      try {
        const ss = await fetchSeason(e.file);
        const a = ss.athletes[id];
        if (!a) continue;
        const g = a.gender ?? A(id).gender;
        const agg = aggregate(ss, racesFor(ss, g)).get(id);
        if (!agg) continue;
        const rank = standings(ss, g).find((x) => x.id === id)?._rank ?? null;
        rows.push({ season: ss.season, id: e.id, rank, pts: agg.pts, starts: agg.starts, wins: agg.wins, podiums: agg.podiums, hit: agg.hitPct, prone: agg.pronePct, stand: agg.standPct, ski: agg.medCoursePct, best: agg.best });
      } catch { /* hoppa över */ }
    }
    box.querySelector('p')?.remove();
    if (rows.length < 2) { box.append(el('<p class="muted" style="margin:0">Ingen tidigare säsong i datan för den här åkaren.</p>')); return; }
    const [cur, prev] = rows;
    const d = (x, y, unit, better) => (x == null || y == null ? '' : `<span class="${(x - y) * better > 0 ? 'up' : (x - y) * better < 0 ? 'down' : 'muted'}">${x - y > 0 ? '+' : '−'}${fmtNum(Math.abs(x - y))}${unit}</span>`);
    box.append(el(`<p class="muted" style="margin:0 0 8px">Mot ${esc(prev.season)}: träff ${d(cur.hit, prev.hit, ' %-enh.', 1)} · åktid ${d(cur.ski, prev.ski, ' %-enh.', -1)}</p>`));
    box.append(table({
      rows, sortKey: 'season',
      cols: [
        { key: 'season', label: 'Säsong' },
        { key: 'rank', label: 'VC', r: true, html: (r) => (r.rank ? `${r.rank}:a` : '–'), asc: true },
        { key: 'pts', label: 'Poäng', r: true },
        { key: 'wins', label: 'Segrar', r: true },
        { key: 'podiums', label: 'Pallar', r: true },
        { key: 'hit', label: 'Träff', r: true, html: (r) => fmtPct(r.hit) },
        { key: 'ski', label: 'Åktid', r: true, html: (r) => (r.ski == null ? '–' : `+${fmtNum(r.ski)}%`), asc: true },
        { key: 'starts', label: 'Starter', r: true, cls: 'hide-sm' },
      ],
    }));
  })();
  return box;
}

async function init() {
  document.querySelectorAll('[data-gender]').forEach((b) => b.addEventListener('click', () => setGender(b.dataset.gender)));
  setGender(state.gender, false);
  document.querySelector('.menu-btn')?.addEventListener('click', () => setMenu(true));
  document.getElementById('search-btn').addEventListener('click', () => openSearch(true));
  document.getElementById('search-close').addEventListener('click', () => openSearch(false));
  document.getElementById('search').addEventListener('click', (e) => { if (e.target.id === 'search' || e.target.closest('a')) openSearch(false); });
  document.getElementById('search-input').addEventListener('input', (e) => runSearch(e.target.value));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') openSearch(false);
    if (e.key === '/' && !e.target.matches('input, select, textarea')) { e.preventDefault(); openSearch(true); }
  });
  document.querySelector('.side-close')?.addEventListener('click', () => setMenu(false));
  document.querySelector('.nav-backdrop')?.addEventListener('click', () => setMenu(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  const sweBtn = document.getElementById('swe-toggle');
  const syncSwe = () => { sweBtn.classList.toggle('on', state.swe); sweBtn.setAttribute('aria-pressed', state.swe); };
  syncSwe();
  sweBtn.addEventListener('click', () => { state.swe = !state.swe; store.set('swe', state.swe ? '1' : '0'); syncSwe(); render(false); });
  try {
    state.seasons = await fetch(`data/seasons.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    if (!state.seasons.length) state.seasons = [{ id: 'current', label: '', file: 'data/season.json', current: true }];
    state.season = await fetchSeason(state.seasons[0].file);
  } catch (e) {
    app.innerHTML = `<p>Kunde inte läsa säsongsdata (${esc(e.message)}). Ladda om sidan för att försöka igen.</p>`;
    return;
  }
  setupSeasonSelect();
  loadPrior();
  fetch('config.json').then((r) => (r.ok ? r.json() : null)).then((c) => { state.config = c; if (location.hash === '#notiser') render(false); }).catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  fetch(`data/news.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d?.items) return;
    state.news = d;
    if (!document.activeElement?.matches('input, select')) render(false);
  }).catch(() => {});
  fetch(`data/photos.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d?.photos) return;
    state.photos = d.photos;
    if (!document.activeElement?.matches('input, select')) render(false);
  }).catch(() => {});
  const s = state.season;
  if (s.source === 'demo') {
    document.getElementById('banner').innerHTML = '<div class="banner"><b>Demoläge.</b> Åkare och resultat är påhittade. Riktig världscupsdata från IBU visas så fort API-nyckeln är inlagd.</div>';
  } else if (s.source === 'wikipedia') {
    document.getElementById('banner').innerHTML = `<div class="banner"><b>Källa: Wikipedia.</b> ${(s.coverage?.notes ?? []).map(esc).join(' ')} Åk- och vallentider kommer när IBU-datan är inkopplad.</div>`;
  }
  const SRC = { ibu: 'IBU (bw.biathlonresults.com)', wikipedia: 'de.wikipedia.org (CC BY-SA)', demo: 'demodata' };
  document.getElementById('foot').innerHTML = `Åkarbilder: Wikimedia Commons (fotograf och licens anges på varje profil) · Data: ${SRC[s.source] ?? s.source} · uppdaterad ${new Date(s.updated).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'medium', timeStyle: 'short' })}`;
  window.addEventListener('hashchange', () => render());
  startLive(state, () => {
    prepare(state.season);
    updateLiveBanner();
    // Rita om vyer som visar resultat, men inte medan någon skriver i ett fält.
    if (!document.activeElement?.matches('input, select')) render(false);
  });
  let w = window.innerWidth;
  window.addEventListener('resize', () => { if (Math.abs(window.innerWidth - w) > 40) { w = window.innerWidth; render(false); } });
  render();
}

init();
