// Tipsspel: tippa pallen (1:a, 2:a, 3:a) i kommande lopp och tävla mot
// kompisar och mot sajtens modell. Inget konto: tipsen sparas i webbläsaren och
// delas med en länk som innehåller namn och tips. Den som öppnar länken får in
// tipparen i sin liga. Länken kan delas på nytt när man tippat fler lopp.
import { el, esc, fmtDate } from './ui.js';
import { forecastTrack } from './analysis.js';
import { app, card, header, href, later, nameOf, raceTitle, state, store } from './core.js';
import { raceForecast } from './views2.js';
import { render } from './app.js';

const TIP_POINTS = { exact: [5, 3, 3], podium: 1 };
const readJson = (k, d) => { try { return JSON.parse(store.get(k, '')) ?? d; } catch { return d; } };
const myTips = () => readJson('tips', {});
const league = () => readJson('league', {});
const allTipRaces = () => [...state.season.races, ...(state.season.champ?.races ?? [])];
const started = (r) => r.done || (r.start && Date.parse(`${r.start}Z`) <= Date.now());

// Poäng för ett tips: 5 för rätt vinnare, 3 för rätt 2:a/3:a, 1 för rätt åkare på pallen men fel plats.
function tipScore(race, pick) {
  if (!race?.done || !pick?.length) return null;
  const pod = [1, 2, 3].map((k) => race.results.find((x) => x.rank === k)?.a);
  return pick.reduce((s, a, i) => s + (a && pod[i] === a ? TIP_POINTS.exact[i] : a && pod.includes(a) ? TIP_POINTS.podium : 0), 0);
}
function tally(tips) {
  let pts = 0, n = 0, wins = 0;
  for (const r of allTipRaces()) {
    const s = tipScore(r, tips[r.id]);
    if (s == null) continue;
    pts += s; n++; if (r.results.find((x) => x.rank === 1)?.a === tips[r.id][0]) wins++;
  }
  return { pts, n, wins };
}

// Delningslänk: namn + tips i kompakt form (base64url av JSON).
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
function shareLink(name, tips) {
  // Bara lopp som redan startat delas, så att kompisarna inte kan kopiera kommande tips.
  const shown = Object.fromEntries(Object.entries(tips).filter(([id]) => { const r = allTipRaces().find((x) => x.id === id); return r && started(r); }));
  return `${location.origin}${location.pathname}#tips-${b64(JSON.stringify({ n: name, t: shown }))}`;
}
function importShared(payload) {
  try {
    const d = JSON.parse(unb64(decodeURIComponent(payload)));
    if (!d?.n || typeof d.t !== 'object') return null;
    const name = String(d.n).slice(0, 30);
    if (name === store.get('tipsName', '')) return name; // egen länk
    const l = league();
    l[name] = { t: { ...(l[name]?.t ?? {}), ...d.t }, at: new Date().toISOString() };
    store.set('league', JSON.stringify(l));
    return name;
  } catch { return null; }
}

