// Samlar nyhetsrubriker om skidskytte från RSS-flöden och skriver data/news.json.
// Bara rubrik, källa, tid och länk sparas – artiklarna läses hos källan.
// Varje nyhet kopplas till åkare vars namn nämns i rubriken.
//
//   node scripts/fetch-news.mjs

import { readFileSync, existsSync } from 'node:fs';
import { writeSeason } from './lib/common.mjs';

const UA = 'SkidskytteStats/1.0 (biathlon statistics site)';
const FEEDS = [
  { url: 'https://www.svt.se/sport/skidskytte/rss.xml', lang: 'sv', source: 'SVT Sport' },
  { url: 'https://news.google.com/rss/search?q=skidskytte&hl=sv&gl=SE&ceid=SE:sv', lang: 'sv', google: true },
  { url: 'https://news.google.com/rss/search?q=biathlon+world+cup&hl=en-US&gl=US&ceid=US:en', lang: 'en', google: true },
];
const MAX_AGE = 30 * 864e5;
// Tv-tablåer är inte nyheter.
const SKIP = /SVT Play|TV\.nu|TVmatchen|tvtid|tv-tid/i;

const decode = (s) => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n))).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const tag = (xml, name) => decode(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1]);

async function readFeed(feed) {
  const res = await fetch(feed.url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status}`);
  const xml = await res.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    let title = tag(it, 'title');
    let source = feed.source ?? tag(it, 'source');
    // Google Nyheter lägger källan sist i rubriken: "Rubrik - Källa".
    if (feed.google && source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return { title, url: tag(it, 'link'), source, date: new Date(tag(it, 'pubDate')).toISOString(), lang: feed.lang };
  }).filter((n) => n.title && n.url && Date.now() - Date.parse(n.date) < MAX_AGE && !SKIP.test(n.source ?? ''));
}

// Åkare: hela namnet, eller efternamnet om det är unikt och minst fem bokstäver.
const season = existsSync('data/season.json') ? JSON.parse(readFileSync('data/season.json', 'utf8')) : { athletes: {} };
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae');
const famCount = new Map();
for (const a of Object.values(season.athletes)) { const f = fold(a.name.split(' ').at(-1)); famCount.set(f, (famCount.get(f) ?? 0) + 1); }
const matchers = Object.entries(season.athletes).map(([id, a]) => {
  const fam = fold(a.name.split(' ').at(-1));
  const pats = [fold(a.name)];
  if (fam.length >= 5 && famCount.get(fam) === 1) pats.push(fam);
  return { id, re: new RegExp(`(^|[^a-z])(${pats.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})($|[^a-z])`) };
});
const tagAthletes = (title) => { const t = fold(title); return matchers.filter((m) => m.re.test(t)).map((m) => m.id).slice(0, 6); };

const all = [];
for (const f of FEEDS) {
  try {
    const items = await readFeed(f);
    console.log(`${f.source ?? 'Google Nyheter'} (${f.lang}): ${items.length}`);
    all.push(...items);
  } catch (e) {
    console.warn(`${f.url}: ${e.message}`);
  }
}
// Samma rubrik från flera flöden räknas en gång.
const seen = new Set();
const news = all.sort((a, b) => b.date.localeCompare(a.date)).filter((n) => {
  const k = fold(n.title).replace(/[^a-z0-9]/g, '').slice(0, 60);
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
}).slice(0, 150).map((n) => ({ ...n, athletes: tagAthletes(n.title) }));

if (!news.length) { console.log('Inga nyheter hämtades – behåller befintlig fil.'); process.exit(0); }
await writeSeason('data/news.json', { updated: new Date().toISOString(), items: news });
console.log(`Sparade ${news.length} nyheter, ${news.filter((n) => n.athletes.length).length} kopplade till åkare.`);
