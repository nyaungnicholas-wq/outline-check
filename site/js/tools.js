// Search, measuring, the comparison slider, map buttons and shortcuts.
import { S, $, on, emit, select, setMode, num, m, esc, calm, phone, CLASS, classOf, pct, ll, STATUS } from './core.js';
import { icon } from './icons.js';
import { map, maplibregl, style, applyDim, setBase, restyle, orbit, orbiting, findHome, HOME_VIEW, padding, selected, setLayer, layers, COLOR, resetPaint } from './map.js';
import { openTab, nextOpen } from './panel.js';

let toastT;
export function toast(text) { const t = $('#toast'); t.textContent = text; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4200); }

// ---------- buttons ----------
const btn = (id, ic, label, on, title) => `<button class="tb" data-b="${id}" aria-pressed="${!!on}" title="${title ?? label}" aria-label="${label}">${icon(ic)}<span>${label}</span></button>`;
export function drawBar() {
  const sel = S.selected !== null;
  $('#bottom').innerHTML = `<div class="seg" role="group" aria-label="View"><button data-b="2d" aria-pressed="${S.dim === '2d'}">2D</button><button data-b="3d" aria-pressed="${S.dim === '3d'}">3D</button></div>
  <div class="seg" role="group" aria-label="Background"><button data-b="satellite" aria-pressed="${S.base === 'satellite'}">Photo</button><button data-b="map" aria-pressed="${S.base === 'map'}">Map</button></div><span class="sep"></span>
  ${btn('compare', 'compare', 'Compare', cmp, 'Compare with a slider (C)')}${btn('measure', 'ruler', 'Measure', document.body.dataset.tool === 'measure', 'Measure distance and area (M)')}
  ${sel && S.dim === '3d' ? btn('orbit', 'orbit', 'Orbit', orbiting(), 'Circle around this home (O)') : ''}${sel ? btn('isolate', 'isolate', 'Isolate', S.isolate, 'Hide other buildings (I)') : ''}`;
}
function drawNav() {
  const b = (id, ic, label, big) => `<button class="ib ${big ? 'big' : ''}" data-n="${id}" aria-label="${label}" title="${label}">${ic === 'needle' ? '<svg id="needle" class="i" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l4 10H8z" fill="#ee5564"/><path d="M12 22l4-10H8z" fill="currentColor" opacity=".7"/></svg>' : icon(ic)}</button>`;
  $('#nav').innerHTML = b('in', 'plus', 'Zoom in', 1) + b('out', 'minus', 'Zoom out', 1) + b('north', 'needle', 'Point north') + b('home', 'home', 'Whole neighborhood') + b('full', document.fullscreenElement ? 'exitfull' : 'full', 'Full screen', 1);
}
const acts = {
  '2d': () => { S.dim = '2d'; orbit(false); applyDim(); drawBar(); }, '3d': () => { S.dim = '3d'; closeCompare(); applyDim(); drawBar(); },
  satellite: () => { S.base = 'satellite'; setBase(); drawBar(); emit('photo'); }, map: () => { S.base = 'map'; setBase(); drawBar(); emit('photo'); },
  compare: () => cmp ? closeCompare() : openCompare(), measure: () => document.body.dataset.tool === 'measure' ? stopMeasure() : startMeasure(),
  orbit: () => { if (S.selected !== null && S.dim === '3d') orbit(!orbiting()); }, isolate: () => { if (S.selected === null) return; S.isolate = !S.isolate; selected({ stay: true }); drawBar(); },
  in: () => map.zoomIn(), out: () => map.zoomOut(), north: () => map.easeTo({ bearing: 0, duration: calm() ? 0 : 500 }),
  home: () => { orbit(false); select(null); map.flyTo({ ...HOME_VIEW(), padding: padding(), duration: calm() ? 0 : 1800 }); },
  full: () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => toast('This browser does not allow full screen.')),
};
export const act = k => acts[k]();

