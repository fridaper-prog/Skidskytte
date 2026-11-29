// Liveresultat från IBU:s liveserver (live.biathlonresults.com), samma källa som
// biathlonresults.com använder under loppen. Servern levererar loppet som ett
// objektträd ("change sets"): objekt skapas (O=1), egenskaper sätts (O=2),
// samlingar fylls på (O=4) och id:n kopplas till guid (O=7). Här byggs trädet
// upp och översätts till sajtens format: placering, tid, skytte och senaste
// passage (mellantid) för varje åkare, plus väder från stadion.
//
// Tider i källan anges i mikrosekunder.

const BASE = 'https://live.biathlonresults.com/liveworkera/api/SessionRest';
const UA = { 'User-Agent': 'SkidskytteStats/1.0 (biathlon statistics site)' };

export async function liveSessions() {
  const res = await fetch(`${BASE}/GetStatus`, { headers: UA });
  if (!res.ok) throw new Error(`liveservern svarade ${res.status}`);
  const d = await res.json();
  // MetaInfo "BTH:BT2627SWRLCP01SWSP" kopplar sessionen till IBU:s lopp-id.
  return new Map((d.Sessions ?? []).filter((s) => s.MetaInfo?.startsWith('BTH:')).map((s) => [s.MetaInfo.slice(4), s]));
}

function buildTree(d) {
  const alias = new Map(); // guid -> "$:id"
  const objs = new Map();
  const get = (id) => { let o = objs.get(id); if (!o) { o = { _items: [] }; objs.set(id, o); } return o; };
  for (const o of d.O) {
    if (o.O === 7) alias.set(o.V, o.X);
    else if (o.O === 1) get(o.I)._type = o.N;
    else if (o.O === 2) get(o.I)[o.X] = o.V;
    else if (o.O === 4) get(o.I)._items.push(o.V);
  }
  const names = new Map(d.O.filter((o) => o.O === 7).map((o) => [o.X, o.V]));
  for (const o of objs.values()) o._t = String(names.get(o._type) ?? '').split(',')[0].replace('Siwidata.Sessions.', '');
  const ref = (v) => (typeof v === 'string' ? objs.get(v) ?? objs.get(alias.get(v)) : undefined);
  // Ordbok (RaceData m.fl.): {"KV": nyckel, "VV": guid}
  const dict = (o) => new Map((o?._items ?? []).map((s) => { try { const x = JSON.parse(s); return [x.KV, x.VV]; } catch { return null; } }).filter(Boolean));
  return { objs, ref, dict };
}

const sec = (us) => (us == null ? null : Math.round(us / 1e5) / 10);
const behindSec = (s) => {
  if (!s || s === '0.0') return 0;
  const m = String(s).replace('+', '').split(':');
  return m.length === 2 ? Number(m[0]) * 60 + Number(m[1]) : Number(m[0]);
};

// Hämtar och översätter ett lopp. Returnerar null om loppet saknas på liveservern.
export async function liveRace(raceId, sessions) {
  const s = (sessions ?? await liveSessions()).get(raceId);
  if (!s) return null;
  const res = await fetch(`${BASE}/Connect/${encodeURIComponent(s.SessionId)}`, { headers: UA });
  if (!res.ok) throw new Error(`liveservern svarade ${res.status} för ${s.SessionId}`);
  const { objs, ref, dict } = buildTree(await res.json());

  // Passagepunkter: kod -> meter från start, varv, om den kommer efter en skjutning.
  const points = new Map();
  for (const p of objs.values()) if (p._t === 'UnitPassing') points.set(p.Code, { km: p.MetersFromStart != null ? p.MetersFromStart / 1000 : null, lap: p.LapNr ?? null, order: p.DisplayOrder ?? p.PassingNr ?? 0 });

  const results = [];
  for (const st of objs.values()) {
    if (st._t !== 'Starter' || !st.Bib || !st.RaceData) continue;
    const comp = ref(st.Competitor);
    const a = comp?.IFId;
    if (!a) continue;
    const bth = ref(st.BTH) ?? {};
    const rd = dict(ref(st.RaceData));
    // Skytte: S1, S2, … i ordning.
    const shootings = [...rd.entries()].filter(([k]) => /^S\d+$/.test(k)).sort((x, y) => Number(x[0].slice(1)) - Number(y[0].slice(1))).map(([, g]) => ref(g)).filter(Boolean);
    const misses = [];
    let shootingNow = null;
    for (const sh of shootings) {
      const shots = (ref(sh.Shots)?._items ?? []).map(ref).filter(Boolean);
      if (sh.IsShooting) shootingNow = { stage: misses.length + 1, hits: shots.filter((x) => x.Hit).length, misses: shots.filter((x) => x.Miss).length };
      else if (sh.MissedShots != null && (sh.State === 1 || shots.length >= (sh.ShotCount ?? 5))) misses.push(sh.MissedShots);
    }
    // Senaste passage (mellantid eller mål).
    const last = ref(bth.LastIntermediatePassing) ?? ref(bth.LastPassing);
    const lastRow = ref(last?.RankingRow);
    const fin = rd.get('FINN') ? ref(rd.get('FINN')) : null;
    const finRow = ref(st.RankingRow);
    const finished = !!(fin?.NetTime || (last?.Code === 'FINN' && last?.NetTime));
    const irm = st.IRM || finRow?.IRM || null;
    const f = finished ? (fin?.NetTime ? fin : last) : null;
    results.push({
      a, bib: Number(st.Bib) || null, startOrder: st.StartOrder ?? null,
      rank: finished && !irm ? Number(ref(f.RankingRow)?.Rank ?? finRow?.Rank) || null : null,
      irm: irm || null,
      total: finished ? sec(f.NetTime) : null,
      behind: finished ? behindSec(ref(f.RankingRow)?.Behind ?? finRow?.Behind) : null,
      misses,
      pts: null,
      live: last && !finished ? {
        at: last.Code, km: points.get(last.Code)?.km ?? null, time: sec(last.NetTime),
        rank: Number(lastRow?.Rank) || null, behind: lastRow?.Behind ?? null,
        shooting: shootingNow, penalties: bth.CurrentPenalties ?? null,
      } : shootingNow ? { shooting: shootingNow } : null,
    });
  }
  // Väder: senaste mätningen från stadion.
  const w = [...objs.values()].filter((o) => o._t === 'WeatherRecord' && o.RecordedAt).sort((x, y) => y.RecordedAt - x.RecordedAt)[0];
  const weather = w ? { t: w.AirTemperature, snow: w.SnowTemperature, wind: w.WindMPS, gust: w.WindMaxMPS, dir: w.WindDegrees, humidity: w.Humidity, at: new Date(w.RecordedAt / 1000).toISOString() } : null;
  return { sessionId: s.SessionId, results, weather };
}
