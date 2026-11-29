// Tipsspel med gemensam liga: alla med ligans länk tippar pallen inför nästa
// tävling, ser varandras tips och en gemensam poängtabell. Tipsen sparas i en
// Supabase-databas (adress och publik nyckel i config.json). Tips som sparats
// efter loppets start räknas inte (databasen sätter tiden, inte telefonen).
import { el, esc, fmtDate } from './ui.js';
import { forecastTrack } from './analysis.js';
import { app, card, header, href, later, nameOf, raceTitle, state, store } from './core.js';
import { raceForecast } from './views2.js';
import { render } from './app.js';

const TIP_POINTS = { exact: [5, 3, 3], podium: 1 };
const allTipRaces = () => [...state.season.races, ...(state.season.champ?.races ?? [])];
const startOf = (r) => (r.start ? Date.parse(`${r.start}Z`) : Date.parse(`${r.date}T23:59:00Z`));
const started = (r) => r.done || startOf(r) <= Date.now();
const clockOf = (r) => (r.start ? new Date(`${r.start}Z`).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' }) : '');
const dayOf = (r) => new Date(startOf(r)).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });

// Lopp att tippa: nästa tävlingsdag (alla lopp den dagen), inte längre fram.
function tipRaces() {
  const up = allTipRaces().filter((r) => !started(r)).sort((a, b) => startOf(a) - startOf(b));
  return up.length ? up.filter((r) => dayOf(r) === dayOf(up[0])) : [];
}

// 5 p rätt vinnare, 3 p rätt 2:a/3:a, 1 p rätt åkare på pallen men fel plats.
function tipScore(race, pick) {
  if (!race?.done || !pick?.some(Boolean)) return null;
  const pod = [1, 2, 3].map((k) => race.results.find((x) => x.rank === k)?.a);
  return pick.reduce((s, a, i) => s + (a && pod[i] === a ? TIP_POINTS.exact[i] : a && pod.includes(a) ? TIP_POINTS.podium : 0), 0);
}

// ---------- Databasen (Supabase REST) ----------
const db = () => (state.config?.supabaseUrl && state.config?.supabaseKey ? state.config : null);
function dbHeaders(extra = {}) {
  const k = db().supabaseKey;
  return { apikey: k, ...(k.startsWith('eyJ') ? { Authorization: `Bearer ${k}` } : {}), ...extra };
}
async function loadLeague(league) {
  const url = `${db().supabaseUrl}/rest/v1/tips?league=eq.${encodeURIComponent(league)}&select=name,race_id,picks,updated_at`;
  const res = await fetch(url, { headers: dbHeaders(), cache: 'no-store' });
  if (!res.ok) throw new Error(`databasen svarade ${res.status}`);
  return res.json();
}
async function saveTip(league, name, raceId, picks) {
  const res = await fetch(`${db().supabaseUrl}/rest/v1/tips?on_conflict=league,name,race_id`, {
    method: 'POST',
    headers: dbHeaders({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ league, name, race_id: raceId, picks }),
  });
  if (!res.ok) throw new Error(`databasen svarade ${res.status}`);
}

const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const leagueLink = (code) => `${state.config?.site ?? `${location.origin}${location.pathname}`}#tips-${code}`;
const lastName = (a) => (a ? esc(nameOf(a).split(' ').slice(-1)[0]) : '–');