// ---------- search ----------
function initSearch() {
  const box = $('#found'), say = html => { box.innerHTML = html; box.hidden = !html; }; $('#s-icon').innerHTML = icon('search', 17); let last = 0;
  $('#q').addEventListener('input', e => { if (!e.target.value) say(''); });
  $('#search').addEventListener('submit', async e => {
    e.preventDefault(); const q = $('#q').value.trim(); if (!q) return;
    const id = q.match(/^(?:home\s*)?#?(\d{1,4})$/i)?.[1];
    if (id !== undefined) { if (+id < S.homes.length) { say(''); select(+id); $('#q').blur(); } else say(`Home numbers run from 0 to ${num(S.homes.length - 1)}.`); return; }
    if (Date.now() - last < 1100) return; last = Date.now();   // OpenStreetMap allows one search per second
    say('Searching OpenStreetMap.');
    try {
      const full = /chino hills/i.test(q) ? q : q + ', Chino Hills, CA';
      const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ format: 'jsonv2', limit: 10, countrycodes: 'us', viewbox: '-117.80,34.03,-117.68,33.93', bounded: 1, q: full }), { signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw 0; const all = await r.json(), a = all.find(x => findHome(+x.lon, +x.lat).d <= 120) ?? all[0];
      if (!a) return say('No match. OpenStreetMap does not know every house here. Try a street name, a home number, or click the map.');
      const { h, d } = findHome(+a.lon, +a.lat), exact = a.category === 'building' || a.addresstype === 'house' || a.type === 'house' || a.addresstype === 'place';
      if (d > 120) { say('That place is outside the sample, the dashed box on the map.'); return; }
      if (exact && d < 30) { say(''); select(h.id); if (d) toast(`Nearest home to that address point, ${Math.round(d)} m away. Check it on the map.`); }
      else { say(''); map.flyTo({ center: [+a.lon, +a.lat], zoom: 18, padding: padding(), duration: calm() ? 0 : 1800 }); toast('Showing that street. Click a home to open it.'); }
    } catch { say('Address search is not responding. Home numbers still work.'); }
  });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#search')) say(''); });
}

// ---------- measuring ----------
let pts = [], marks = [], doneShape = false;
const flat = () => pts.map(p => [(p.lng - S.meta.box[0]) * S.meta.kx, (p.lat - S.meta.box[1]) * S.meta.ky]);
export const distance = p => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
export const shoelace = p => Math.abs(p.reduce((s, q, i) => { const n = p[(i + 1) % p.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0)) / 2;
function banner(html) { $('#banner').innerHTML = html; $('#banner').hidden = !html; document.body.classList.toggle('banner', !!html); }
function startMeasure() {
  orbit(false); closeCompare(); document.body.dataset.tool = 'measure'; pts = []; doneShape = false; drawMeasure(); map.getCanvas().style.cursor = 'crosshair'; map.doubleClickZoom.disable(); drawBar();
}
export function stopMeasure() { if (document.body.dataset.tool !== 'measure') return; delete document.body.dataset.tool; pts = []; doneShape = false; drawMeasure(); banner(''); map.getCanvas().style.cursor = ''; map.doubleClickZoom.enable(); drawBar(); }
function drawMeasure() {
  marks.forEach(k => k.remove()); marks = []; const f = [], c = pts.map(p => [p.lng, p.lat]), xy = flat();
  if (c.length > 1) f.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: doneShape ? [...c, c[0]] : c } });
  if (doneShape) f.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...c, c[0]]] } });
  c.forEach(p => f.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
  map.getSource('tool')?.setData({ type: 'FeatureCollection', features: f });
  const edges = doneShape ? [...xy, xy[0]] : xy, geo = doneShape ? [...c, c[0]] : c, L = v => `${v < 100 ? v.toFixed(1) : num(Math.round(v))} m, ${num(Math.round(v / .3048))} ft`;
  for (let i = 1; i < edges.length; i++) { const el = document.createElement('div'); el.className = 'lab'; el.textContent = L(Math.hypot(edges[i][0] - edges[i - 1][0], edges[i][1] - edges[i - 1][1])); marks.push(new maplibregl.Marker({ element: el }).setLngLat([(geo[i][0] + geo[i - 1][0]) / 2, (geo[i][1] + geo[i - 1][1]) / 2]).addTo(map)); }
  if (document.body.dataset.tool !== 'measure') return;
  const total = distance(edges), A = shoelace(xy);
  banner(`<span>${pts.length < 2 ? 'Click the map to place points.' : doneShape ? `<b>${num(Math.round(A))} m²</b>, ${num(Math.round(A * 10.7639))} sq ft. Around the edge: ${L(total)}.` : `Length: <b>${L(total)}</b>`}</span>${pts.length > 2 && !doneShape ? '<button class="btn" data-x="close">Close shape</button>' : ''}${pts.length ? '<button class="btn" data-x="clear">Clear</button>' : ''}<button class="ib" data-x="done" aria-label="Stop measuring">${icon('x')}</button>`);
}

