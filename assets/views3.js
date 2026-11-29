// Arenor och väder: arenasidor med historik över alla säsonger, väder vid start
// för varje lopp och åkarnas bästa arenor.
import { DISC } from './stats.js';
import { el, esc, fmtDate, fmtNum, fmtPct, rankBadge, table } from './ui.js';
import { A, allSeasons, app, card, displayName, header, href, raceTitle, state, tiles, who } from './core.js';

// Läge och höjd (samma som scripts/lib/venues.mjs).
const ARENAS = {
  'Kontiolahti': { alt: 120, nat: 'FIN' }, 'Hochfilzen': { alt: 970, nat: 'AUT' },
  'Le Grand-Bornand': { alt: 950, nat: 'FRA', same: 'Annecy-Le Grand-Bornand' }, 'Annecy-Le Grand-Bornand': { alt: 950, nat: 'FRA' },
  'Pokljuka': { alt: 1340, nat: 'SLO' }, 'Ruhpolding': { alt: 690, nat: 'GER' }, 'Antholz-Anterselva': { alt: 1630, nat: 'ITA' },
  'Nové Město na Moravě': { alt: 590, nat: 'CZE' }, 'Oberhof': { alt: 815, nat: 'GER' }, 'Östersund': { alt: 370, nat: 'SWE' },
  'Oslo': { alt: 320, nat: 'NOR' }, 'Otepää': { alt: 120, nat: 'EST' }, 'Lenzerheide': { alt: 1475, nat: 'SUI' },
  'Soldier Hollow, UT': { alt: 1700, nat: 'USA' }, 'Canmore': { alt: 1400, nat: 'CAN' },
};
const arenaOf = (loc) => ARENAS[loc]?.same ?? loc; // Le Grand-Bornand och Annecy-Le Grand-Bornand är samma arena
const arenaSlug = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const arenaLink = (loc) => `<a href="${href('arena', arenaSlug(arenaOf(loc)))}">${esc(arenaOf(loc))}</a>`;

const WX = [[0, '☀️', 'Klart'], [3, '⛅', 'Molnigt'], [48, '🌫️', 'Dimma'], [57, '🌦️', 'Duggregn'], [67, '🌧️', 'Regn'], [77, '🌨️', 'Snöfall'], [82, '🌧️', 'Regnskurar'], [86, '🌨️', 'Snöbyar'], [99, '⛈️', 'Åska']];
const wxOf = (code) => WX.find(([max]) => code <= max) ?? WX[1];
const COMPASS = ['N', 'NO', 'O', 'SO', 'S', 'SV', 'V', 'NV'];
const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];
const weatherOf = (race) => state.weather?.[race.id];
// Kort väderrad: "⛅ −2 °C · vind 3 m/s (byar 8) från NV".
function weatherLine(w) {
  if (!w) return '';
  const [, icon, txt] = wxOf(w.code);
  return `<span title="${txt}">${icon}</span> ${fmtNum(w.t).replace('-', '−')} °C · vind ${fmtNum(w.wind)} m/s (byar ${Math.round(w.gust)}) från ${compass(w.dir)}${w.snow > 0.2 ? ` · ${fmtNum(w.snow)} cm snö` : w.precip > 0.2 ? ` · ${fmtNum(w.precip)} mm nederbörd` : ''}`;
}
// Ruta på loppsidan (prognos före loppet, uppmätt väder efter).
function weatherCard(race) {
  if (race.live && race.liveWeather) {
    // Uppmätt just nu vid stadion (liveservern).
    const w = race.liveWeather;
    return el(`<p class="wx-line">🌡️ ${fmtNum(w.t).replace('-', '−')} °C · snö ${fmtNum(w.snow).replace('-', '−')} °C · vind ${fmtNum(w.wind)} m/s (byar ${fmtNum(w.gust)}) från ${compass(w.dir)} <span class="muted">· mätt på stadion ${new Date(w.at).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })}</span></p>`);
  }
  const w = weatherOf(race);
  if (!w) return null;
  const windy = w.gust >= 10 ? 'Byig vind – svårt på vallen.' : w.gust >= 7 ? 'Måttlig vind på vallen.' : 'Lugnt på vallen.';
  return el(`<p class="wx-line">${weatherLine(w)} <span class="muted">· ${w.final ? 'vid start' : 'prognos'} · ${windy} ${arenaLink(race.location)}</span></p>`);
}

