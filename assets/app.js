import { DISC, RELAY_NAME, aggregate, prepare, racesFor, standings } from './stats.js';
import { el, esc, fmtNum, fmtPct, table } from './ui.js';
import { allRaces, startLive } from './live.js';
import { A, app, avatar, card, fmtWhen, href, nameOf, raceTitle, state, store, sw } from './core.js';
import { viewAthlete, viewAthletes, viewCalendar, viewCompare, viewCourse, viewNations, viewOverview, viewRace, viewRange, viewShooting, viewStandings } from './views.js';
import { forecastCache, viewApp, viewChamp, viewNews, viewOdds, viewRelays } from './views2.js';
import { viewArena, viewArenas } from './views3.js';
import { viewTips } from './views4.js';

// ---------- Router: #vy eller #vy-argument ----------

const views = {
  oversikt: viewOverview, stallning: viewStandings, tavlingar: viewCalendar, tavling: viewRace,
  skytte: viewShooting, spar: viewCourse, vallen: viewRange, akare: (id) => (id ? viewAthlete(id) : viewAthletes()),
  jamfor: viewCompare, nationer: viewNations, stafett: viewRelays, mastskap: viewChamp, nyheter: viewNews, notiser: viewApp, odds: viewOdds, arenor: viewArenas, arena: viewArena, tips: viewTips,
};
const tabOf = { arena: 'arenor', tavling: 'tavlingar' };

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
  document.querySelectorAll('.menu-btn, .menu-top').forEach((b) => b.setAttribute('aria-expanded', open));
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

// Visas i sidfoten så att man kan se vilken version telefonen kör.
const APP_VERSION = '29 nov 16.45';

async function init() {
  document.querySelectorAll('[data-gender]').forEach((b) => b.addEventListener('click', () => setGender(b.dataset.gender)));
  setGender(state.gender, false);
  document.querySelector('.menu-btn')?.addEventListener('click', () => setMenu(true));
  document.querySelector('.menu-top')?.addEventListener('click', () => setMenu(true));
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
  fetch('config.json').then((r) => (r.ok ? r.json() : null)).then((c) => { state.config = c; if (location.hash === '#notiser' || location.hash.startsWith('#tips')) render(false); }).catch(() => {});
  // Appen: hämta alltid senaste service worker och ladda om en gång när en ny version tagit över,
  // så att appen på hemskärmen inte fastnar på en gammal version.
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => reg.update()).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
  }
  fetch(`data/news.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d?.items) return;
    state.news = d;
    if (!document.activeElement?.matches('input, select')) render(false);
  }).catch(() => {});
  fetch(`data/weather.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d) return;
    state.weather = d;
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
  document.getElementById('foot').innerHTML = `Version ${APP_VERSION} · Åkarbilder: Wikimedia Commons (fotograf och licens anges på varje profil) · Data: ${SRC[s.source] ?? s.source} · uppdaterad ${new Date(s.updated).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'medium', timeStyle: 'short' })}`;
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

export { careerCard, fetchSeason, go, render, setGender, shareButton };

init();
