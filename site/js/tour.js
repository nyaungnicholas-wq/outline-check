// The 90-second guided demo. Every number it says is read from the data.
import { S, $, on, select, setMode, clearFilters, setFilter, num, pct, calm, phone, classOf } from './core.js';
import { icon } from './icons.js';
import { map, HOME_VIEW, flyIds, orbit, padding, setLayer, layers, flyHome } from './map.js';
import { left, closeCompare, stopMeasure, act, showCompare, slideTo } from './tools.js';
import { count, openTab } from './panel.js';

const mid = h => h.c[0] > 150 && h.c[0] < S.meta.w - 150 && h.c[1] > 150 && h.c[1] < S.meta.h - 150 && !h.edge;
const find = f => S.homes.find(h => mid(h) && f(h));
let pickd;
const homes = () => pickd ??= {
  match: find(h => h.code === 'match' && h.overlap >= .88 && h.area > 180 && h.area < 320 && h.part.slope > 20),
  shifted: S.homes.filter(h => mid(h) && h.code === 'shifted' && h.units === 1 && h.says === 'county').sort((a, b) => a.overlap - b.overlap)[0],
  missing: find(h => h.code === 'missing' && h.says === 'exists' && h.units === 1 && h.area < 320 && h.filled > .9),
  attached: S.homes.filter(h => mid(h) && h.code === 'attached' && h.units === 4 && S.groups[h.g].homes.length === 4).sort((a, b) => b.overlap - a.overlap)[0],
};
const go = (h, o) => { select(h.id, { duration: 2600, ...o }); };
const spin = (ms = 2800) => later(() => orbit(true, 9), ms);
const STEPS = [
  { s: 10, t: 'A neighborhood in Chino Hills', p: () => `${num(S.homes.length)} real buildings. Before simulating a fire at a home, you need its outline to be right. This checks two free public sources against each other.`, go() { select(null); setMode('grouped'); map.flyTo({ ...HOME_VIEW(), padding: padding(), duration: calm() ? 0 : 1500 }); later(() => map.easeTo({ bearing: 14, duration: calm() ? 0 : 7500, easing: x => x }), 1600); } },
  { s: 11, t: 'When both sources agree', p: () => `The county outline and Microsoft's overlap ${pct(homes().match.overlap)}. The roof you see is measured from a public laser scan, not drawn.`, go() { act('2d'); go(homes().match, { zoom: 20 }); later(() => { act('3d'); go(homes().match, { bearing: 40, duration: 1800 }); }, 5600); spin(7800); }, end() { if (S.dim !== '3d') act('3d'); } },
  { s: 11, t: 'When they disagree', p: () => { const h = homes().shifted; return `These overlap only ${pct(h.overlap)}. Which fits better? The scanned roof fits the county outline ${pct(h.cfit)} and Microsoft's ${pct(h.mfit)}, so there is a clear fix.`; }, go() { go(homes().shifted, { pitch: 25, bearing: 0 }); } },
  { s: 10, t: 'When one is missing', p: () => `Microsoft has no outline for ${S.meta.counts.missing} homes. The laser scan shows a roof at ${S.homes.filter(h => h.says === 'exists').length} of them, including this one.`, go() { go(homes().missing, { bearing: -35 }); later(() => { if (!layers.points) setLayer('points', true); }, 2700); spin(); }, end() { if (!hadPoints) setLayer('points', false); } },
  { s: 12, t: 'Attached homes fool a simple check', p: () => { const h = homes().attached; return `The county draws ${h.units} units. Microsoft draws one building. Compared alone, this unit overlaps just ${pct(h.alone)} and gets flagged, even though the whole building matches.`; }, go() { setMode('alone'); go(homes().attached, { pitch: 35, bearing: -20, zoom: 19 }); } },
  { s: 13, t: 'So group the units that share walls', p: () => { const h = homes().attached; return `White marks the walls they share: edges at least 3 m long and within 0.6 m. Joined into one building, the overlap jumps from ${pct(h.alone)} to ${pct(h.overlap)}.`; }, go() { go(homes().attached, { pitch: 55, bearing: 15, zoom: 19 }); later(() => act('isolate'), 1500); later(() => setMode('grouped'), 4600); spin(5000); }, end() { if (S.isolate) act('isolate'); } },
  { s: 12, t: () => `${S.meta.alone_flagged} flags become <span id="tour-n">${S.meta.alone_flagged}</span>`, p: () => { const { alone_flagged: a, grouped_flagged: g } = S.meta; return `Same data, ${((a - g) / a * 100).toFixed(1)}% fewer flags. That is less checking by hand. It is not a claim that the checker is ${((a - g) / a * 100).toFixed(0)}% more accurate.`; }, go() { select(null); openTab('results'); setMode('alone'); setFilter({ flag: true }); { const a = homes().attached; flyIds(S.homes.filter(h => classOf(h) === 'attached' && Math.hypot(h.c[0] - a.c[0], h.c[1] - a.c[1]) < 300).map(h => h.id), { pitch: 40, maxZoom: 17.6 }); } later(() => { setMode('grouped'); count($('#tour-n'), S.meta.alone_flagged, S.meta.grouped_flagged, 1800); }, 3600); later(() => map.flyTo({ ...HOME_VIEW(), padding: padding(), duration: calm() ? 0 : 2300 }), 9200); }, end() { clearFilters(); setMode('grouped'); } },
  { s: 11, t: 'Clearing the rest', p: () => { const k = S.homes.filter(h => ['exists', 'county', 'microsoft'].includes(h.says)).length; return `The scan suggests a fix for ${k} of the ${S.meta.grouped_flagged} left. An engineer checks the picture, accepts or overrides it, adds a note, and exports the list.`; }, go() { openTab('queue'); if (!phone()) left(true); go(S.homes.filter(h => mid(h) && h.code === 'shifted' && h.says === 'county' && h.units === 1 && h !== homes().shifted).sort((a, b) => a.overlap - b.overlap)[0] ?? homes().shifted, { pitch: 20, bearing: 0 }); later(() => ring('#right [data-s=county]'), 3600); later(() => ring('#note'), 5600); later(() => ring('#left [data-act=csv]'), 7600); }, end() { ring(); if (!phone()) left(false); } },
];
// Point at a button without pressing it.
function ring(sel) { document.querySelectorAll('.ring').forEach(e => e.classList.remove('ring')); if (sel) $(sel)?.classList.add('ring'); }
let hadPoints = false;
let i = -1, timers = [], t0 = 0, spent = 0, paused = false, raf = 0, token = 0;
// Timers that wait while the demo is paused.
function later(fn, ms) { timers.push({ fn, at: ms }); }
export const running = () => i >= 0;