// ---------- comparison slider ----------
let cmp = null, split = .5;
const VIEWS = { outlines: ['Outlines', 'Microsoft', 'County'], photos: ['Photos', '2021 photo', '2026 photo'], judge: ['Method', 'One by one', 'Grouped'] };
let view = 'outlines', was = '3d';
function openCompare(v = view) {
  stopMeasure(); orbit(false); view = v; was = S.dim; if (S.dim === '3d') { S.dim = '2d'; applyDim(); }
  $('#compare').innerHTML = `<div id="cmap"></div><div id="handle" role="slider" tabindex="0" aria-label="Comparison position" aria-valuemin="5" aria-valuemax="95" aria-valuenow="50"><span aria-hidden="true"></span><b class="side a"></b><b class="side b"></b></div>`;
  $('#handle span').innerHTML = '<svg width="22" height="14" viewBox="0 0 22 14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 2 2 7l5 5M15 2l5 5-5 5"/></svg>';
  $('#compare').hidden = false;
  const st = style({ plain: true }), cam = () => ({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), padding: map.getPadding() });
  const m2 = new maplibregl.Map({ container: 'cmap', style: st, interactive: false, attributionControl: false, ...cam(), maxPitch: 78, minZoom: 12, maxZoom: 21.5 });
  const sync = () => m2.jumpTo(cam()); map.on('move', sync); cmp = { m2, sync };
  m2.once('style.load', () => { sync(); paintCompare(); });
  const move = x => { split = Math.min(.95, Math.max(.05, x)); place(); }, h = $('#handle');
  h.addEventListener('pointerdown', e => { h.setPointerCapture(e.pointerId); h.onpointermove = q => move(q.clientX / innerWidth); });
  h.addEventListener('pointerup', () => h.onpointermove = null); h.addEventListener('pointercancel', () => h.onpointermove = null);
  h.addEventListener('keydown', e => { const d = { ArrowLeft: -.02, ArrowRight: .02 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); move(split + d); } });
  split = (map.getPadding().left + innerWidth - map.getPadding().right) / 2 / innerWidth; place(); compareBanner(); drawBar();
}
function compareBanner() { banner(`<div class="seg" role="group" aria-label="What to compare">${Object.entries(VIEWS).map(([k, v]) => `<button data-v="${k}" aria-pressed="${view === k}">${v[0]}</button>`).join('')}</div><button class="ib" data-x="uncompare" aria-label="Close comparison">${icon('x')}</button>`); }
function place() {
  if (!cmp) return; const x = split * 100; $('#cmap').style.clipPath = `inset(0 0 0 ${x}%)`; const h = $('#handle'); h.style.left = x + '%'; h.setAttribute('aria-valuenow', Math.round(x)); $('.side.a').textContent = VIEWS[view][1]; $('.side.b').textContent = VIEWS[view][2]; h.setAttribute('aria-valuetext', `${Math.round(x)}% ${VIEWS[view][1]}`);
}
// Left side is the main map, right side is the second map.
function paintCompare() {
  if (!cmp || !cmp.m2.getSource('homes')) return; const { m2 } = cmp, on2 = (mm, id, v) => mm.getLayer(id) && mm.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none'), c = COLOR[S.theme];
  const flagAlone = ['match', ['get', 'alone'], 1, c.conflict, 2, c.missing, c.match];
  resetPaint(map); resetPaint(m2);
  for (const [mm, right] of [[map, false], [m2, true]]) {
    on2(mm, 'home-fill', view !== 'photos'); on2(mm, 'home-line', view === 'judge' || view === 'outlines' && right); on2(mm, 'ms-line', view === 'outlines' && !right || view === 'judge');
    if (view === 'outlines') on2(mm, 'home-fill', false);
    for (const y of ['2021', '2026']) on2(mm, 'photo' + y, S.base === 'satellite' && (view === 'photos' ? y === (right ? '2026' : '2021') : S.photo === y));
  }
  for (const id of ['diff', 'county-line', 'ms-fill']) on2(map, id, false);
  const src = m2.getSource('homes');
  if (view === 'judge') {
    const feats = S.homes.map(h => ({ type: 'Feature', id: h.id, properties: { id: h.id, g: h.g, alone: h.code === 'missing' ? 2 : h.alone < .5 ? 1 : 0, paint: classOf(h) }, geometry: { type: 'Polygon', coordinates: [[...h.ring.map(ll), ll(h.ring[0])]] } }));
    map.getSource('homes').setData({ type: 'FeatureCollection', features: feats }); src.setData({ type: 'FeatureCollection', features: feats });
    for (const l of ['home-fill', 'home-line']) map.setPaintProperty(l, l === 'home-fill' ? 'fill-color' : 'line-color', flagAlone);
  }
  if (view !== 'photos') m2.setPaintProperty('home-line', 'line-color', view === 'outlines' ? '#ffd23f' : ['match', ['get', 'paint'], 'attached', c.attached, 'conflict', c.conflict, 'missing', c.missing, c.match]);
  if (S.selected !== null) m2.setFilter('pick', ['==', ['get', 'id'], S.selected]);
}
export function closeCompare() {
  if (!cmp) return; map.off('move', cmp.sync); cmp.m2.remove(); cmp = null; $('#compare').hidden = true; $('#compare').innerHTML = ''; banner('');
  resetPaint(); S.dim = was; applyDim(false); map.easeTo({ pitch: was === '3d' ? 58 : 0, duration: calm() ? 0 : 700 }); selected({ stay: true }); drawBar();
}
export const compareOpen = () => !!cmp;
export const showCompare = v => { if (cmp) { view = v; paintCompare(); compareBanner(); place(); } else openCompare(v); };
export const slideTo = x => { split = x; place(); };

