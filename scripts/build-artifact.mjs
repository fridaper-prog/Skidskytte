// Packar sajten till en fristående sida (CSS och JS inlinade) för publicering
// som claude.ai-artifact. Datafilen läggs bredvid som data/season.json.
//
//   node scripts/build-artifact.mjs <utkatalog>

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('Ange utkatalog');
mkdirSync(join(out, 'data'), { recursive: true });

const html = readFileSync('index.html', 'utf8');
const shell = html.match(/<!--SHELL-->([\s\S]*?)<!--\/SHELL-->/)[1];
const css = readFileSync('assets/style.css', 'utf8');
// Slå ihop modulerna: ta bort import-rader och export-nyckelord.
const js = ['assets/ui.js', 'assets/stats.js', 'assets/live.js', 'assets/model.js', 'assets/analysis.js', 'assets/core.js', 'assets/views3.js', 'assets/views.js', 'assets/views2.js', 'assets/views4.js', 'assets/app.js']
  .map((f) => readFileSync(f, 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export \{[^}]*\};?$/gm, '')
    .replace(/^export /gm, ''))
  .join('\n');

const page = `<title>Skidskyttestatistik</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap">
<style>
${css}
</style>
${shell}
<script type="module">
${js}
</script>
`;
writeFileSync(join(out, 'index.html'), page);
copyFileSync('data/season.json', join(out, 'data', 'season.json'));
// Säsongslistan och tidigare säsonger (om de finns).
for (const f of ['news.json', 'weather.json']) if (existsSync(`data/${f}`)) copyFileSync(`data/${f}`, join(out, 'data', f));
if (existsSync('data/seasons.json')) copyFileSync('data/seasons.json', join(out, 'data', 'seasons.json'));
if (existsSync('data/races')) {
  mkdirSync(join(out, 'data', 'races'), { recursive: true });
  for (const f of readdirSync('data/races')) copyFileSync(join('data/races', f), join(out, 'data', 'races', f));
}
if (existsSync('data/seasons')) {
  mkdirSync(join(out, 'data', 'seasons'), { recursive: true });
  for (const f of readdirSync('data/seasons')) copyFileSync(join('data/seasons', f), join(out, 'data', 'seasons', f));
}
console.log(`Skrev ${join(out, 'index.html')} (${(page.length / 1024).toFixed(0)} kB)`);
