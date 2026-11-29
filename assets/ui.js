// Små UI-byggstenar: formatering, sorterbara tabeller och SVG-linjediagram.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmtTime(sec, digits = 1) {
  if (sec == null || Number.isNaN(sec)) return '–';
  const neg = sec < 0; sec = Math.abs(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const ss = s.toFixed(digits).padStart(digits ? digits + 3 : 2, '0');
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : m ? `${m}:${ss}` : s.toFixed(digits);
  return (neg ? '−' : '') + body;
}
export const fmtBehind = (sec) => (sec == null ? '' : sec === 0 ? '' : `+${fmtTime(sec)}`);
export const fmtPct = (x, d = 1) => (x == null ? '–' : `${x.toFixed(d).replace('.', ',')} %`);
export const fmtNum = (x, d = 1) => (x == null ? '–' : x.toFixed(d).replace('.', ','));
export const fmtSec = (x, d = 1) => (x == null ? '–' : `${x.toFixed(d).replace('.', ',')} s`);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
export function fmtDate(iso, withDay = false) {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  const day = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'][d.getUTCDay()];
  return `${withDay ? `${day} ` : ''}${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function rankBadge(rank) {
  if (rank == null) return '';
  return `<span class="rk${rank <= 3 ? ` p${rank}` : ''}">${rank}</span>`;
}

// Skytte som måltavlor: svart prick = bom, vit klaff = träff.
export function shotsHtml(misses, stages) {
  if (!misses?.length) return '<span class="muted">–</span>';
  return `<span class="shots" role="img" aria-label="Skytte ${misses.join('+')}" title="${misses.join('+')}">${misses.map((m, i) =>
    `<span class="plate"><b>${stages?.[i] === 'S' ? 'S' : 'L'}</b>${
      Array.from({ length: 5 }, (_, k) => `<i${k >= 5 - m ? ' class="m"' : ''}></i>`).join('')}</span>`).join('')}</span>`;
}

// Stafettskytte: 5 tavlor (svart = straffrunda) + streck för varje extraskott.
export function relayShotsHtml(stages) {
  if (!stages?.length) return '<span class="muted">–</span>';
  return `<span class="shots" title="${stages.map((x) => `${x.pen}+${x.spare}`).join(' ')}">${stages.map((x) =>
    `<span class="plate">${Array.from({ length: 5 }, (_, k) => `<i${k >= 5 - x.pen ? ' class="m"' : ''}></i>`).join('')}${
      Array.from({ length: x.spare }, () => '<u></u>').join('')}</span>`).join('')}</span>`;
}

export function barCell(value, max, label) {
  const w = max ? Math.max(2, Math.min(100, (value / max) * 100)) : 0;
  return `<span class="barcell"><span class="n">${label}</span><span class="track"><span class="b" style="display:block;width:${w.toFixed(1)}%"></span></span></span>`;
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

// --- Tooltip ---
const tip = () => document.getElementById('tip');
export function showTip(html, x, y) {
  const t = tip();
  t.innerHTML = html; t.hidden = false;
  const r = t.getBoundingClientRect();
  let left = x + 14, top = y + 14;
  if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
  if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
  t.style.left = `${Math.max(8, left)}px`; t.style.top = `${Math.max(8, top)}px`;
}
export const hideTip = () => { tip().hidden = true; };

// --- Sorterbar tabell ---
// cols: [{ key, label, html(row), val(row), r: högerjusterad, sort: false, asc: true (lägst först), cls }]
export function table({ cols, rows, sortKey, asc = false, limit = 0, rowClass, stick = false }) {
  const wrap = el(`<div><div class="tbl-wrap"><table${stick ? ' class="stick"' : ''}><thead></thead><tbody></tbody></table></div></div>`);
  let key = sortKey, ascending = asc, showAll = !limit;
  const thead = wrap.querySelector('thead'), tbody = wrap.querySelector('tbody');
  const render = () => {
    const col = cols.find((c) => c.key === key);
    let list = rows;
    if (col) {
      const v = col.val ?? ((r) => r[col.key]);
      list = [...rows].sort((a, b) => {
        const x = v(a), y = v(b);
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        return (typeof x === 'string' ? x.localeCompare(y, 'sv') : x - y) * (ascending ? 1 : -1);
      });
    }
    thead.innerHTML = `<tr>${cols.map((c) => `<th class="${[c.r && 'r', c.sort !== false && 'sort', c.key === key && 'sorted', c.key === key && ascending && 'asc', c.cls].filter(Boolean).join(' ')}" data-k="${c.key}">${c.label}</th>`).join('')}</tr>`;
    const shown = showAll ? list : list.slice(0, limit);
    tbody.innerHTML = shown.map((row, i) => `<tr class="${rowClass?.(row) ?? ''}">${cols.map((c) =>
      `<td class="${[c.r && 'r', c.cls].filter(Boolean).join(' ')}">${c.html ? c.html(row, i) : esc(row[c.key])}</td>`).join('')}</tr>`).join('')
      || `<tr><td colspan="${cols.length}" class="muted">Ingen data ännu.</td></tr>`;
    wrap.querySelector('.more')?.remove();
    if (!showAll && list.length > limit) {
      const b = el(`<div class="more"><button class="link">Visa alla ${list.length}</button></div>`);
      b.querySelector('button').onclick = () => { showAll = true; render(); };
      wrap.append(b);
    }
  };
  thead.addEventListener('click', (e) => {
    const th = e.target.closest('th.sort');
    if (!th) return;
    const c = cols.find((x) => x.key === th.dataset.k);
    if (key === c.key) ascending = !ascending; else { key = c.key; ascending = !!c.asc; }
    render();
  });
  render();
  return wrap;
}

// --- Linjediagram (en y-axel) med hårkors och tooltip ---
// series: [{ name, color, values: [number|null] }], labels: [string] (x-axel), tipRow(seriesIdx, i) valfri
export function lineChart({ series, labels, height, yFmt = (v) => v, tipTitle = (i) => labels[i], tipValue, invert = false, minY = 0 }) {
  // Rita i containerns verkliga bredd så att texten får rätt storlek i mobilen.
  const avail = (document.getElementById('app')?.clientWidth || 720) - 32;
  const W = Math.max(280, Math.min(1100, avail));
  const H = height ?? Math.round(Math.max(200, Math.min(300, W * 0.42)));
  const P = { l: 40, r: 12, t: 12, b: 28 };
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const maxY = niceMax(Math.max(1, ...all));
  const n = labels.length;
  const x = (i) => P.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - P.l - P.r));
  // invert: lågt värde överst (t.ex. placering, där 1 är bäst).
  const y = (v) => (invert ? P.t + ((v - minY) / (maxY - minY)) * (H - P.t - P.b) : H - P.b - ((v - minY) / (maxY - minY)) * (H - P.t - P.b));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(minY + f * (maxY - minY)));
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(W / 90))));
  const svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(series.map((s) => s.name).join(', '))}">
    <g class="grid">${ticks.map((t) => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${P.l - 8}" y="${y(t) + 4}" text-anchor="end">${yFmt(t)}</text>`).join('')}</g>
    ${labels.map((l, i) => ((i % step === 0 && n - 1 - i >= step / 2) || i === n - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${esc(l)}</text>` : '')).join('')}
    ${series.map((s) => {
      const pts = s.values.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
      return `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts.join(' ')}"/>${
        pts.length ? `<circle cx="${pts.at(-1).split(',')[0]}" cy="${pts.at(-1).split(',')[1]}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>` : ''}`;
    }).join('')}
    <line class="xh" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" stroke="currentColor" stroke-opacity=".35" visibility="hidden"/>
    <g class="dots"></g>
    <rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/>
  </svg>`;
  const box = el(`<div>${svg}${series.length > 1 ? `<div class="legend">${series.map((s) => `<span style="--c:${s.color}">${esc(s.name)}</span>`).join('')}</div>` : ''}</div>`);
  const node = box.querySelector('svg'), xh = node.querySelector('.xh'), dots = node.querySelector('.dots');
  const move = (ev) => {
    const r = node.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - P.l) / (W - P.l - P.r)) * (n - 1))));
    xh.setAttribute('x1', x(i)); xh.setAttribute('x2', x(i)); xh.setAttribute('visibility', 'visible');
    dots.innerHTML = series.map((s) => (s.values[i] == null ? '' : `<circle cx="${x(i)}" cy="${y(s.values[i])}" r="4.5" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`)).join('');
    showTip(`<b>${esc(tipTitle(i))}</b><br>${series.map((s, k) => `<span style="color:${s.color}">●</span> ${esc(s.name)}: ${tipValue ? tipValue(k, i) : yFmt(s.values[i])}`).join('<br>')}`, ev.clientX, ev.clientY);
  };
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerdown', move);
  node.addEventListener('pointerleave', () => { xh.setAttribute('visibility', 'hidden'); dots.innerHTML = ''; hideTip(); });
  return box;
}

function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