function viewTips(arg) {
  if (arg) {
    const who = importShared(arg);
    history.replaceState(null, '', '#tips');
    if (who) app.append(el(`<div class="banner"><b>${esc(who)}</b> är nu med i din liga.</div>`));
  }
  app.append(header('Tipsspel', 'Tippa pallen i kommande lopp. Rätt vinnare 5 p, rätt 2:a eller 3:a 3 p, rätt åkare på pallen men fel plats 1 p.'));
  const out = el('<div class="stack"></div>');
  app.append(out);
  let name = store.get('tipsName', '');

  // Namn
  const nameBox = el(`<form class="tips-name"><label>Ditt namn i ligan <input name="n" maxlength="30" value="${esc(name)}" placeholder="t.ex. Frida" autocomplete="nickname"></label><button type="submit" class="fav-btn">Spara</button></form>`);
  nameBox.onsubmit = (e) => { e.preventDefault(); name = nameBox.n.value.trim(); store.set('tipsName', name); render(false); };
  out.append(nameBox);

  // Kommande lopp att tippa
  const tips = myTips();
  const upcoming = allTipRaces().filter((r) => !started(r)).sort((a, b) => (a.start || a.date).localeCompare(b.start || b.date)).slice(0, 8);
  const list = el('<div class="tips-list"></div>');
  for (const race of upcoming) {
    const fc = raceForecast(race).slice(0, 60);
    const pick = tips[race.id] ?? [];
    const opts = (sel) => `<option value="">–</option>${fc.map((f) => `<option value="${esc(f.a)}"${f.a === sel ? ' selected' : ''}>${esc(nameOf(f.a))}</option>`).join('')}`;
    const row = el(`<div class="tip-race"><div class="tip-head"><a href="${href('tavling', race.id)}">${esc(race.location)} · ${esc(raceTitle(race))}</a> <span class="muted">${race.gender === 'M' ? 'herrar' : 'damer'} · ${fmtDate(race.date, true)}${race.start ? ` ${new Date(`${race.start}Z`).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })}` : ''}</span></div>
      <div class="tip-picks">${[0, 1, 2].map((i) => `<label><span>${i + 1}:a</span><select data-i="${i}">${opts(pick[i])}</select></label>`).join('')}</div></div>`);
    row.addEventListener('change', () => {
      const t = myTips();
      t[race.id] = [...row.querySelectorAll('select')].map((s) => s.value || null);
      store.set('tips', JSON.stringify(t));
      row.classList.add('saved');
      setTimeout(() => row.classList.remove('saved'), 800);
    });
    list.append(row);
  }
  out.append(card('Tippa', upcoming.length ? list : '<p class="muted" style="margin:0">Inga kommande lopp att tippa just nu.</p>', 'Låses när loppet startar · sparas i den här telefonen/datorn'));

  // Ligan: du, kompisarna och modellen
  const rowsHtml = (rows) => rows.sort((a, b) => b.pts - a.pts || b.wins - a.wins).map((r, i) => `<tr${r.me ? ' class="me"' : ''}><td>${i + 1}</td><td>${esc(r.name)}${r.bot ? ' <span class="muted">(sajtens modell)</span>' : ''}</td><td class="r">${r.pts}</td><td class="r">${r.wins}</td><td class="r hide-sm">${r.n}</td></tr>`).join('');
  const lg = card('Ligan', '', 'Poäng i avgjorda lopp');
  const people = [{ name: name || 'Du', me: true, ...tally(tips) }, ...Object.entries(league()).map(([n, v]) => ({ name: n, ...tally(v.t) }))];
  const tableEl = el(`<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Namn</th><th class="r">Poäng</th><th class="r">Rätt etta</th><th class="r hide-sm">Lopp</th></tr></thead><tbody>${rowsHtml([...people])}</tbody></table></div>`);
  lg.append(tableEl);
  later('tipsbot', () => {
    const t = {};
    for (const g of ['M', 'W']) for (const x of forecastTrack(state.season, g, state.prior)) t[x.race.id] = x.top3;
    return t;
  }, (botTips) => { tableEl.querySelector('tbody').innerHTML = rowsHtml([...people, { name: 'Modellen', bot: true, ...tally(botTips) }]); });

  // Dela och hantera ligan
  const share = el('<div class="tips-share"><button type="button" class="fav-btn">Dela mina tips med ligan</button><span class="muted"></span></div>');
  share.querySelector('button').onclick = async () => {
    if (!name) { share.querySelector('span').textContent = 'Skriv ditt namn först.'; nameBox.n.focus(); return; }
    const url = shareLink(name, myTips());
    try {
      if (navigator.share) await navigator.share({ title: 'Mina skidskyttetips', text: `${name}s tips – öppna länken så kommer jag med i din liga`, url });
      else { await navigator.clipboard.writeText(url); share.querySelector('span').textContent = 'Länken kopierad – skicka den i gruppchatten.'; }
    } catch { /* avbrutet */ }
  };
  lg.append(share);
  const names = Object.keys(league());
  if (names.length) {
    const rm = el(`<p class="muted" style="margin:8px 0 0;font-size:13px">Ta bort ur ligan: ${names.map((n) => `<button type="button" class="link-btn" data-n="${esc(n)}">${esc(n)} ✕</button>`).join(' ')}</p>`);
    rm.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const l = league(); delete l[b.dataset.n]; store.set('league', JSON.stringify(l)); render(false); };
    lg.append(rm);
  }
  nameBox.after(lg); // ligan överst, tippningen under
  out.append(card('Så funkar ligan', `<ol class="muted" style="margin:0;padding-left:20px;line-height:1.6">
    <li>Skriv ditt namn och tippa pallen i loppen ovan.</li>
    <li>Efter att loppen startat: tryck <b>Dela mina tips med ligan</b> och skicka länken i gruppchatten.</li>
    <li>Den som öppnar länken får in dig i sin liga, och poängen räknas automatiskt när resultaten kommer.</li>
    <li>Dela länken igen efter nästa tävlingshelg så uppdateras dina tips hos de andra.</li></ol>
    <p class="muted" style="margin:8px 0 0;font-size:13px">Länken innehåller bara lopp som redan startat, så ingen kan kopiera dina kommande tips.</p>`));

  // Mina avgjorda tips
  const doneRaces = allTipRaces().filter((r) => r.done && tips[r.id]?.some(Boolean)).sort((a, b) => b.date.localeCompare(a.date));
  if (doneRaces.length) out.append(card('Mina tips', `<div class="race-list" style="display:grid;gap:8px">${doneRaces.map((r) => `<a class="race-item" href="${href('tavling', r.id)}"><span class="when">${fmtDate(r.date)}</span><span class="what">${esc(r.location)} · ${esc(raceTitle(r))} <span class="muted">${tips[r.id].map((a) => (a ? esc(nameOf(a).split(' ').at(-1)) : '–')).join(' · ')}</span></span><span class="win">${tipScore(r, tips[r.id])} p</span></a>`).join('')}</div>`));
}

export { viewTips };
