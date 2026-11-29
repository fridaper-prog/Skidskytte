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

const LIVE_MINUTES = Number(process.env.LIVE_MINUTES || 55);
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

const candidates = schedule.filter((r) => r.start && inWindow(r) && !(r.status === 'done' && r.official && !FORCE));
if (!candidates.length) {
  console.log('Inget lopp pågår.');
  process.exit(0);
}
console.log(`Livefönster: ${candidates.map((r) => r.id).join(', ')}`);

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

const started = Date.now();
const finishedIds = new Set();
let lastJson = '';
while (Date.now() - started < LIVE_MINUTES * 60e3) {
  const loopStart = Date.now();
  const active = schedule.filter((r) => r.start && inWindow(r) && !(r.status === 'done' && r.official && !FORCE));
  // Sluta när alla lopp i fönstret är klara (de ligger kvar i live.json tills sajten byggts om).
  if (!active.length || (finishedIds.size && active.every((r) => finishedIds.has(r.id)))) break;
  const out = { updated: new Date().toISOString(), races: [], athletes };
  const comps = {};
  for (const r of active) {
    try {
      const c = (comps[r.eventId] ??= await api('Competitions', { EventId: r.eventId })).find((x) => x.RaceId === r.id);
      if (!c) continue;
      const res = await api('Results', { RaceId: r.id });
      const relay = !!r.category;
      const done = isFinished(c) && res.IsResult !== false;
      const results = res.IsStartList ? [] : relay ? normalizeRelay(res, person, relayCategory(c)) : normalizeIndividual(res, person, r.gender);
      out.races.push({ id: r.id, relay, status: done ? 'done' : c.IsLive || results.length ? 'live' : 'scheduled', statusText: c.StatusText ?? null, results });
      if (done && !finishedIds.has(r.id)) {
        finishedIds.add(r.id);
        await dispatchFullUpdate();
      }
    } catch (e) {
      console.warn(`${r.id}: ${e.message}`);
    }
  }
  const json = JSON.stringify(out.races);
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
