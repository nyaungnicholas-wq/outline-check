// Right panel: everything known about one home, and where each fact came from.
import { S, $, on, emit, num, pct, m, mft, area, day, CLASS, classOf, SAYS, STATUS, why, setReview, setMode, select, isOpen, flagged, esc } from './core.js';
import { icon } from './icons.js';
import { nextOpen } from './panel.js';

const src = { pub: 'Published by the source', calc: 'Measured here from public data', est: 'Estimate, read with care', none: 'Not available' };
const dot = k => `<span class="src ${k}" title="${src[k]}"><span class="sr">${src[k]}</span></span>`;
const line = (k, v, s) => `<div><dt>${k}</dt><dd>${v}${dot(s)}</dd></div>`;
const none = 'Not available';
const compass = d => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(d / 45) % 8];
const pitch = deg => `${deg.toFixed(0)}° <span class="alt">about ${Math.round(Math.tan(deg * Math.PI / 180) * 12)} in 12</span>`;
const zone = z => z === 'NonWildland' ? 'Outside mapped zones' : z;
let openBits = new Set(['size']);

export const readiness = h => [
  [h.ok, 'Outline passes the 50% overlap check', h.ok ? `The two sources share ${pct(h.overlap)}. This finds gross errors. It does not prove wall positions.` : SAYS[h.says].pick ? `Needs a decision. ${SAYS[h.says].fix}.` : `Needs a decision. ${SAYS[h.says].fix}.`],
  [h.part.top !== undefined && Math.abs(h.h - h.part.top) <= .5, 'County and scan heights within 0.5 m', h.part.top === undefined ? 'The scan has too few roof points here.' : `County ${m(h.h)}, scan ${m(h.part.top)}. The county does not say how it measured, so these may not be independent.`],
  [h.part.slope !== undefined, 'Roof shape measured', h.part.slope === undefined ? 'Too few flat roof patches to measure a slope.' : `${h.part.patches} roof patches, ${h.part.density} laser points per m².`],
  [h.photo.county2026 >= .99, '2026 photo available', `Taken ${day(S.meta.dates.county_photo)}. Not compared with the outline automatically, so look for changes.`],
  [false, 'Recent laser scan', `This one was flown ${day(S.meta.dates.scan)}. Later building work is not in it.`],
  [!h.edge, 'All neighbors known', h.edge ? 'Close to the edge of the sample, so nearby buildings may be missing.' : 'All county outlines within 100 ft are in the sample.'],
  [false, 'Wind at the house', `The nearest official station is ${h.wx.km} km away.`],
  [false, 'Building materials and fuels', 'Roof material, vents, siding, windows, decks, fences and plant types are not in any source used here.'],
];