// ---------- shortcuts ----------
const KEYS = [['/', 'Search'], ['N', 'Next open home'], ['Left and right', 'Previous and next home'], ['2 or 3', 'Flat or 3D view'], ['B', 'Photo or map'], ['G', 'One by one or grouped'], ['C', 'Compare slider'], ['M', 'Measure'], ['O', 'Orbit the home'], ['I', 'Isolate the building'], ['L', 'Laser points'], ['F', 'Full screen'], ['Esc', 'Close what is open']];
function keys(e) {
  if (e.key === 'Escape') { if ($('#keys').open) return; if (!$('#tour').hidden) emit('tour-exit'); else if (cmp) closeCompare(); else if (document.body.dataset.tool) stopMeasure(); else if (orbiting()) orbit(false); else if (S.selected !== null) select(null); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,dialog,[role=slider],[role=tablist]') || !$('#tour').hidden) return;
  const k = e.key.toLowerCase(), n = S.homes.length, onMap = !e.target.closest('.panel') && e.target !== map.getCanvas();
  const f = { '/': () => { e.preventDefault(); $('#q').focus(); }, n: () => nextOpen(), 2: acts['2d'], 3: acts['3d'], b: () => acts[S.base === 'map' ? 'satellite' : 'map'](), g: () => setMode(S.mode === 'alone' ? 'grouped' : 'alone'), c: acts.compare, m: acts.measure, o: acts.orbit, i: acts.isolate, l: () => { if (S.selected === null) toast('Open a home first, then press L to see its laser points.'); else setLayer('points', !layers.points); }, f: acts.full, '?': () => $('#keys').showModal(),
    arrowleft: () => onMap && S.selected !== null && select((S.selected + n - 1) % n), arrowright: () => onMap && S.selected !== null && select((S.selected + 1) % n) }[k];
  f?.();
}

export function theme(t) { S.theme = t; document.documentElement.dataset.theme = t; $('#b-theme').innerHTML = icon(t === 'dark' ? 'sun' : 'moon'); $('#b-theme').setAttribute('aria-label', t === 'dark' ? 'Light theme' : 'Dark theme'); $('#b-theme').title = $('#b-theme').getAttribute('aria-label'); try { localStorage.setItem('outline-check-theme', t); } catch { } }
export const left = open => { document.body.classList.toggle('left-open', open); $('#b-left').setAttribute('aria-expanded', open); };

export function init() {
  on('toast', toast); on('ready', drawMeasure); on('mode', () => { if (cmp) paintCompare(); }); on('select', () => { orbit(false); if (phone() && S.selected !== null) left(false); drawBar(); if (cmp) paintCompare(); }); on('orbit', drawBar); on('photo', () => { drawBar(); if (cmp) paintCompare(); });
  on('pick', id => select(id)); on('bearing', b => { const n = $('#needle'); if (n) n.style.transform = `rotate(${-b}deg)`; });
  on('tip', id => { const h = S.homes[id], c = classOf(h); $('#tip').innerHTML = `<b>Home ${id}</b><br>${CLASS[c].label}${c === 'missing' ? '' : `, ${pct(S.mode === 'alone' ? h.alone : h.overlap)}`}`; });
  $('#bottom').addEventListener('click', e => { const b = e.target.closest('[data-b]')?.dataset.b; if (b) act(b); });
  $('#nav').addEventListener('click', e => { const b = e.target.closest('[data-n]')?.dataset.n; if (b) act(b); });
  $('#banner').addEventListener('click', e => { const { x, v } = e.target.closest('button')?.dataset ?? {}; if (x === 'close') { doneShape = true; drawMeasure(); } if (x === 'clear') { pts = []; doneShape = false; drawMeasure(); } if (x === 'done') stopMeasure(); if (x === 'uncompare') closeCompare(); if (v && v !== view) { view = v; paintCompare(); compareBanner(); place(); } });
  map.on('click', e => { if (document.body.dataset.tool !== 'measure') return; if (doneShape) { pts = []; doneShape = false; } pts.push(e.lngLat); drawMeasure(); });
  for (const ev of ['mousedown', 'touchstart', 'wheel']) map.on(ev, () => orbiting() && orbit(false));
  document.addEventListener('fullscreenchange', drawNav); document.addEventListener('keydown', keys);
  $('#b-left').innerHTML = icon('panel'); $('#b-left').setAttribute('aria-label', 'Results panel'); $('#b-left').onclick = () => { const o = !document.body.classList.contains('left-open'); if (o && phone()) select(null); left(o); };
  $('#b-keys').innerHTML = icon('keys'); $('#b-keys').setAttribute('aria-label', 'Keyboard shortcuts'); $('#b-keys').title = 'Keyboard shortcuts'; $('#b-keys').onclick = () => $('#keys').showModal();
  const flip = () => { closeCompare(); theme(S.theme === 'dark' ? 'light' : 'dark'); restyle(); emit('layers'); };
  $('#b-theme').onclick = flip; on('theme', flip);
  $('#keys').innerHTML = `<h2>Keyboard shortcuts</h2><ul>${KEYS.map(([k, t]) => `<li><span>${t}</span><kbd>${k}</kbd></li>`).join('')}</ul><form method="dialog" class="act"><button class="main">Close</button></form>`;
  initSearch(); drawBar(); drawNav();
}