export function start() { hadPoints = layers.points; closeCompare(); stopMeasure(); clearFilters(); setMode('grouped'); if (S.dim !== '3d') act('3d'); if (S.base !== 'satellite') act('satellite'); document.body.classList.add('touring'); left(false); $('#tour').hidden = false; play(0); $('#tour [data-t=pause]')?.focus(); }
export function exit() { if (i < 0) return; STEPS[i].end?.(); setMode('grouped'); i = -1; timers = []; cancelAnimationFrame(raf); orbit(false); $('#tour').hidden = true; document.body.classList.remove('touring'); $('#b-tour').focus(); }
function play(n) {
  if (i >= 0) STEPS[i].end?.(); orbit(false); timers = []; i = n; spent = 0; paused = false; t0 = performance.now(); draw(); STEPS[i].go(); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
}
function tick(now) {
  if (i < 0) return; if (!paused) spent += now - t0; t0 = now;
  for (const x of timers.filter(x => x.at <= spent)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
  const total = STEPS[i].s * 1000, bar = document.querySelectorAll('#tour .steps i')[i]; bar?.style.setProperty('--p', Math.min(100, spent / total * 100) + '%');
  if (spent >= total) { if (i < STEPS.length - 1) return play(i + 1); if (!paused) { paused = true; draw(true); } }
  raf = requestAnimationFrame(tick);
}
function draw(over) {
  const s = STEPS[i], b = (k, ic, l) => `<button class="ib" data-t="${k}" aria-label="${l}" title="${l}">${icon(ic)}</button>`, focus = document.activeElement?.dataset?.t;
  $('#tour').innerHTML = `<div aria-live="polite"><h2>${typeof s.t === 'function' ? s.t() : s.t}</h2><p>${s.p()}</p></div><div class="row"><div class="steps">${STEPS.map((x, n) => `<button data-go="${n}" aria-label="Step ${n + 1} of ${STEPS.length}" ${n === i ? 'aria-current="step"' : ''}><i style="--p:${n < i || over ? 100 : 0}%"></i></button>`).join('')}</div>${b('back', 'back', 'Previous step')}${over ? '' : b('pause', paused ? 'play' : 'pause', paused ? 'Play' : 'Pause')}${b('skip', 'skip', 'Next step')}${b('replay', 'replay', 'Start again')}${b('exit', 'x', 'Leave the demo')}</div>`;
  if (over) { const n = $('#tour-n'); if (n) n.textContent = S.meta.grouped_flagged; }
  if (focus) $(`#tour [data-t=${focus}]`)?.focus();
}
export function init() {
  $('#b-tour').innerHTML = icon('play', 16) + 'Start demo'; $('#b-tour').setAttribute('aria-label', 'Start demo'); $('#b-tour').onclick = () => running() ? exit() : start();
  $('#tour').addEventListener('click', e => {
    const { t, go } = e.target.closest('button')?.dataset ?? {};
    if (go) play(+go); if (t === 'exit') exit(); if (t === 'replay') play(0); if (t === 'skip') i < STEPS.length - 1 ? play(i + 1) : exit(); if (t === 'back') play(Math.max(0, i - 1));
    if (t === 'pause') { paused = !paused; if (paused) { orbit(false); map.stop(); } const p = $('#tour [data-t=pause]'); p.innerHTML = icon(paused ? 'play' : 'pause'); p.setAttribute('aria-label', paused ? 'Play' : 'Pause'); p.title = p.getAttribute('aria-label'); }
  });
  $('#tour').addEventListener('keydown', e => { if (e.key === 'ArrowRight' && i < STEPS.length - 1) { e.stopPropagation(); play(i + 1); } if (e.key === 'ArrowLeft' && i > 0) { e.stopPropagation(); play(i - 1); } });
  on('tour-exit', exit);
}
export { STEPS };
