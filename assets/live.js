// Liveresultat: läser live.json (som live.yml uppdaterar varje minut under
// pågående lopp) från grenen "live" i repot.

const BEFORE = 15 * 60e3, AFTER = 3 * 3600e3;

// https://ägare.github.io/repo/ -> https://raw.githubusercontent.com/ägare/repo/live/live.json
export function liveUrl() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  if (!m) return null;
  const repo = location.pathname.split('/').filter(Boolean)[0];
  return repo ? `https://raw.githubusercontent.com/${m[1]}/${repo}/live/live.json` : null;
}

export const allRaces = (season) => [...season.races, ...(season.relays ?? []), ...(season.champ?.races ?? []), ...(season.champ?.relays ?? [])];

export function inLiveWindow(season, now = Date.now()) {
  return allRaces(season).some((r) => {
    const t = Date.parse(`${r.start}Z`);
    return t && now >= t - BEFORE && now <= t + AFTER && r.status !== 'done';
  });
}

// Lägger in liveresultaten i säsongsdatan. Returnerar true om något ändrades.
export function applyLive(season, live) {
  if (!live?.races?.length) return false;
  let changed = false;
  for (const [id, a] of Object.entries(live.athletes ?? {})) season.athletes[id] ??= a;
  const byId = new Map(allRaces(season).map((r) => [r.id, r]));
  for (const lr of live.races) {
    const r = byId.get(lr.id);
    if (!r || lr.status === 'scheduled' || (r.status === 'done' && r.official)) continue;
    if (r.liveUpdated === live.updated) continue;
    r.results = lr.results;
    r.status = lr.status;
    r.liveUpdated = live.updated;
    r.live = lr.status === 'live';
    if (lr.weather) r.liveWeather = lr.weather;
    changed = true;
  }
  return changed;
}

// Pollar varje minut under livefönster, annars kollar var 5:e minut om ett fönster börjat.
export function startLive(state, onChange) {
  const url = liveUrl();
  if (!url) return;
  let timer = null;
  const tick = async () => {
    clearTimeout(timer);
    const active = inLiveWindow(state.season);
    if (active) {
      try {
        const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok && applyLive(state.season, await res.json())) onChange();
      } catch { /* försök igen nästa minut */ }
    }
    timer = setTimeout(tick, active ? 60e3 : 5 * 60e3);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  tick();
}