const hitOf = (res) => {
  let shots = 0, miss = 0;
  for (const r of res) if (r.misses?.length) { shots += r.misses.length * 5; miss += r.misses.reduce((a, b) => a + b, 0); }
  return shots ? ((shots - miss) / shots) * 100 : null;
};
const nm = (s, id) => displayName(s.athletes?.[id]?.name ?? A(id).name);

// Alla individuella lopp över alla säsonger, med säsong.
async function arenaRaces() {
  const seasons = await allSeasons();
  const out = [];
  for (const s of seasons) for (const r of [...s.races, ...(s.champ?.races ?? [])]) if (r.done && r.results?.length) out.push({ r, s });
  return out;
}

function viewArenas() {
  app.append(header('Arenor', 'Väder, skytte och segrare på världscupens arenor sedan 2023/24'));
  const box = el('<div class="stack"><p class="muted">Räknar över alla säsonger…</p></div>');
  app.append(box);
  arenaRaces().then((all) => {
    const map = new Map();
    for (const { r } of all) {
      const k = arenaOf(r.location);
      if (!map.has(k)) map.set(k, { name: k, races: [], winds: [], hits: [], temps: [] });
      const m = map.get(k);
      m.races.push(r);
      const h = hitOf(r.results); if (h != null) m.hits.push(h);
      const w = weatherOf(r); if (w) { m.winds.push(w.gust); m.temps.push(w.t); }
    }
    const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
    const upcoming = new Map();
    for (const r of [...state.season.races, ...(state.season.champ?.races ?? [])]) if (!r.done && !upcoming.has(arenaOf(r.location))) upcoming.set(arenaOf(r.location), r);
    const rows = [...map.values()].map((m) => ({ ...m, alt: ARENAS[m.name]?.alt, nat: ARENAS[m.name]?.nat ?? '', n: m.races.length, hit: avg(m.hits), gust: avg(m.winds), temp: avg(m.temps), next: upcoming.get(m.name) }));
    box.replaceChildren(card('Alla arenor', table({
      rows, sortKey: 'hit',
      cols: [
        { key: 'name', label: 'Arena', html: (r) => `<a href="${href('arena', arenaSlug(r.name))}">${esc(r.name)}</a> <span class="nat">${esc(r.nat)}</span>`, asc: true },
        { key: 'alt', label: 'Höjd', r: true, html: (r) => (r.alt ? `${r.alt} m` : '–'), cls: 'hide-sm' },
        { key: 'n', label: 'Lopp', r: true },
        { key: 'hit', label: 'Fältets träff', r: true, html: (r) => fmtPct(r.hit) },
        { key: 'gust', label: 'Byar', r: true, html: (r) => (r.gust == null ? '–' : `${fmtNum(r.gust)} m/s`), asc: true },
        { key: 'temp', label: 'Temp', r: true, html: (r) => (r.temp == null ? '–' : `${fmtNum(r.temp).replace('-', '−')} °C`), cls: 'hide-sm' },
        { key: 'next', label: 'Nästa', html: (r) => (r.next ? fmtDate(r.next.date) : ''), val: (r) => r.next?.date, asc: true, cls: 'hide-sm' },
      ],
    }), 'Snitt per lopp sedan 2023/24 · byar = vindbyar vid start'));
    // Vind mot träff: blåsiga lopp ger sämre skytte.
    const pairs = all.map(({ r }) => [weatherOf(r)?.gust, hitOf(r.results)]).filter(([g, h]) => g != null && h != null);
    const bucket = (lo, hi) => { const l = pairs.filter(([g]) => g >= lo && g < hi).map(([, h]) => h); return [l.length, avg(l)]; };
    const B = [[0, 5, 'Under 5 m/s'], [5, 8, '5–8 m/s'], [8, 11, '8–11 m/s'], [11, 99, 'Över 11 m/s']].map(([lo, hi, label]) => [label, ...bucket(lo, hi)]);
    box.append(card('Vind och skytte', `<div class="bars">${B.filter(([, n]) => n).map(([label, n, h]) => `<div class="bar-row"><span>${label}</span><div class="bar"><i style="width:${Math.max(0, (h - 70) * 4)}%"></i></div><b>${fmtPct(h)}</b><span class="muted">${n} lopp</span></div>`).join('')}</div>`, 'Fältets träff efter vindbyar vid start'));
  });
}

