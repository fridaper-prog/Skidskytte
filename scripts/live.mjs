// Livehämtning under pågående lopp.
//
// Körs av .github/workflows/live.yml var 5:e minut. Om inget lopp pågår
// avslutas skriptet direkt. Under ett lopp hämtas resultaten från IBU varje
// minut och läggs i live.json på grenen "live" (en enda commit som skrivs
// över), som sajten läser varje minut. När ett lopp är klart startas den
// vanliga uppdateringen så att all statistik räknas om.
//
//   LIVE_MINUTES  hur länge en körning högst loopar (standard 55)
//   LIVE_DRY=1    skriv bara live.json lokalt, pusha inget

import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { api, sleep, nameResolver, normalizeIndividual, normalizeRelay, relayCategory, isFinished } from './lib/ibu.mjs';
import { liveRace, liveSessions } from './lib/siwi.mjs';

const LIVE_MINUTES = Number(process.env.LIVE_MINUTES || 55);
// GitHubs schema startar ofta körningar långt efter utsatt tid (ibland en gång i timmen),
// så en körning väntar själv in lopp som startar inom körningens tidsram.
const BEFORE = 15 * 60e3; // börja 15 min före start
const AFTER = 3 * 3600e3; // längsta tänkbara loppfönster
const DRY = process.env.LIVE_DRY === '1';

const season = JSON.parse(readFileSync('data/season.json', 'utf8'));
const schedule = [...season.races, ...(season.relays ?? []), ...(season.champ?.races ?? []), ...(season.champ?.relays ?? [])];
// LIVE_NOW (ISO-tid) och LIVE_FORCE=1 används bara för test.
const clock = () => (process.env.LIVE_NOW ? Date.parse(process.env.LIVE_NOW) : Date.now());
const FORCE = process.env.LIVE_FORCE === '1';
const inWindow = (r, now = clock()) => {
  const t = Date.parse(`${r.start}Z`);
  return t && now >= t - BEFORE && now <= t + AFTER;
};

const pending = (r) => r.start && !(r.status === 'done' && r.official && !FORCE);
const windowOpen = (r) => Date.parse(`${r.start}Z`) - BEFORE;
const deadline = Date.now() + LIVE_MINUTES * 60e3;
// Nästa lopp vars fönster öppnar innan körningen måste sluta (minst 20 min kvar att följa).
const nextUp = (now = clock()) => schedule.filter((r) => pending(r) && !inWindow(r, now) && windowOpen(r) > now && windowOpen(r) < now + (deadline - Date.now()) - 20 * 60e3)
  .sort((a, b) => windowOpen(a) - windowOpen(b))[0];
const candidates = schedule.filter((r) => pending(r) && inWindow(r));
if (!candidates.length && !nextUp()) {
  console.log('Inget lopp pågår eller börjar snart.');
  process.exit(0);
}
console.log(candidates.length ? `Livefönster: ${candidates.map((r) => r.id).join(', ')}` : `Väntar på ${nextUp().id} (${nextUp().start} UTC)`);

const resolve = nameResolver();
const athletes = {};
const person = (r, gender) => {
  athletes[r.IBUId] = { name: resolve(r), nat: r.Nat, gender: gender ?? null };
  return r.IBUId;
};

// Pusha live.json till grenen "live" (skrivs över varje gång).
const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
const dir = mkdtempSync(join(tmpdir(), 'live-'));
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
if (!DRY) {
  git('init', '-q', '-b', 'live');
  git('config', 'user.name', 'github-actions[bot]');
  git('config', 'user.email', '41898299+github-actions[bot]@users.noreply.github.com');
}
async function publish(data) {
  writeFileSync(join(DRY ? '.' : dir, 'live.json'), JSON.stringify(data));
  if (DRY) return;
  git('add', 'live.json');
  git('commit', '-q', '--amend', '--allow-empty', '-m', `Live ${data.updated}`);
}
// Första commit (amend kräver en befintlig commit).
if (!DRY) { writeFileSync(join(dir, 'live.json'), '{}'); git('add', 'live.json'); git('commit', '-q', '-m', 'Live'); }
const push = () => { if (!DRY) git('push', '-q', '-f', `https://x-access-token:${token}@github.com/${repo}.git`, 'live'); };

async function dispatchFullUpdate() {
  if (DRY || !token) return;
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/site.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME || 'main' }),
  });
  console.log(`Startade full uppdatering: ${res.status}`);
}