export function draw(first) {
  const el = $('#right'); if (S.selected === null) { el.hidden = true; document.body.classList.remove('right-open'); return; }
  const h = S.homes[S.selected], g = S.groups[h.g], c = classOf(h), r = S.review[h.id] ?? { status: 'open' }, p = h.part, says = h.says && SAYS[h.says], z = h.zones, fire = S.meta.fires[h.fire.n];
  const alone = S.mode === 'alone' && h.units > 1, bad = flagged(h), ready = readiness(h), near = neighbors(h);
  const bit = (id, title, body) => `<details data-bit="${id}" ${openBits.has(id) ? 'open' : ''}><summary>${title}${icon('down', 17)}</summary><div>${body}</div></details>`;
  const y = first ? 0 : $('.scroll', el)?.scrollTop ?? 0;
  const f = el.contains(document.activeElement) && document.activeElement.dataset, back = f && (f.a ? `[data-a=${f.a}]` : f.s ? `[data-s=${f.s}]` : f.m ? `[data-m=${f.m}]` : f.h ? '#home-name' : null);
  el.innerHTML = `<div class="head"><h2 tabindex="-1" id="home-name">Home ${h.id}</h2><button class="ib" data-a="prev" aria-label="Previous home">${icon('left')}</button><button class="ib" data-a="next" aria-label="Next home">${icon('right')}</button><button class="ib" data-a="close" aria-label="Close">${icon('x')}</button></div>
  <div class="scroll"><p class="verdict c-${alone ? bad ? 'conflict' : 'match' : c}">${icon(alone ? bad ? 'alert' : 'check' : CLASS[c].icon, 21)}${alone ? bad ? 'Flagged when judged alone' : 'Passes even alone' : CLASS[c].label}</p>
  <p class="sub">${alone ? `This outline shares ${pct(h.alone)} with Microsoft's, but it is one of ${h.units} connected outlines. Microsoft drew the whole building.` : why(h)}</p>
  ${h.units > 1 ? `<div class="seg" style="margin-top:12px" role="group" aria-label="How to judge this home"><button data-m="alone" aria-pressed="${S.mode === 'alone'}">Alone: ${pct(h.alone)}</button><button data-m="grouped" aria-pressed="${S.mode !== 'alone'}">Whole building: ${pct(h.overlap)}</button></div>` : ''}
  <div class="witness"><b>${says ? says.short : Math.abs(h.cfit - h.mfit) >= S.meta.rules.fit_gap ? `Passes, but the scan favors ${h.cfit > h.mfit ? 'the county' : 'Microsoft'}` : 'Scan fits both about equally'}</b><p class="sub">${says ? says.text(h) : `The scanned roof fits the county outline ${pct(h.cfit)} and Microsoft's ${pct(h.mfit)}.`}</p>
    <div class="fits"><span><i class="sw c-county"></i>${h.mfit === null ? 'Roof inside county outline' : 'County'}</span><span class="track c-county"><i style="width:${h.cfit * 100}%"></i></span><span>${pct(h.cfit)}</span>${h.mfit === null ? `<span><i class="sw c-ms"></i>Microsoft</span><span class="sub">No outline</span><span></span>` : `<span><i class="sw c-ms"></i>Microsoft</span><span class="track c-ms"><i style="width:${h.mfit * 100}%"></i></span><span>${pct(h.mfit)}</span>`}</div></div>
  <h2>${h.ok ? 'Your review' : `Suggested fix: ${says.fix[0].toLowerCase()}${says.fix.slice(1)}`}</h2>
  <div class="act" style="margin-top:0">${[['county', 'Use county'], ...(h.mfit === null ? [] : [['microsoft', 'Use Microsoft']]), ['field', 'Needs a visit']].map(([k, t]) => `<button data-s="${k}" aria-pressed="${r.status === k}" class="">${r.status === k ? icon('check', 16) : ''}${t}</button>`).join('')}<button data-a="flag" aria-pressed="${!!r.flag}">${icon('flag', 16)}${r.flag ? 'Flagged' : 'Flag'}</button></div>
  <label class="sr" for="note">Note about home ${h.id}</label><textarea id="note" maxlength="500" placeholder="Add a note">${esc(r.note ?? '')}</textarea>
  <div class="act" style="margin-top:6px"><button data-a="nextopen">Next open home${icon('right', 16)}</button></div>
  ${bit('size', 'Size and shape', `<dl>${line('Footprint', area(h.area), 'calc')}${line('Perimeter', mft(h.perim), 'calc')}${line('Height, county', mft(h.h), 'pub')}${line('Height, laser scan', p.top === undefined ? none : mft(p.top), p.top === undefined ? 'none' : 'calc')}${line('Roof edge height', p.eave === undefined ? none : mft(p.eave), p.eave === undefined ? 'none' : 'est')}${line('Typical roof slope', p.slope === undefined ? none : pitch(p.slope), p.slope === undefined ? 'none' : 'calc')}${line('Connected outlines', g.parts, 'calc')}${line('Shared wall length', g.walls.length ? mft(g.walls.reduce((s, [a, b, c, d]) => s + Math.hypot(c - a, d - b), 0)) : 'None', 'calc')}</dl>`)}
  ${bit('fire', 'Fire surroundings', `<dl>${line('State fire hazard zone', zone(h.fhsz) + (h.fhsz_mixed ? ' <span class="alt">part of it is in another zone</span>' : ''), 'pub')}${line('Nearest building', h.gap === null ? 'None in the sample' : h.gap < .1 ? 'Touching' : mft(h.gap), h.edge ? 'est' : 'calc')}${line('Buildings within 100 ft', h.n30, h.edge ? 'est' : 'calc')}${line('Nearest tree, 2018', h.tree === null ? 'None within 100 ft' : h.tree < 1.5 ? 'At or near the wall' : mft(h.tree), 'est')}${line('Ground slope', `${h.ground}°${h.ground >= 2 ? `, down to the ${compass(h.faces_down)}` : ''}`, 'calc')}${line('Closest past wildfire', `${esc(fire.name === 'Unnamed' || fire.name === 'Unknown' ? 'Unnamed' : fire.name)}, ${fire.year} <span class="alt">${mft(h.fire.m)}</span>`, 'pub')}</dl>
    <h2>Green cover around the building, May 2024</h2><div class="zones">${[['z0', '0 to 5 ft'], ['z1', '5 to 30 ft'], ['z2', '30 to 100 ft']].map(([k, t]) => `<div><span>${t}</span><span class="track"><i style="width:${z[k].green * 100}%"></i></span><span>${pct(z[k].green)}</span></div>`).join('')}</div><p class="sub" style="margin-top:8px">Living green plants only. Dry grass, mulch and dead brush are not counted, and shadows can hide plants. The 0 to 5 ft value is rough. This is not a risk score.</p>`)}
  ${bit('ready', 'What a simulation still needs', `<ul class="ready">${ready.map(([ok, t, d]) => `<li><span class="${ok ? 'ok' : 'no'}">${icon(ok ? 'check' : 'alert', 18)}</span><div>${t}<p>${d}</p></div></li>`).join('')}</ul><p class="sub">No home here is ready to simulate from public data alone. The scan age, wind and materials gaps apply to every home.</p>`)}
  ${bit('wx', 'Weather at the nearest station', `<div id="wx" class="sub">Loading the latest reading from ${esc(S.meta.stations[h.wx.id].name)}.</div>`)}
  ${bit('near', 'Compared with neighbors', near)}
  ${bit('how', 'How each number is worked out', HOW)}
  <div class="key">${['pub', 'calc', 'est', 'none'].map(k => `<span>${dot(k)}${src[k]}</span>`).join('')}</div></div>`;
  el.hidden = false; document.body.classList.add('right-open');
  if (first) { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }
  if (back) $(back, el)?.focus({ preventScroll: true });
  $('.scroll', el).scrollTop = y; if (openBits.has('wx')) weather(h);
}

function neighbors(h) {
  const five = S.homes.filter(o => o.g !== h.g).map(o => [Math.hypot(o.c[0] - h.c[0], o.c[1] - h.c[1]), o]).sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]);
  const cell = (f, o) => { const v = f(o); return v === undefined || v === null ? 'None' : v; };
  return `<table><thead><tr><th scope="col">Home</th><th scope="col">Area</th><th scope="col">Height</th><th scope="col">Overlap</th></tr></thead><tbody>${[h, ...five].map(o => `<tr><th scope="row">${o === h ? `<b>${o.id}</b>` : `<button data-h="${o.id}">${o.id}</button>`}</th><td>${num(o.area)} m²</td><td>${cell(x => x.part.top?.toFixed(1), o)} m</td><td>${o.code === 'missing' ? 'Missing' : pct(o.overlap)}</td></tr>`).join('')}</tbody></table>`;
}

const HOW = `<ul class="how">
<li><b>Overlap.</b> Area covered by both outlines divided by area covered by either one. 50% or more passes. Drawn at 4 pixels per metre.</li>
<li><b>Shared walls.</b> Two outlines are one building when at least 3 m of their edges run within 0.6 m of each other.</li>
<li><b>Scan fit.</b> The same overlap sum, but against laser points more than 2 m above ground that are not green in the infrared photo. One outline must win by 10 points or the scan is unclear.</li>
<li><b>Heights.</b> County heights come with the county outlines. Scan height is the 98th percentile of laser points on the roof, above the ground around the building.</li>
<li><b>Roof slope.</b> A flat plane is fitted to each 2 m patch of roof. The middle value is shown.</li>
<li><b>Green cover.</b> Share of each ring with an infrared greenness (NDVI) of 0.10 or more in the 2024 government photo. Other buildings are left out.</li>
<li><b>Nearest tree.</b> At least 4 m² of green cover taller than 2 m in the 2018 scan, starting 1 m or more outside any outline. Branches over the roof are not measured.</li>
<li><b>Fire zone.</b> The state zone at the center of the home.</li>
<li><b>Lining up the maps.</b> The scan and government photo use a US survey system (NAD83) that sits 1.29 m east and 0.39 m south of the outlines' system (WGS84) here. Both are shifted to match. After that, Microsoft's outlines still sit about 0.5 to 0.75 m south of the scan. That is left as is, because fixing it would clear only 10 to 14 flags.</li></ul>`;

const wxCache = {};
async function weather(h) {
  const id = h.wx.id, el = $('#wx'); if (!el) return;
  try {
    let d = wxCache[id]?.at > Date.now() - 6e5 ? wxCache[id].d : null;
    if (!d) { d = await fetch(`https://api.weather.gov/stations/${id}/observations/latest`, { signal: AbortSignal.timeout(9000) }).then(r => { if (!r.ok) throw 0; return r.json(); }); if (!d?.properties?.timestamp) throw 0; wxCache[id] = { d, at: Date.now() }; }
    const w = d.properties, v = (q, f) => q?.value === null || q?.value === undefined ? null : f(q.value), t = $('#wx'); if (!t || S.selected !== h.id) return;
    const rows = [['Temperature', v(w.temperature, x => `${Math.round(x * 9 / 5 + 32)}°F`)], ['Humidity', v(w.relativeHumidity, x => Math.round(x) + '%')], ['Wind', v(w.windSpeed, x => `${Math.round(x / 1.609)} mph`)], ['Wind from', v(w.windDirection, x => compass(x))], ['Gusts', v(w.windGust, x => `${Math.round(x / 1.609)} mph`)]];
    t.className = ''; t.innerHTML = `<p class="sub">${esc(S.meta.stations[id].name)}, ${h.wx.km} km away, at ${new Date(w.timestamp).toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' })}.</p><dl>${rows.map(([k, x]) => line(k, x ?? 'Not reported', x === null ? 'none' : 'pub')).join('')}</dl>`;
  } catch { const t = $('#wx'); if (t) t.textContent = 'The National Weather Service did not answer. Nothing is shown rather than a guess.'; }
}

