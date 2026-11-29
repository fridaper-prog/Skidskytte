import { DISC, RELAY_GROUP, RELAY_NAME, aggregate, racesFor, relayAthletes, relayShooting, relayStandings, relaysFor, standings } from './stats.js';
import { el, esc, fmtBehind, fmtDate, fmtNum, fmtPct, fmtTime, lineChart, rankBadge, relayShotsHtml, table } from './ui.js';
import { forecast, raceEntries, toOdds } from './model.js';
import { CUP_DISCS, oddsHistory, simulateWorldCup } from './analysis.js';
import { A, G, app, card, done, fmtWhen, grid, header, href, later, nameOf, raceTitle, segmented, state, sw, tiles, time, who, whoPic } from './core.js';
import { render } from './app.js';
import { weatherCard } from './views3.js';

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
  const wx = weatherCard(race);
  if (wx) out.append(wx);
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

export { ago, alertInline, clock, fmtOdds, fmtPer, forecastCache, formOf, installPrompt, myRelays, natCell, newsList, pct0, raceForecast, relayItem, relayTitle, teamNames, viewApp, viewChamp, viewNews, viewOdds, viewPreview, viewRelay, viewRelays };