// ---------- Notiser via ntfy ----------
const config = JSON.parse(readFileSync('config.json', 'utf8'));
const DISC_SV = { SP: 'Sprint', PU: 'Jaktstart', IN: 'Distans', SI: 'Kort distans', MS: 'Masstart' };
const RELAY_SV = { M: 'Stafett herrar', W: 'Stafett damer', MX: 'Mixedstafett', SMX: 'Singelmixed' };
const raceName = (r) => (r.category ? RELAY_SV[r.category] : `${DISC_SV[r.discipline] ?? r.discipline} ${r.gender === 'M' ? 'herrar' : 'damer'}`);
const clockSv = (iso) => new Date(`${iso}Z`).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' });
// Redan skickade notiser sparas i live.json så att ingen skickas två gånger.
let sent = [];
try {
  const prev = await fetch(`https://raw.githubusercontent.com/${repo}/live/live.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : {}));
  sent = prev.sent ?? [];
} catch { /* första gången */ }
async function notify(key, title, message, path) {
  if (sent.includes(key) || !config.ntfyTopic) return;
  sent.push(key);
  if (DRY) { console.log(`[notis] ${title}: ${message}`); return; }
  try {
    const res = await fetch('https://ntfy.sh/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: config.ntfyTopic, title, message, tags: ['dart'], click: `${config.site}#${path}` }),
    });
    console.log(`Notis "${title}": ${res.status}`);
  } catch (e) { console.warn(`Notis misslyckades: ${e.message}`); }
}
const nameOfId = (id) => athletes[id]?.name ?? season.athletes[id]?.name ?? id;
function resultMessage(r, results) {
  if (r.category) {
    const top = results.filter((x) => x.rank && x.rank <= 3).sort((a, b) => a.rank - b.rank).map((x) => `${x.rank}. ${x.nat}`).join('  ');
    const swe = results.find((x) => x.nat === 'SWE');
    return `${top}${swe?.rank && swe.rank > 3 ? ` · Sverige ${swe.rank}:a` : ''}`;
  }
  const top = results.filter((x) => x.rank && x.rank <= 3).sort((a, b) => a.rank - b.rank).map((x) => `${x.rank}. ${nameOfId(x.a)}`).join('  ');
  const swe = results.filter((x) => x.rank && (athletes[x.a]?.nat ?? season.athletes[x.a]?.nat) === 'SWE').sort((a, b) => a.rank - b.rank)[0];
  return `${top}${swe && swe.rank > 3 ? ` · Bästa svensk: ${nameOfId(swe.a)} ${swe.rank}:a` : ''}`;
}

const finishedIds = new Set();
let lastJson = '';
while (Date.now() < deadline) {
  const loopStart = Date.now();
  const active = schedule.filter((r) => pending(r) && inWindow(r) && !finishedIds.has(r.id));
  // Inga pågående lopp: vänta in nästa inom körningens tidsram, annars sluta.
  // (Avgjorda lopp ligger kvar i live.json tills sajten byggts om.)
  if (!active.length) {
    const next = nextUp();
    if (!next || DRY) break;
    console.log(`Väntar till ${new Date(windowOpen(next)).toISOString()} för ${next.id}`);
    await sleep(Math.max(1e3, windowOpen(next) - clock()));
    continue;
  }
  const out = { updated: new Date().toISOString(), races: [], athletes, sent };
  const comps = {};
  // IBU:s liveserver (mellantider och skytte under loppet). Fel där stoppar inte resten.
  let sessions = null;
  try { sessions = await liveSessions(); } catch (e) { console.warn(`liveservern: ${e.message}`); }
  for (const r of active) {
    try {
      const c = (comps[r.eventId] ??= await api('Competitions', { EventId: r.eventId })).find((x) => x.RaceId === r.id);
      if (!c) continue;
      const res = await api('Results', { RaceId: r.id });
      const relay = !!r.category;
      const done = isFinished(c) && res.IsResult !== false;
      let results = res.IsStartList ? [] : relay ? normalizeRelay(res, person, relayCategory(c)) : normalizeIndividual(res, person, r.gender);
      let weather = null;
      // Under loppet ger IBU:s resultat bara startlistan: ta tider och skytte från liveservern.
      if (!relay && !done && sessions?.has(r.id)) {
        try {
          const lv = await liveRace(r.id, sessions);
          if (lv?.results.length) {
            for (const x of res.Results ?? []) if (x.IBUId) person(x, r.gender);
            results = lv.results;
            weather = lv.weather;
          }
        } catch (e) { console.warn(`${r.id} liveservern: ${e.message}`); }
      }
      const running = results.some((x) => x.total || x.live);
      out.races.push({ id: r.id, relay, status: done ? 'done' : c.IsLive || running ? 'live' : 'scheduled', statusText: c.StatusText ?? null, results, weather });
      const path = `${relay ? 'stafett' : 'tavling'}-${r.id}`;
      const t = Date.parse(`${r.start}Z`);
      if (!done && clock() < t) await notify(`start:${r.id}`, `Snart start: ${raceName(r)}`, `${r.location} kl. ${clockSv(r.start)}. Följ loppet live.`, path);
      if (done) await notify(`done:${r.id}`, `${raceName(r)} i ${r.location} är avgjord`, resultMessage(r, results), path);
      if (done && !finishedIds.has(r.id)) {
        finishedIds.add(r.id);
        await dispatchFullUpdate();
      }
    } catch (e) {
      console.warn(`${r.id}: ${e.message}`);
    }
  }
  const json = JSON.stringify([out.races, sent]);
  if (json !== lastJson) {
    lastJson = json;
    await publish(out);
    try { push(); } catch (e) { console.warn(`push misslyckades: ${e.message}`); }
    console.log(`${out.updated}: ${out.races.map((x) => `${x.id} ${x.status} (${x.results.length})`).join(', ')}`);
  }
  if (DRY) break;
  await sleep(Math.max(5e3, 60e3 - (Date.now() - loopStart)));
}
console.log('Livehämtningen avslutad.');