function viewArena(slug) {
  const name = Object.keys(ARENAS).find((k) => arenaSlug(k) === slug && !ARENAS[k].same) ?? decodeURIComponent(slug ?? '');
  const info = ARENAS[name];
  app.append(header(esc(name), `${info ? `<span class="nat">${esc(info.nat)}</span> · ${info.alt} m ö.h. · ` : ''}<a href="#arenor">Alla arenor</a>`, 'Arena'));
  const box = el('<div class="stack"><p class="muted">Räknar över alla säsonger…</p></div>');
  app.append(box);
  arenaRaces().then((all) => {
    const here = all.filter(({ r }) => arenaOf(r.location) === name).sort((a, b) => b.r.date.localeCompare(a.r.date));
    if (!here.length) { box.replaceChildren(el('<p class="muted">Inga avklarade lopp på arenan i datan.</p>')); return; }
    const hits = here.map(({ r }) => hitOf(r.results)).filter((x) => x != null);
    const ws = here.map(({ r }) => weatherOf(r)).filter(Boolean);
    const allHits = all.map(({ r }) => hitOf(r.results)).filter((x) => x != null);
    const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
    const dh = avg(hits) - avg(allHits);
    const kids = [tiles([
      ['Lopp', here.length, `${new Set(here.map(({ s }) => s.season)).size} säsonger`],
      ['Fältets träff', fmtPct(avg(hits)), `${dh >= 0 ? '+' : '−'}${fmtNum(Math.abs(dh))} %-enh. mot snittet`],
      ['Vindbyar', ws.length ? `${fmtNum(avg(ws.map((w) => w.gust)))} m/s` : '–', ws.length ? `blåsigast ${Math.round(Math.max(...ws.map((w) => w.gust)))} m/s` : ''],
      ['Temperatur', ws.length ? `${fmtNum(avg(ws.map((w) => w.t))).replace('-', '−')} °C` : '–', ws.length ? `från ${fmtNum(Math.min(...ws.map((w) => w.t))).replace('-', '−')} till ${fmtNum(Math.max(...ws.map((w) => w.t))).replace('-', '−')}` : ''],
    ])];
    // Bästa åkare på arenan: pallar, segrar och snittplacering (minst 3 starter).
    const per = new Map();
    for (const { r, s } of here) for (const x of r.results) {
      if (!per.has(x.a)) per.set(x.a, { a: x.a, s, g: r.gender, starts: 0, wins: 0, pod: 0, sum: 0, fin: 0, best: 99 });
      const p = per.get(x.a);
      p.starts++;
      if (x.rank) { p.fin++; p.sum += x.rank; p.best = Math.min(p.best, x.rank); if (x.rank === 1) p.wins++; if (x.rank <= 3) p.pod++; }
    }
    const best = [...per.values()].filter((p) => p.g === state.gender && p.fin >= 3).map((p) => ({ ...p, avg: p.sum / p.fin }));
    kids.push(card(`Bäst här · ${state.gender === 'M' ? 'herrar' : 'damer'}`, table({
      rows: best, sortKey: 'pod', limit: 10,
      cols: [
        { key: 'a', label: 'Åkare', html: (p) => (state.season.athletes[p.a] ? who(p.a) : `${esc(nm(p.s, p.a))} <span class="nat">${esc(p.s.athletes?.[p.a]?.nat ?? '')}</span>`), val: (p) => nm(p.s, p.a) },
        { key: 'wins', label: 'Segrar', r: true }, { key: 'pod', label: 'Pallar', r: true },
        { key: 'avg', label: 'Snitt', r: true, html: (p) => fmtNum(p.avg), asc: true }, { key: 'starts', label: 'Starter', r: true, cls: 'hide-sm' },
      ],
    }), 'Minst tre fullföljda lopp på arenan'));
    const swe = best.filter((p) => (p.s.athletes?.[p.a]?.nat ?? A(p.a).nat) === 'SWE').sort((a, b) => a.best - b.best || a.avg - b.avg).slice(0, 5);
    if (swe.length) kids.push(card('Svenskarna här', `<div class="race-list" style="display:grid;gap:8px">${swe.map((p) => `<div class="race-item"><span class="what">${state.season.athletes[p.a] ? who(p.a, false) : esc(nm(p.s, p.a))}</span><span class="win">bäst ${p.best}:a · snitt ${fmtNum(p.avg)}</span></div>`).join('')}</div>`));
    kids.push(card('Alla lopp', table({
      rows: here.map(({ r, s }) => ({ r, s, date: r.date, win: r.results.find((x) => x.rank === 1), hit: hitOf(r.results), w: weatherOf(r) })), sortKey: 'date', limit: 20,
      cols: [
        { key: 'date', label: 'Datum', html: (x) => fmtDate(x.date) },
        { key: 'race', label: 'Lopp', html: (x) => (x.s.seasonId === state.season.seasonId ? `<a href="${href('tavling', x.r.id)}">${esc(raceTitle(x.r))}</a>` : esc(raceTitle(x.r))) + ` <span class="muted">${x.r.gender === 'M' ? 'H' : 'D'}</span>`, val: (x) => DISC[x.r.discipline] },
        { key: 'win', label: 'Vinnare', html: (x) => (x.win ? esc(nm(x.s, x.win.a)) : '–'), val: (x) => (x.win ? nm(x.s, x.win.a) : '') },
        { key: 'hit', label: 'Träff', r: true, html: (x) => fmtPct(x.hit) },
        { key: 'wx', label: 'Väder', html: (x) => (x.w ? `${wxOf(x.w.code)[1]} ${fmtNum(x.w.t).replace('-', '−')}° · ${Math.round(x.w.gust)} m/s` : '–'), val: (x) => x.w?.gust, cls: 'hide-sm' },
      ],
    }), 'Väder vid start · m/s = vindbyar'));
    box.replaceChildren(...kids);
  });
}

