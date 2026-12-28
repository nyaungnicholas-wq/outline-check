// Left panel: results, review queue and map layers.
import { S, $, $$, on, emit, num, pct, CLASS, classOf, SAYS, STATUS, flagged, paint, share, setFilter, clearFilters, setMode, shown, queue, isOpen, setReview, select, why, day, esc } from './core.js';
import { icon } from './icons.js';
import { flyIds, setLayer, layers, setBase, ZONE } from './map.js';

const TABS = { results: 'Results', queue: 'Review', layers: 'Layers' };
let tab = 'results';
export function openTab(t) { tab = t; draw(); }

const row = (cls, ic, label, n, total, attrs, on) => `<li><button class="${cls}" ${attrs} aria-pressed="${!!on}"><span class="dot">${icon(ic, 17)}</span><span>${label}</span><span class="n">${num(n)}</span><span class="track"><i style="width:${n ? Math.max(1, n / total * 100) : 0}%"></i></span></button></li>`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function results() {
  const { counts, alone_flagged: a, grouped_flagged: g, clusters, dates } = S.meta, f = S.filters, H = S.homes, alone = S.mode === 'alone', now = alone ? a : g;
  const cls = { match: 0, attached: 0, conflict: 0, missing: 0 }; for (const h of H) cls[paint(h)]++;
  const cleared = H.filter(h => h.alone < S.meta.rules.good && h.ok).length, added = H.filter(h => h.alone >= S.meta.rules.good && !h.ok).length;
  const bins = Array.from({ length: 20 }, (_, i) => H.filter(h => h.code !== 'missing' && Math.min(19, Math.floor(share(h) * 20 + 1e-6)) === i).length), top = Math.max(...bins);
  const has = { 'County outline': () => true, 'Microsoft outline': h => h.code !== 'missing', 'County height': h => h.h > 0, 'Laser scan of the roof': h => h.part.top !== undefined, '2026 aerial photo': h => h.photo.county2026 >= .99, 'Fire hazard zone checked': h => h.fhsz !== null, 'All neighbors inside the sample': h => !h.edge };
  const says = k => H.filter(h => h.says === k).length;
  return `<div class="hero"><p>Finds building outline errors before a wildfire simulation.</p><div class="big"><s>${a}</s>${icon('right', 26)}<b>${g}</b></div><p><b>${((a - g) / a * 100).toFixed(1)}% fewer flags</b> to check by hand</p><p class="sub">${num(H.length)} outlines analyzed in Chino Hills, California</p><button class="main" data-act="demo">${icon('play', 16)}Start 90-second demo</button></div><h2>Homes flagged for review</h2>
  <div class="seg" role="group" aria-label="How attached homes are judged"><button data-mode="alone" aria-pressed="${alone}">One by one</button><button data-mode="grouped" aria-pressed="${!alone}">Grouped by shared walls</button></div>
  <div class="count"><b id="big">${now}</b><span class="sub">of ${num(H.length)} homes</span></div>
  <p class="sub">${alone ? `Each outline is compared alone. Attached homes look wrong because Microsoft draws the whole building.` : `Units that share a wall are compared as one building. Grouping clears ${cleared} flags and adds ${added} new ones, ${a - g} fewer in total. It cannot fix the ${counts.missing} missing outlines. Fewer flags is not proof of accuracy.`}</p>
  <div class="act"><button data-act="flagged" aria-pressed="${f.flag === true}">Show these ${now} on the map</button></div>
  <h2>Checker results</h2><ul class="rows">${Object.keys(CLASS).filter(k => k !== 'attached' || !alone).map(k => row('c-' + k, CLASS[k].icon, CLASS[k].label, cls[k], H.length, `data-cls="${k}"`, same(f.cls, [k]))).join('')}</ul>
  <h2>What the laser scan adds</h2><p class="sub">A 2018 laser scan acts as a third witness for the ${g} homes flagged after grouping. It suggests a fix and never changes a result.</p>
  <ul class="rows" style="margin-top:6px">${['exists', 'county', 'microsoft', 'split', 'unclear', 'noroof'].map(k => row(k === 'microsoft' ? 'c-ms' : k === 'exists' || k === 'county' ? 'c-county' : '', SAYS[k].pick ? 'check' : 'info', SAYS[k].short, says(k), g, `data-says="${k}"`, f.says === k)).join('')}</ul>
  <h2>How well the outlines overlap</h2><div class="hist" role="group" aria-label="Homes by shared outline area">${bins.map((n, i) => `<button data-bin="${i}" class="${i < 10 ? 'c-conflict' : 'c-attached'}" aria-pressed="${same(f.overlap, [i / 20, i === 19 ? 1.01 : (i + 1) / 20])}" aria-label="${i * 5} to ${i * 5 + 5}% overlap: ${n} homes" title="${i * 5} to ${i * 5 + 5}%: ${num(n)} homes"><i style="height:${n / top * 100}%"></i></button>`).join('')}<span class="cut">Pass line 50%</span></div><div class="axis"><span>0%</span><span>100%</span></div>
  <h2>Problem areas</h2><p class="sub">Groups of 6 or more flagged homes, each within 45 m of the next.</p><ul class="rows" style="margin-top:6px">${clusters.map((c, i) => row(c.codes.missing > c.homes.length / 2 ? 'c-missing' : 'c-conflict', 'flag', `Area ${i + 1}, mostly ${c.codes.missing > c.homes.length / 2 ? 'missing' : 'disagreeing'}`, c.homes.length, clusters[0].homes.length, `data-cluster="${i}"`, f.cluster === i)).join('')}</ul>
  <h2>Fire hazard zone</h2><p class="sub">Official state map, 2025. It rates the land, not the house.</p><ul class="rows" style="margin-top:6px">${['Very High', 'High', 'Moderate', 'NonWildland'].map(z => row('', 'flame', z === 'NonWildland' ? 'Outside mapped zones' : z, H.filter(h => h.fhsz === z).length, H.length, `data-zone="${z}"`, f.zone === z)).join('')}</ul>
  <h2>Data on hand</h2><p class="sub">Homes that have each input. Click one to see the homes without it.</p><ul class="rows" style="margin-top:6px">${Object.entries(has).map(([k, t]) => { const n = H.filter(t).length; return row('c-attached', n === H.length ? 'check' : 'alert', k, n, H.length, `data-lacks="${k}" ${n === H.length ? 'disabled style="cursor:default"' : ''}`, f.lacks?.name === k); }).join('')}</ul>
  <h2>How old the data is</h2><dl>${[['Both outline sets', 'County 2021, Microsoft undated'], ['Laser scan', 'Flown ' + day(dates.scan)], ['County photo', day(dates.county_photo)], ['Government photo', day(dates.naip)]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}
results.has = { 'Microsoft outline': h => h.code === 'missing', 'Laser scan of the roof': h => h.part.top === undefined, 'All neighbors inside the sample': h => h.edge, 'County height': h => !(h.h > 0), '2026 aerial photo': h => h.photo.county2026 < .99, 'Fire hazard zone checked': h => h.fhsz === null };

let show = 'open', limit = 60;
function review() {
  const q = queue(), done = q.filter(h => !isOpen(h)).length, list = q.filter(h => show === 'all' || (show === 'open' ? isOpen(h) : !isOpen(h)));
  return `<h2 style="margin-top:8px">Review queue</h2><p class="sub">${num(done)} of ${num(q.length)} decided. Decisions and notes stay in this browser until you export them.</p><div class="prog"><i style="width:${done / q.length * 100}%"></i></div>
  <div class="act"><button class="main" data-act="next">${icon('right', 16)}Next open home</button><button data-act="csv">${icon('download', 16)}Export</button></div>
  <div class="seg" style="margin-top:14px" role="group" aria-label="Which homes to list">${[['open', 'Open'], ['done', 'Decided'], ['all', 'All']].map(([k, t]) => `<button data-show="${k}" aria-pressed="${show === k}">${t}</button>`).join('')}</div>
  <ul class="q" style="margin-top:10px">${list.slice(0, limit).map(h => { const c = classOf(h), r = S.review[h.id]; return `<li><button data-home="${h.id}" class="c-${c}" aria-current="${S.selected === h.id}"><span class="dot">${icon(CLASS[c].icon, 17)}</span><span>Home ${h.id}</span><span class="st">${r ? STATUS[r.status] : ''}${r?.flag ? ' ' + 'Flagged' : ''}</span><small>${CLASS[c].short}. ${h.says ? SAYS[h.says].fix : 'Flagged by you'}.</small></button></li>`; }).join('') || `<li class="sub">${show === 'open' ? 'Nothing left to review.' : 'No decisions yet. Open a home and choose a fix.'}</li>`}</ul>
  ${list.length > limit ? `<button class="btn" data-act="more" style="margin-top:8px">Show ${Math.min(60, list.length - limit)} more of ${num(list.length - limit)}</button>` : ''}`;
}

const LAY = [['buildings', '3D buildings', 'County heights'], ['roofs', 'Scanned roofs', 'Real roof shape, zoom in to see it'], ['points', 'Laser points', 'Around the selected home'], ['county', 'County outlines', 'Colored by result'], ['microsoft', 'Microsoft outlines', 'Blue lines'], ['diff', 'Where they disagree', 'Selected building'], ['walls', 'Shared walls', 'Selected building, white'], ['fhsz', 'Fire hazard zones', 'CAL FIRE 2025'], ['fires', 'Past wildfires', 'Mapped edges, with year']];
const lay = () => `<h2 style="margin-top:8px">Aerial photo</h2><div class="seg" role="group" aria-label="Photo year">${[['2026', '2026'], ['2021', '2021'], ['naip', '2024']].map(([k, t]) => `<button data-photo="${k}" aria-pressed="${S.photo === k}">${t}</button>`).join('')}</div><p class="sub" style="margin-top:8px">${{ 2026: 'County photo, May 23, 2026.', 2021: 'County photo from 2021, the same year as the county outlines.', naip: 'Government photo, May 6, 2024. Less sharp, but stored with this site so it works without the county server.' }[S.photo]}</p>
  <h2>Layers</h2><div class="lay">${LAY.map(([k, t, s]) => `<label><span>${t}</span><input class="sw-in" type="checkbox" role="switch" data-layer="${k}" ${layers[k] ? 'checked' : ''}><small>${s}</small></label>`).join('')}</div>
  <h2>Appearance</h2><div class="seg" role="group" aria-label="Theme">${[['dark', 'Dark'], ['light', 'Light']].map(([k, t]) => `<button data-theme-to="${k}" aria-pressed="${S.theme === k}">${t}</button>`).join('')}</div>
  <h2>Colors</h2><ul class="rows">${Object.values(CLASS).map((c, i) => `<li class="c-${Object.keys(CLASS)[i]}" style="display:flex;gap:9px;padding:5px 0"><span class="dot">${icon(c.icon, 17)}</span>${c.label}</li>`).join('')}${layers.fhsz ? Object.entries(ZONE).map(([k, c]) => `<li style="--c:${c};display:flex;gap:9px;padding:5px 0;align-items:center"><i class="sw" style="width:17px;height:12px;margin:0"></i>${k} fire hazard zone</li>`).join('') : ''}</ul>`;

export function draw() {
  $('.tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button role="tab" id="t-${k}" aria-controls="tab-body" aria-selected="${tab === k}" tabindex="${tab === k ? 0 : -1}" data-tab="${k}">${t}</button>`).join('');
  const b = $('#tab-body'), y = b.dataset.tab === tab ? b.scrollTop : 0, at = document.activeElement?.closest('#tab-body') && keyOf(document.activeElement);
  b.innerHTML = { results, queue: review, layers: lay }[tab](); b.dataset.tab = tab; b.setAttribute('aria-labelledby', 't-' + tab); b.scrollTop = y;
  if (at) $(at, b)?.focus({ preventScroll: true });
}
const keyOf = e => { for (const a of e.attributes) if (a.name.startsWith('data-')) return `[${a.name}="${CSS.escape(a.value)}"]`; return null; };
const toggle = (k, v) => { const on = same(S.filters[k], v); clearFilters(); if (!on) setFilter({ [k]: v }); return !on; };

