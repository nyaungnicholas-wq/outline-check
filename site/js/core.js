// Shared state, data loading and the plain-language text for each result.
export const S = {
  homes: [], groups: [], ms: [], meta: null, extra: [],
  mode: 'grouped',          // 'grouped' judges attached units together, 'alone' judges each outline by itself
  selected: null, filters: {}, theme: 'dark', dim: '3d', base: 'satellite', photo: '2026', isolate: false,
};
const listeners = {};
export const on = (name, fn) => (listeners[name] ??= []).push(fn);
export const emit = (name, data) => (listeners[name] ?? []).forEach(fn => fn(data));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const phone = () => matchMedia('(max-width: 760px)').matches;
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const num = n => n.toLocaleString('en-US');
export const pct = v => (v >= .495 && v < .5 ? 49 : Math.round(v * 100)) + '%';   // never round a failing share up to the pass line
export const m = v => `${v < 10 ? v.toFixed(1) : num(Math.round(v))} m`;
export const mft = v => `${m(v)} <span class="alt">${num(Math.round(v / .3048))} ft</span>`;
export const area = v => `${num(Math.round(v))} m² <span class="alt">${num(Math.round(v * 10.7639))} sq ft</span>`;
export const day = iso => new Date(iso + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// ---------- position: the same formula check.py uses ----------
export const lon = x => S.meta.box[0] + x / S.meta.kx;
export const lat = y => S.meta.box[1] + y / S.meta.ky;
export const ll = p => [lon(p[0]), lat(p[1])];
export const toXY = (lng, la) => [(lng - S.meta.box[0]) * S.meta.kx, (la - S.meta.box[1]) * S.meta.ky];
const pairs = flat => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push([flat[i] / 100, flat[i + 1] / 100]); return out; };
export const closed = ring => { const r = ring.map(ll); r.push(r[0]); return r; };
export const bounds = ids => {
  let a = [180, 90, -180, -90];
  for (const id of ids) for (const p of S.homes[id].ring) { const [x, y] = ll(p); a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; }
  return [[a[0], a[1]], [a[2], a[3]]];
};
export function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export async function load() {
  const d = await (await fetch('data/homes.json')).json();
  S.meta = d.meta; S.groups = d.groups; S.roofs = d.roofs;
  // The file stores two decimals, so a share of 0.4997 arrives as 0.50. Keep it under the line it failed.
  S.homes = d.homes.map(h => ({ ...h, ring: pairs(h.ring), overlap: !h.ok && h.code !== 'missing' ? Math.min(h.overlap, .499) : h.overlap }));
  S.ms = d.ms.map(pairs);
  // Small or edge buildings: drawn for context, never counted.
  S.extra = d.other.map(o => { const ring = pairs(o.ring); return { ...o, ring, c: [0, 1].map(k => ring.reduce((s, p) => s + p[k], 0) / ring.length), part: {}, extra: true }; });
  S.clusterOf = {}; S.meta.clusters.forEach((c, i) => c.homes.forEach(h => S.clusterOf[h] = i));
}