// Åkarprofil: arenor där åkaren brukar lyckas bäst (alla säsonger).
function arenaCard(id) {
  const box = card('Bästa arenor', '<p class="muted" style="margin:0">Räknar över alla säsonger…</p>', 'Snittplacering, alla säsonger');
  arenaRaces().then((all) => {
    const per = new Map();
    for (const { r } of all) {
      const x = r.results.find((y) => y.a === id);
      if (!x?.rank) continue;
      const k = arenaOf(r.location);
      if (!per.has(k)) per.set(k, { name: k, n: 0, sum: 0, best: 99, pod: 0 });
      const p = per.get(k);
      p.n++; p.sum += x.rank; p.best = Math.min(p.best, x.rank); if (x.rank <= 3) p.pod++;
    }
    const rows = [...per.values()].filter((p) => p.n >= 2).map((p) => ({ ...p, avg: p.sum / p.n }));
    box.querySelector('p')?.remove();
    if (!rows.length) { box.append(el('<p class="muted" style="margin:0">För få lopp för att jämföra arenor.</p>')); return; }
    box.append(table({
      rows, sortKey: 'avg', asc: true, limit: 6,
      cols: [
        { key: 'name', label: 'Arena', html: (p) => `<a href="${href('arena', arenaSlug(p.name))}">${esc(p.name)}</a>` },
        { key: 'avg', label: 'Snitt', r: true, html: (p) => fmtNum(p.avg), asc: true },
        { key: 'best', label: 'Bäst', r: true, html: (p) => rankBadge(p.best), asc: true },
        { key: 'pod', label: 'Pallar', r: true }, { key: 'n', label: 'Lopp', r: true },
      ],
    }));
  });
  return box;
}

export { arenaCard, arenaLink, viewArena, viewArenas, weatherCard, weatherLine };