export function nextOpen(from = S.selected ?? -1) {
  const q = queue().filter(isOpen); if (!q.length) return emit('toast', 'Nothing left to review.');
  select((q.find(h => h.id > from) ?? q[0]).id);
}
export function exportCsv() {
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const lines = [['home', 'longitude', 'latitude', 'result', 'overlap', 'scan_says', 'suggested_fix', 'decision', 'flagged', 'note']];
  for (const h of queue()) { const r = S.review[h.id] ?? {}; lines.push([h.id, (S.meta.box[0] + h.c[0] / S.meta.kx).toFixed(6), (S.meta.box[1] + h.c[1] / S.meta.ky).toFixed(6), h.code, h.overlap, h.says, h.says ? SAYS[h.says].fix : '', STATUS[r.status ?? 'open'], r.flag ? 'yes' : '', r.note]); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.map((l, i) => l.map((v, j) => i && (j === 1 || j === 2) ? v : cell(v)).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = 'outline-review.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  emit('toast', `Saved outline-review.csv with ${lines.length - 1} homes.`);
}

export function init() {
  $('#left').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
    if (d.tab) openTab(d.tab);
    else if (d.mode) setMode(d.mode);
    else if (d.cls) { if (toggle('cls', [d.cls])) flyIds(shown().map(h => h.id)); }
    else if (d.says) { if (toggle('says', d.says)) flyIds(shown().map(h => h.id)); }
    else if (d.zone) { if (toggle('zone', d.zone)) flyIds(shown().map(h => h.id)); }
    else if (d.cluster) { if (toggle('cluster', +d.cluster)) flyIds(S.meta.clusters[d.cluster].homes); }
    else if (d.bin) { const i = +d.bin; toggle('overlap', [i / 20, i === 19 ? 1.01 : (i + 1) / 20]); }
    else if (d.lacks) { const on = S.filters.lacks?.name === d.lacks; clearFilters(); if (!on) { setFilter({ lacks: { name: d.lacks, ids: new Set(S.homes.filter(results.has[d.lacks]).map(h => h.id)) } }); flyIds(shown().map(h => h.id)); } }
    else if (d.themeTo) { if (d.themeTo !== S.theme) emit('theme'); }
    else if (d.home) select(+d.home);
    else if (d.show) { show = d.show; limit = 60; draw(); }
    else if (d.photo) { S.photo = d.photo; setBase(); draw(); emit('photo'); }
    else if (d.act === 'demo') emit('demo');
    else if (d.act === 'flagged') toggle('flag', true);
    else if (d.act === 'next') nextOpen();
    else if (d.act === 'csv') exportCsv();
    else if (d.act === 'more') { limit += 60; draw(); }
  });
  $('#left').addEventListener('change', e => { if (e.target.dataset.layer) setLayer(e.target.dataset.layer, e.target.checked); });
  $('.tabs').addEventListener('keydown', e => { const k = Object.keys(TABS), i = k.indexOf(tab) + ({ ArrowRight: 1, ArrowLeft: -1 })[e.key]; if (Number.isNaN(i)) return; e.preventDefault(); openTab(k[(i + k.length) % k.length]); $(`#t-${tab}`).focus(); });
  let before = S.meta.grouped_flagged;
  on('mode', () => { draw(); count($('#big'), before, before = S.mode === 'alone' ? S.meta.alone_flagged : S.meta.grouped_flagged); });
  on('filter', () => { draw(); chips(); }); on('review', () => { if (tab === 'queue') draw(); }); on('select', () => { if (tab === 'queue') draw(); }); on('layers', () => { if (tab === 'layers') draw(); });
  $('#chips').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.k; if (k === 'all') clearFilters(); else if (k) setFilter({ [k]: undefined }); });
  draw();
}
export function count(el, a, b, ms = 900) {
  if (!el) return; if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = b; return; }
  const t = performance.now(); const f = n => { const p = Math.min(1, (n - t) / ms), e = 1 - (1 - p) ** 3; el.textContent = Math.round(a + (b - a) * e); if (p < 1 && el.isConnected) requestAnimationFrame(f); }; requestAnimationFrame(f);
}
function chips() {
  const f = S.filters, name = { flag: () => 'Flagged', cls: () => f.cls.map(c => CLASS[c].short).join(', '), says: () => SAYS[f.says].short, zone: () => f.zone === 'NonWildland' ? 'Outside fire zones' : f.zone + ' fire zone', cluster: () => `Area ${f.cluster + 1}`, overlap: () => `Overlap ${Math.round(f.overlap[0] * 100)} to ${Math.min(100, Math.round(f.overlap[1] * 100))}%`, lacks: () => `Without: ${esc(f.lacks.name.toLowerCase())}` };
  const k = Object.keys(f); $('#chips').innerHTML = k.length ? k.map(x => `<button data-k="${x}" aria-label="Remove filter ${name[x]()}">${name[x]()}: ${num(shown().length)} homes ${icon('x', 15)}</button>`).join('') : '';
}
