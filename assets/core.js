import { DISC, aggregate, nations, racesFor } from './stats.js';
import { el, esc, fmtDate, fmtPct } from './ui.js';
import { fetchSeason, render } from './app.js';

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

export { A, F, G, SERIES, allSeasons, app, avatar, calcCache, card, discAndMinFilters, discOptions, displayName, done, fieldPrev, fmtWhen, grid, hasAnalysis, header, href, isFav, later, minFilter, minRacesDefault, nameOf, natOfRow, noAnalysisCard, photoOf, prevAgg, prevCache, prevNote, raceLink, raceTitle, segmented, state, store, sw, tiles, time, toggleFav, who, whoPic, wp, wpNat };