// ---------- results ----------
export const CLASS = {
  match: { label: 'Outlines pass', short: 'Pass', icon: 'check' },
  attached: { label: 'Attached homes, pass as one building', short: 'Attached, pass', icon: 'link' },
  conflict: { label: 'Outlines disagree', short: 'Disagree', icon: 'alert' },
  missing: { label: 'Missing from Microsoft', short: 'Missing', icon: 'missing' },
};
export const classOf = h => ({ match: 'match', attached: 'attached', missing: 'missing' })[h.code] ?? 'conflict';
export const flagged = (h, mode = S.mode) => mode === 'alone' ? h.alone < S.meta.rules.good : !h.ok;
// What the map paints: in 'alone' mode attached homes lose their grouping and show as conflicts.
export const paint = h => {
  if (S.mode === 'grouped') return classOf(h);
  if (h.code === 'missing') return 'missing';
  return h.alone < S.meta.rules.good ? 'conflict' : 'match';
};
// The overlap the current method uses. Every statistic, chart and filter reads this and paint().
export const share = h => S.mode === 'alone' ? h.alone : h.overlap;
export const why = h => ({
  match: `The county and Microsoft outlines share ${pct(h.overlap)} of their combined area. The pass line is 50%.`,
  attached: `The county draws this building as ${h.units} connected outlines. Judged together, they share ${pct(h.overlap)} with Microsoft's.${h.alone < .5 ? ` Alone, this one shares only ${pct(h.alone)} and would be flagged. Unit dividing lines are not checked.` : ''}`,
  missing: 'The county has an outline here. Microsoft has none, so there is nothing to cross-check.',
  shifted: `The outlines share only ${pct(h.overlap)}. Their centers sit about ${h.shift} m apart.`,
  size: `Microsoft's outline is ${h.size.toFixed(1)} times the county's area, so they share only ${pct(h.overlap)}.`,
  joined: `Microsoft draws this building and a neighbor as one shape, ${h.size.toFixed(1)} times the county's area.`,
})[h.code];
// The 2018 laser scan as a third witness. It never changes the checker's result.
export const SAYS = {
  exists: { short: 'Roof found by the scan', fix: 'Use the county outline after a photo check', text: h => `The laser scan shows a roof over ${pct(h.filled)} of the county outline, so a building stood here in July 2018.`, pick: 'county' },
  county: { short: 'Scan favors county', fix: 'Use the county outline', text: h => `The scanned roof fits the county outline ${pct(h.cfit)} and Microsoft's ${pct(h.mfit)}.`, pick: 'county' },
  microsoft: { short: 'Scan favors Microsoft', fix: 'Use the Microsoft outline', text: h => `The scanned roof fits Microsoft's outline ${pct(h.mfit)} and the county's ${pct(h.cfit)}.`, pick: 'microsoft' },
  split: { short: 'Same roofs, split differently', fix: 'Check if the buildings are separate', text: h => `Taken together, both sources cover the same scanned roofs: county ${pct(h.cfit)}, Microsoft ${pct(h.mfit)}. They only disagree on whether this is one building or several.`, pick: null },
  unclear: { short: 'Scan is unclear', fix: 'Check the photo by eye', text: h => h.mfit === null ? `The laser scan shows a roof over only ${pct(h.filled)} of the county outline.` : `The scanned roof fits both outlines about equally: county ${pct(h.cfit)}, Microsoft ${pct(h.mfit)}.`, pick: null },
  noroof: { short: 'No roof in 2018 scan', fix: 'Get a newer scan', text: h => `The laser scan shows a roof over only ${pct(h.filled)} of this outline. It may have been built after July 2018.`, pick: null },
};

// ---------- filters ----------
export function passes(h) {
  const f = S.filters;
  if (f.flag !== undefined && flagged(h) !== f.flag) return false;
  if (f.cls && !f.cls.includes(paint(h))) return false;
  if (f.says && h.says !== f.says) return false;
  if (f.zone && h.fhsz !== f.zone) return false;
  if (f.cluster !== undefined && S.clusterOf[h.id] !== f.cluster) return false;
  if (f.overlap && (h.code === 'missing' || !(share(h) >= f.overlap[0] && share(h) < f.overlap[1]))) return false;
  if (f.lacks && !f.lacks.ids.has(h.id)) return false;
  if (f.review && (S.review[h.id]?.status ?? 'open') !== f.review) return false;
  return true;
}
export function setFilter(patch) {
  S.filters = { ...S.filters, ...patch };
  for (const k in S.filters) if (S.filters[k] === undefined || S.filters[k] === null) delete S.filters[k];
  emit('filter');
}
export const clearFilters = () => { S.filters = {}; emit('filter'); };
export const shown = () => S.homes.filter(passes);

// ---------- review notes, kept only in this browser ----------
const KEY = 'outline-check-review';
try { S.review = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { S.review = {}; }
export const STATUS = { open: 'Open', county: 'Use county', microsoft: 'Use Microsoft', field: 'Needs a visit' };
export function setReview(id, patch) {
  const next = { status: 'open', note: '', ...S.review[id], ...patch };
  if (next.status === 'open' && !next.note && !next.flag) delete S.review[id]; else S.review[id] = next;
  try { localStorage.setItem(KEY, JSON.stringify(S.review)); } catch { emit('toast', 'This browser blocked saving. Notes will be lost when you close the page.'); }
  emit('review', id);
}
export const queue = () => S.homes.filter(h => !h.ok || S.review[h.id]?.flag);
export const isOpen = h => (S.review[h.id]?.status ?? 'open') === 'open';

export const setMode = mode => { if (mode !== S.mode) { S.mode = mode; if (mode === 'alone' && S.filters.cls?.[0] === 'attached') delete S.filters.cls; emit('mode'); emit('filter'); } };
export const select = (id, opts = {}) => { S.selected = id; if (id === null) S.isolate = false; emit('select', opts); };