export function init() {
  const el = $('#right');
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, id = S.selected, n = S.homes.length;
    if (d.a === 'close') select(null);
    else if (d.a === 'prev') select((id + n - 1) % n);
    else if (d.a === 'next') select((id + 1) % n);
    else if (d.a === 'nextopen') nextOpen();
    else if (d.a === 'flag') setReview(id, { flag: !S.review[id]?.flag });
    else if (d.s) { const same = S.review[id]?.status === d.s; setReview(id, { status: same ? 'open' : d.s }); emit('toast', same ? `Home ${id} is open again.` : `Home ${id}: ${STATUS[d.s].toLowerCase()}.`); }
    else if (d.m) setMode(d.m);
    else if (d.h) select(+d.h);
  });
  el.addEventListener('input', e => { if (e.target.id === 'note') { clearTimeout(el.t); const id = S.selected, v = e.target.value; el.t = setTimeout(() => setReview(id, { note: v }), 400); } });
  el.addEventListener('toggle', e => { const k = e.target.dataset?.bit; if (!k) return; e.target.open ? openBits.add(k) : openBits.delete(k); if (k === 'wx' && e.target.open) weather(S.homes[S.selected]); }, true);
  on('select', () => draw(true)); on('mode', () => draw()); on('review', id => { if (id === S.selected && document.activeElement?.id !== 'note') draw(); });
}