function viewTips(arg) {
  if (arg && /^[a-z0-9]{4,40}$/.test(arg)) store.set('tipsLeague', arg);
  const league = store.get('tipsLeague', '');
  app.append(header('Tipsspel', 'Tippa pallen inför varje tävling. Rätt vinnare 5 p, rätt 2:a eller 3:a 3 p, rätt åkare på pallen men fel plats 1 p.'));
  const out = el('<div class="stack"></div>');
  app.append(out);

  if (!state.config) { out.append(el('<p class="muted">Laddar…</p>')); return; }
  if (!db()) {
    out.append(card('Snart igång', '<p style="margin:0">Den gemensamma ligan kopplas till en databas. När det är gjort fungerar tipsspelet här.</p>'));
    return;
  }
  if (!league) {
    const start = el(`<div><p style="margin:0 0 12px">Skapa en liga och skicka länken till kompisarna. Alla med länken kan tippa, se varandras tips och poängtabellen.</p>
      <button type="button" class="fav-btn">Skapa ny liga</button></div>`);
    start.querySelector('button').onclick = () => { const c = newCode(); store.set('tipsLeague', c); location.hash = `#tips-${c}`; };
    out.append(card('Kom igång', start, 'Fått en länk? Öppna den så hamnar du i ligan.'));
    return;
  }
  if (arg !== league) history.replaceState(null, '', `#tips-${league}`);

  const nameKey = `tipsName:${league}`;
  let name = store.get(nameKey, '') || store.get('tipsName', '');
  const status = el('<p class="muted" style="margin:0">Hämtar ligan…</p>');
  out.append(status);

  loadLeague(league).then((rows) => {
    status.remove();
    const byRace = new Map();
    for (const t of rows) {
      if (!byRace.has(t.race_id)) byRace.set(t.race_id, new Map());
      byRace.get(t.race_id).set(t.name, t);
    }
    const names = [...new Set(rows.map((t) => t.name))].sort((a, b) => a.localeCompare(b, 'sv'));
    // Giltigt tips = sparat före start (tiden sätts av databasen).
    const validPick = (race, t) => (t && Date.parse(t.updated_at) <= startOf(race) ? t.picks : null);

    // --- Ditt namn ---
    const nameBox = el(`<form class="tips-name"><label>Ditt namn i ligan <input name="n" maxlength="30" value="${esc(name)}" placeholder="t.ex. Frida" autocomplete="nickname" list="tips-names"></label><datalist id="tips-names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist><button type="submit" class="fav-btn">Spara</button></form>`);
    nameBox.onsubmit = (e) => { e.preventDefault(); name = nameBox.n.value.trim().slice(0, 30); store.set(nameKey, name); store.set('tipsName', name); render(false); };
    out.append(nameBox);

    // --- Tippa nästa tävling ---
    const races = tipRaces();
    const tipBox = el('<div class="tips-list"></div>');
    for (const race of races) {
      const fc = raceForecast(race).slice(0, 60);
      const mine = byRace.get(race.id)?.get(name)?.picks ?? [];
      const opts = (sel) => `<option value="">–</option>${fc.map((f) => `<option value="${esc(f.a)}"${f.a === sel ? ' selected' : ''}>${esc(nameOf(f.a))}</option>`).join('')}`;
      const others = names.filter((n) => byRace.get(race.id)?.has(n));
      const row = el(`<div class="tip-race"><div class="tip-head"><a href="${href('tavling', race.id)}">${esc(race.location)} · ${esc(raceTitle(race))}</a> <span class="muted">${race.gender === 'M' ? 'herrar' : 'damer'} · ${fmtDate(race.date, true)} ${clockOf(race)}</span></div>
        <div class="tip-picks">${[0, 1, 2].map((i) => `<label><span>${i + 1}:a</span><select data-i="${i}"${name ? '' : ' disabled'}>${opts(mine[i])}</select></label>`).join('')}</div>
        <p class="tip-note muted">${name ? '' : 'Skriv ditt namn ovan för att tippa. '}${others.length ? `Har tippat: ${others.map(esc).join(', ')}` : 'Ingen har tippat än.'}</p></div>`);
      const note = row.querySelector('.tip-note');
      row.addEventListener('change', async () => {
        if (started(race)) { note.textContent = 'Loppet har startat – tipset är låst.'; return; }
        const picks = [...row.querySelectorAll('select')].map((s) => s.value || null);
        note.textContent = 'Sparar…';
        try { await saveTip(league, name, race.id, picks); note.textContent = 'Sparat ✓ Tipsen visas för de andra när loppet startar.'; row.classList.add('saved'); } catch (e) { note.textContent = `Kunde inte spara (${e.message}). Försök igen.`; }
      });
      tipBox.append(row);
    }
    out.append(card(races.length ? 'Tippa nästa tävling' : 'Inget att tippa just nu', races.length ? tipBox : '<p class="muted" style="margin:0">Nästa tävling går att tippa när den förra är avgjord.</p>', 'Låses vid start'));

    // --- Poängtabell ---
    const doneRaces = allTipRaces().filter((r) => r.done && byRace.has(r.id)).sort((a, b) => startOf(b) - startOf(a));
    const table = (bot) => {
      const people = names.map((n) => {
        let pts = 0, wins = 0, n2 = 0;
        for (const r of doneRaces) {
          const p = validPick(r, byRace.get(r.id).get(n));
          const s = tipScore(r, p);
          if (s == null) continue;
          pts += s; n2++; if (p[0] === r.results.find((x) => x.rank === 1)?.a) wins++;
        }
        return { name: n, pts, wins, n: n2 };
      });
      if (bot) {
        let pts = 0, wins = 0, n2 = 0;
        for (const r of doneRaces) { const s = tipScore(r, bot[r.id]); if (s == null) continue; pts += s; n2++; if (bot[r.id][0] === r.results.find((x) => x.rank === 1)?.a) wins++; }
        people.push({ name: 'Modellen', bot: true, pts, wins, n: n2 });
      }
      people.sort((a, b) => b.pts - a.pts || b.wins - a.wins);
      let rank = 0;
      return `<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Namn</th><th class="r">Poäng</th><th class="r">Rätt etta</th><th class="r hide-sm">Lopp</th></tr></thead><tbody>${people.map((r, i) => {
        if (i === 0 || r.pts !== people[i - 1].pts) rank = i + 1;
        return `<tr${r.name === name ? ' class="me"' : ''}><td>${rank}</td><td>${esc(r.name)}${r.bot ? ' <span class="muted">(sajtens modell)</span>' : ''}</td><td class="r"><b>${r.pts}</b></td><td class="r">${r.wins}</td><td class="r hide-sm">${r.n}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    };
    const board = card('Poängtabell', names.length ? table() : '<p class="muted" style="margin:0">Ingen har tippat än. Bli först!</p>', `${names.length} ${names.length === 1 ? 'deltagare' : 'deltagare'}`);
    if (names.length) {
      later('tipsbot', () => {
        const t = {};
        for (const g of ['M', 'W']) for (const x of forecastTrack(state.season, g, state.prior)) t[x.race.id] = x.top3;
        return t;
      }, (bot) => { board.querySelector('.tbl-wrap').outerHTML = table(bot); });
    }
    nameBox.after(board);

    // --- Allas tips, lopp för lopp ---
    const shown = [...allTipRaces().filter((r) => started(r) && !r.done && byRace.has(r.id)), ...doneRaces].slice(0, 8);
    if (shown.length) {
      const html = shown.map((r) => {
        const pod = [1, 2, 3].map((k) => r.results?.find((x) => x.rank === k)?.a);
        const list = names.filter((n) => byRace.get(r.id).has(n)).map((n) => {
          const p = validPick(r, byRace.get(r.id).get(n));
          const s = tipScore(r, p);
          return `<tr${n === name ? ' class="me"' : ''}><td>${esc(n)}</td><td>${p ? p.map((a, i) => `<span class="${a && pod[i] === a ? 'tip-hit' : a && pod.includes(a) ? 'tip-near' : ''}">${lastName(a)}</span>`).join(' · ') : '<span class="muted">för sent</span>'}</td><td class="r">${s ?? '–'}</td></tr>`;
        }).join('');
        return `<div class="tip-done"><div class="tip-head"><a href="${href('tavling', r.id)}">${esc(r.location)} · ${esc(raceTitle(r))}</a> <span class="muted">${r.gender === 'M' ? 'herrar' : 'damer'} · ${fmtDate(r.date)}${r.done ? ` · pallen: ${pod.map(lastName).join(' · ')}` : ' · pågår'}</span></div>
          <div class="tbl-wrap"><table><tbody>${list}</tbody></table></div></div>`;
      }).join('');
      out.append(card('Allas tips', `<div class="tips-list">${html}</div>`, 'Grönt = rätt plats · gult = på pallen'));
    }

    // --- Bjud in ---
    const share = el(`<div class="tips-share"><button type="button" class="fav-btn">Bjud in till ligan</button><span class="muted"></span></div>`);
    share.querySelector('button').onclick = async () => {
      const url = leagueLink(league);
      try {
        if (navigator.share) await navigator.share({ title: 'Tipsliga skidskytte', text: 'Häng med i vår tipsliga i skidskytte-VC!', url });
        else { await navigator.clipboard.writeText(url); share.querySelector('span').textContent = 'Länken kopierad – skicka den i gruppchatten.'; }
      } catch { /* avbrutet */ }
    };
    const leave = el('<p class="muted" style="margin:10px 0 0;font-size:13px"><button type="button" class="link-btn">Byt till en annan liga</button></p>');
    leave.querySelector('button').onclick = () => { store.set('tipsLeague', ''); location.hash = '#tips'; };
    out.append(card('Ligan', [share, leave].reduce((f, n) => (f.append(n), f), document.createDocumentFragment()), `Ligakod ${esc(league)}`));
  }).catch((e) => {
    status.textContent = `Kunde inte hämta ligan (${e.message}). Ladda om sidan för att försöka igen.`;
  });
}

export { viewTips };
