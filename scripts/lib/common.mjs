// Gemensamma hjälpfunktioner för datahämtning och demodata.

// IBU:s världscuppoäng för individuella lopp (plats 1–40), från säsongen 2026/27.
export const WC_POINTS = [90, 75, 65, 55, 50, 45, 41, 37, 34, 31,
  30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11,
  10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

export const pointsFor = (rank) => (rank >= 1 && rank <= WC_POINTS.length ? WC_POINTS[rank - 1] : 0);

// Skjutställningar per disciplin: P = liggande, S = stående.
export const STAGES = {
  SP: ['P', 'S'],
  PU: ['P', 'P', 'S', 'S'],
  IN: ['P', 'S', 'P', 'S'],
  SI: ['P', 'S', 'P', 'S'], // kort distans
  MS: ['P', 'P', 'S', 'S'],
};

export const DISCIPLINE_NAMES = {
  SP: 'Sprint', PU: 'Jaktstart', IN: 'Distans', SI: 'Kort distans', MS: 'Masstart',
};

// "1:02:03.4" | "35:12.3" | "+12.3" | "12.3" -> sekunder (eller null)
export function parseTime(str) {
  if (str == null) return null;
  const s = String(str).trim().replace(/^\+/, '');
  if (!s || !/^[\d:.,]+$/.test(s)) return null;
  const parts = s.replace(',', '.').split(':').map(Number);
  if (parts.some(Number.isNaN)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

// "0+1+0+2" -> [0,1,0,2]
export function parseShootings(str) {
  if (!str) return [];
  return String(str).split('+').map((x) => Number.parseInt(x, 10)).filter((n) => !Number.isNaN(n));
}

export const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

// Skriver säsongsfilen bara om innehållet (utom tidsstämpeln) har ändrats,
// så att det schemalagda arbetsflödet inte committar i onödan.
export async function writeSeason(path, season) {
  const { readFileSync, writeFileSync, existsSync } = await import('node:fs');
  const strip = (s) => JSON.stringify(Array.isArray(s) ? s : { ...s, updated: null });
  if (existsSync(path)) {
    try {
      if (strip(JSON.parse(readFileSync(path, 'utf8'))) === strip(season)) {
        console.log('Ingen ändring i datan.');
        return false;
      }
    } catch { /* skriv över trasig fil */ }
  }
  // Tomma fält (null) sparas inte – det gör filerna mindre.
  writeFileSync(path, JSON.stringify(season, (k, v) => (v === null && k !== '' && Number.isNaN(Number(k)) ? undefined : v)));
  return true;
}
