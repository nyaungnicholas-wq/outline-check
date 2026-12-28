// The map: imagery, terrain, buildings, outlines, camera moves.
import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { S, on, emit, $, lon, lat, closed, paint, passes, flagged, calm, phone, bounds, toXY, inside } from './core.js';
import { scanLayer, buildRoofs, loadPoints } from './scan.js';

maplibregl.setWorkerUrl(new URL('../vendor/maplibre-gl-worker.mjs', import.meta.url).href);

export const COLOR = {
  dark: { match: '#93a39b', attached: '#1fa392', conflict: '#d98a1a', missing: '#ee5564', off: '#3a4044', land: '#16191c', road: '#33393e', water: '#1b2a33', text: '#c9d0d4', halo: '#101214' },
  light: { match: '#7d8c85', attached: '#008a7c', conflict: '#b07a00', missing: '#d0243f', off: '#5b6468', land: '#eceeef', road: '#ffffff', water: '#cfdde4', text: '#3b4449', halo: '#ffffff' },
};
export const ZONE = { 'Very High': '#5b2fb0', High: '#9b74e6', Moderate: '#dccbff' };
export const SOURCE = { county: '#ffd23f', microsoft: '#46d0ff' };
const county = y => `https://maps.sbcounty.gov/img/rest/services/y${y}_Cache/ImageServer/tile/{z}/{y}/{x}`;
const NEAR = [-117.80, 33.945, -117.70, 34.035];
export let map;
export const layers = { buildings: true, county: true, microsoft: true, diff: true, walls: true, roofs: true, points: false, fhsz: false, fires: false };

const byStatus = (c, off = c.off) => ['case', ['boolean', ['feature-state', 'off'], false], off,
  ['match', ['get', 'paint'], 'attached', c.attached, 'conflict', c.conflict, 'missing', c.missing, c.match]];
const fc = features => ({ type: 'FeatureCollection', features });
const poly = (ring, properties, id) => ({ type: 'Feature', id, properties, geometry: { type: 'Polygon', coordinates: [closed(ring)] } });
export const homeFeatures = () => fc(S.homes.map(h => poly(h.ring, { id: h.id, g: h.g, h: h.part.typical ?? h.h, paint: paint(h) }, h.id)));

export function style({ plain = false } = {}) {
  const c = COLOR[S.theme], img = (tiles, extra) => ({ type: 'raster', tiles, tileSize: 256, bounds: NEAR, maxzoom: 20, ...extra });
  const { box } = S.meta, pad = 40, dx = pad / S.meta.kx, dy = pad / S.meta.ky;
  const [w, s, e, n] = [box[0] - dx, box[1] - dy, box[2] + dx, box[3] + dy];
  const vis = b => ({ visibility: b ? 'visible' : 'none' }), sat = S.base === 'satellite';
  return {
    version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky: S.theme === 'dark' ? { 'sky-color': '#1a2530', 'horizon-color': '#4b5a64', 'fog-color': '#3a464e', 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .85 }
      : { 'sky-color': '#9cc3e0', 'horizon-color': '#e9f0f4', 'fog-color': '#dfe7ec', 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .85 },
    light: { anchor: 'map', position: [1.3, 210, 40], intensity: .35, color: '#ffffff' },
    sources: {
      usgs: { type: 'raster', tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16, attribution: 'USGS' },
      naip: { type: 'image', url: new URL('../data/naip2024.jpg', import.meta.url).href, coordinates: [[w, n], [e, n], [e, s], [w, s]] },
      photo2026: img([county(2026)], { attribution: 'Photos: San Bernardino County' }),
      photo2021: img([county(2021)], { attribution: 'Photos: San Bernardino County' }),
      osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © OpenMapTiles, © OpenStreetMap contributors' },
      ...(plain ? {} : { dem: { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Terrain: Mapzen, USGS' } }),
      homes: { type: 'geojson', data: homeFeatures(), attribution: 'Outlines: San Bernardino County, Microsoft' },
      extra: { type: 'geojson', data: fc(S.extra.map(o => poly(o.ring, { h: o.h, id: o.id }))) },
      ms: { type: 'geojson', data: fc(S.ms.map((r, i) => poly(r, { i }))) },
      walls: { type: 'geojson', data: fc([]) }, tool: { type: 'geojson', data: fc([]) },
      fhsz: { type: 'geojson', data: new URL('../data/fhsz.json', import.meta.url).href, attribution: 'Fire zones: CAL FIRE' },
      fires: { type: 'geojson', data: new URL('../data/fires.json', import.meta.url).href, attribution: 'Fire history: NIFC' },
      box: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]], [box[0], box[1]]] } } },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      { id: 'usgs', type: 'raster', source: 'usgs', layout: vis(sat), paint: { 'raster-saturation': -.15 } },
      { id: 'naip', type: 'raster', source: 'naip', layout: vis(sat) },
      ...['2021', '2026'].map(y => ({ id: 'photo' + y, type: 'raster', source: 'photo' + y, layout: vis(sat && S.photo === y), paint: { 'raster-fade-duration': 150 } })),
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', layout: vis(!sat), paint: { 'fill-color': c.water } },
      { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', layout: vis(!sat), paint: { 'fill-color': c.attached, 'fill-opacity': .1 } },
      { id: 'roads', type: 'line', source: 'osm', 'source-layer': 'transportation', layout: { ...vis(!sat), 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': c.road, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 2, .5], 19, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 34, ['path', 'track'], 3, 20]] } },
      { id: 'fhsz', type: 'fill', source: 'fhsz', layout: vis(layers.fhsz), paint: { 'fill-color': ['match', ['get', 'zone'], 'Very High', ZONE['Very High'], 'High', ZONE.High, ZONE.Moderate], 'fill-opacity': .42 } },
      { id: 'fires-case', type: 'line', source: 'fires', layout: vis(layers.fires), paint: { 'line-color': '#101214', 'line-width': 5.5, 'line-opacity': .7 } },
      { id: 'fires', type: 'line', source: 'fires', layout: vis(layers.fires), paint: { 'line-color': '#ffb199', 'line-width': 2.5 } },
      { id: 'fires-label', type: 'symbol', source: 'fires', layout: { ...vis(layers.fires), 'symbol-placement': 'line', 'text-field': ['concat', ['get', 'name'], ' ', ['get', 'year']], 'text-font': ['Noto Sans Regular'], 'text-size': 13 }, paint: { 'text-color': '#ffd9cc', 'text-halo-color': '#101214', 'text-halo-width': 1.5 } },
      { id: 'box', type: 'line', source: 'box', paint: { 'line-color': sat ? '#ffffff' : c.text, 'line-opacity': .55, 'line-width': 1.5, 'line-dasharray': [4, 3] } },
      { id: 'home-fill', type: 'fill', source: 'homes', paint: { 'fill-color': byStatus(c), 'fill-opacity': ['case', ['boolean', ['feature-state', 'off'], false], .12, ['boolean', ['feature-state', 'hover'], false], .75, .5] } },
      { id: 'home-line', type: 'line', source: 'homes', layout: vis(layers.county), paint: { 'line-color': byStatus(c), 'line-width': ['interpolate', ['linear'], ['zoom'], 14, .6, 17, 1.8, 20, 3] } },
      { id: 'county-line', type: 'line', source: 'homes', minzoom: 17, filter: ['==', ['get', 'id'], -1], paint: { 'line-color': SOURCE.county, 'line-width': 3.5 } },
      { id: 'ms-line', type: 'line', source: 'ms', minzoom: 16, layout: vis(layers.microsoft), paint: { 'line-color': SOURCE.microsoft, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, .8, 20, 3], 'line-opacity': .95 } },
      { id: 'ms-fill', type: 'fill', source: 'ms', filter: ['==', ['get', 'id'], -1], paint: { 'fill-color': SOURCE.microsoft, 'fill-opacity': .3 } },
      { id: 'streets', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 15, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 13 }, paint: { 'text-color': sat ? '#ffffff' : c.text, 'text-halo-color': sat ? '#101214' : c.halo, 'text-halo-width': 1.4 } },
      ...(plain ? [] : [
        { id: 'extra-3d', type: 'fill-extrusion', source: 'extra', layout: vis(false), paint: { 'fill-extrusion-color': '#8b9296', 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': .95 } },
        { id: 'home-3d', type: 'fill-extrusion', source: 'homes', layout: vis(false), paint: { 'fill-extrusion-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#ffffff', byStatus(c)], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': .95 } },
        { id: 'hit-3d', type: 'fill-extrusion', source: 'homes', layout: vis(false), paint: { 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0 } },
        { id: 'walls-3d', type: 'fill-extrusion', source: 'walls', paint: { 'fill-extrusion-color': '#ffffff', 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': .95 } },
      ]),
      { id: 'pick', type: 'line', source: 'homes', filter: ['==', ['get', 'id'], -1], paint: { 'line-color': '#ffffff', 'line-width': 4 } },
      { id: 'tool-fill', type: 'fill', source: 'tool', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#ffffff', 'fill-opacity': .22 } },
      { id: 'tool-line', type: 'line', source: 'tool', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-dasharray': [2, 1] } },
      { id: 'tool-dot', type: 'circle', source: 'tool', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': '#ffffff', 'circle-radius': 5, 'circle-stroke-color': '#101214', 'circle-stroke-width': 2 } },
    ],
  };
}

export const HOME_VIEW = () => {
  const { box } = S.meta;
  return S.dim === '3d' ? { center: [(box[0] + box[2]) / 2 - .0016, (box[1] + box[3]) / 2 - .0012], zoom: phone() ? 14 : 15.1, pitch: phone() ? 40 : 55, bearing: phone() ? 0 : -18, ...(phone() ? { center: [box[0] + (box[2] - box[0]) * .4, (box[1] + box[3]) / 2] } : {}) }
    : { center: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], zoom: phone() ? 13.9 : 14.9, pitch: 0, bearing: 0 };
};
export const padding = () => phone() ? { top: 60, bottom: document.body.classList.contains('touring') ? 210 : S.selected === null ? 80 : innerHeight * .5, left: 10, right: 10 }
  : { top: 70, bottom: 90, left: document.body.classList.contains('left-open') ? 350 : 20, right: S.selected === null ? 20 : 400 };

export async function start() {
  map = new maplibregl.Map({
    container: 'map', style: style(), ...HOME_VIEW(), maxPitch: 78, minZoom: 12.5, maxZoom: 21.5, attributionControl: false,
    maxBounds: [[-117.84, 33.92], [-117.66, 34.06]], canvasContextAttributes: { antialias: true, preserveDrawingBuffer: false }, padding: padding(),
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'imperial' }), 'bottom-left');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
  watchSources();
  // Start with the photo credits folded; the i button opens them.
  map.once('idle', () => { const a = $('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); });
  await new Promise(done => { map.once('style.load', done); });
  ready();
  map.on('moveend', () => roofsHere());
  map.on('idle', () => { if (scanLayer.sunk()) roofsHere(true); });   // terrain arrived or sharpened after the roofs were built
  map.on('rotate', () => emit('bearing', map.getBearing()));
  hover();
  on('filter', recolor); on('mode', () => { map.getSource('homes').setData(homeFeatures()); drawDiff(); });
  on('select', o => selected(o));
}

function ready() {
  map.addLayer(scanLayer, 'walls-3d');
  applyDim(false);
  recolor(); if (S.selected !== null) selected({ stay: true });
  emit('ready');
}

// Restyle for a theme, keeping the camera.
export function restyle() {
  roofIds = new Set();
  map.setStyle(style(), { diff: false });
  map.once('style.load', ready);
}

// If the sharp county photo cannot be reached, fall back to the copy stored with the site.
function watchSources() {
  const bad = {}, good = {};
  map.on('data', e => { if (e.sourceId && e.tile && e.dataType === 'source') good[e.sourceId] = true; });
  map.on('error', e => {
    const id = e.sourceId; if (!id) { console.error('map:', e.error?.message ?? e); return; }
    bad[id] = (bad[id] ?? 0) + 1;
    if (bad[id] !== 4 || good[id]) return;
    if (id.startsWith('photo')) { S.photo = 'naip'; setBase(); emit('toast', 'The county photo is not responding. Showing the 2024 government photo saved with this site.'); emit('photo'); }
    if (id === 'dem') { map.setTerrain(null); emit('toast', 'Terrain is not responding. Showing flat ground.'); }
    if (id === 'osm') emit('toast', 'Street names are not responding. Everything else still works.');
  });
}

export function recolor() {
  for (const h of S.homes) map.setFeatureState({ source: 'homes', id: h.id }, { off: !passes(h) });
  scanLayer.tint?.();
}

export function setBase() {
  const sat = S.base === 'satellite', set = (id, v) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  for (const id of ['usgs', 'naip']) set(id, sat);
  for (const y of ['2021', '2026']) set('photo' + y, sat && S.photo === y);
  for (const id of ['water', 'park', 'roads']) set(id, !sat);
  const c = COLOR[S.theme];
  map.setPaintProperty('streets', 'text-color', sat ? '#ffffff' : c.text); map.setPaintProperty('streets', 'text-halo-color', sat ? '#101214' : c.halo);
  scanLayer.photo?.();
}

// Undo what the comparison slider changed, without reloading the map.
export function resetPaint(mm = map) {
  const c = COLOR[S.theme], vis = (id, v) => mm.getLayer(id) && mm.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  mm.getSource('homes').setData(homeFeatures());
  mm.setPaintProperty('home-fill', 'fill-color', byStatus(c)); mm.setPaintProperty('home-line', 'line-color', byStatus(c));
  vis('home-fill', true); vis('home-line', layers.county); vis('ms-line', layers.microsoft); vis('county-line', true); vis('ms-fill', true);
  for (const y of ['2021', '2026']) vis('photo' + y, S.base === 'satellite' && S.photo === y);
}

export function applyDim(move = true) {
  const d3 = S.dim === '3d', set = (id, v) => map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  map.setTerrain(d3 ? { source: 'dem', exaggeration: 1 } : null);
  set('home-3d', d3 && layers.buildings); set('hit-3d', d3 && layers.buildings); set('extra-3d', d3 && layers.buildings); set('walls-3d', layers.walls && d3);
  map.setPaintProperty('home-line', 'line-opacity', 1);
  d3 ? map.dragRotate.enable() : map.dragRotate.disable(); d3 ? map.touchZoomRotate.enableRotation() : map.touchZoomRotate.disableRotation();
  scanLayer.enabled = d3;
  if (move) map.easeTo({ pitch: d3 ? 58 : 0, bearing: d3 ? map.getBearing() || -18 : 0, duration: calm() ? 0 : 900 });
  roofsHere(true);
}

export function setLayer(name, onoff) {
  layers[name] = onoff;
  const vis = (id, v) => map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  if (name === 'buildings') { vis('home-3d', onoff && S.dim === '3d'); vis('hit-3d', onoff && S.dim === '3d'); roofsHere(true); vis('extra-3d', onoff && S.dim === '3d'); }
  if (name === 'county') vis('home-line', onoff);
  if (name === 'microsoft') vis('ms-line', onoff);
  if (name === 'fhsz') vis('fhsz', onoff);
  if (name === 'fires') { vis('fires', onoff); vis('fires-case', onoff); vis('fires-label', onoff); }
  if (name === 'walls') vis('walls-3d', onoff && S.dim === '3d');
  if (name === 'diff') drawDiff();
  if (name === 'roofs') roofsHere(true);
  if (name === 'points') points();
  if (S.selected !== null && ['county', 'microsoft'].includes(name)) selected({ stay: true });
  emit('layers');
}

// ---------- roofs and scan points near the camera ----------
let roofIds = new Set(), busy = false;
async function roofsHere(force) {
  if (orbiting() && !force) return;   // the camera only turns, so nothing nearby changes
  if (busy) return;
  const want = S.dim === '3d' && layers.roofs && layers.buildings && map.getZoom() >= 16.6;
  busy = true;
  try {
    const at = S.selected !== null ? S.homes[S.selected].c : toXY(map.getCenter().lng, map.getCenter().lat);
    let list = !want ? [] : S.isolate && S.selected !== null ? S.groups[S.homes[S.selected].g].homes.map(i => S.homes[i])
      : S.homes.filter(h => Math.hypot(h.c[0] - at[0], h.c[1] - at[1]) < 170);
    if (want) list = [...list, ...S.extra.filter(o => S.isolate && S.selected !== null ? o.g === S.homes[S.selected].g : Math.hypot(o.c[0] - at[0], o.c[1] - at[1]) < 170)];
    list = list.filter(h => S.roofs[h.id]);
    const next = new Set(list.map(h => h.id));
    if (force || next.size !== roofIds.size || [...next].some(i => !roofIds.has(i))) {
      roofIds = await buildRoofs(map, list, at) ? next : new Set();   // if roofs fail, keep the plain boxes
    }
    filterBuildings();
  } finally { busy = false; }
  points();
}
function filterBuildings() {
  const g = S.selected === null ? null : S.homes[S.selected].g;
  const notRoof = ['!', ['in', ['get', 'id'], ['literal', [...roofIds]]]];
  map.setFilter('home-3d', S.isolate && g !== null ? ['all', ['==', ['get', 'g'], g], notRoof] : notRoof);
  map.setFilter('hit-3d', S.isolate && g !== null ? ['==', ['get', 'g'], g] : null);
  map.setFilter('extra-3d', S.isolate ? ['==', ['get', 'id'], -1] : notRoof);
  for (const id of ['home-fill', 'home-line']) map.setFilter(id, S.isolate && g !== null ? ['==', ['get', 'g'], g] : null);
}
const points = () => loadPoints(map, S.dim === '3d' && layers.points && S.selected !== null ? S.homes[S.selected] : null, S.isolate);

// ---------- hover and click ----------
function hover() {
  let last = null; const tip = $('#tip');
  const at = p => homeAt(p);
  map.on('mousemove', e => {
    if (document.body.dataset.tool === 'measure') { tip.hidden = true; return; }
    const id = at(e.point);
    if (id !== last) {
      if (last !== null) map.setFeatureState({ source: 'homes', id: last }, { hover: false });
      if (id !== null) map.setFeatureState({ source: 'homes', id }, { hover: true });
      last = id; map.getCanvas().style.cursor = id === null ? '' : 'pointer';
    }
    tip.hidden = id === null || matchMedia('(hover: none)').matches;
    if (id !== null) { emit('tip', id); tip.style.transform = `translate(${Math.min(e.point.x + 14, innerWidth - 240)}px, ${e.point.y + 14}px)`; }
  });
  map.getCanvas().addEventListener('mouseleave', () => { tip.hidden = true; });
  map.on('click', e => { if (document.body.dataset.tool === 'measure') return; const id = at(e.point); if (id !== null) emit('pick', id); });
}
export function homeAt(point) {
  const hit = map.queryRenderedFeatures(point, { layers: ['hit-3d', 'home-fill'].filter(l => map.getLayer(l)) })[0];
  return hit?.properties.id ?? null;
}

// ---------- selection ----------
export function selected({ stay = false, bearing, zoom, pitch, duration } = {}) {
  const h = S.selected === null ? null : S.homes[S.selected], none = ['==', ['get', 'id'], -1];
  const kept = h ? S.groups[h.g].ms : [];
  map.setFilter('pick', h ? ['==', ['get', 'id'], h.id] : none);
  map.setFilter('county-line', h && layers.county ? ['==', ['get', 'g'], h.g] : none);
  map.setFilter('ms-fill', h && layers.microsoft ? ['in', ['get', 'i'], ['literal', kept]] : none);
  map.getSource('walls').setData(wallShapes(h));
  drawDiff(); roofsHere(true);
  if (!h && phone() && !document.body.classList.contains('touring')) map.easeTo({ padding: padding(), duration: calm() ? 0 : 400 });
  if (h && !stay) flyHome(h, { bearing, zoom, pitch, duration });
}
export function flyHome(h, { bearing, zoom, pitch, duration = 2600 } = {}) {
  const [w, s] = [Math.max(...h.ring.map(p => p[0])) - Math.min(...h.ring.map(p => p[0])), Math.max(...h.ring.map(p => p[1])) - Math.min(...h.ring.map(p => p[1]))];
  const z = zoom ?? Math.min(20, 19.6 - Math.log2(Math.max(1, Math.max(w, s) / 22)) - (phone() ? .7 : 0));
  const d3 = S.dim === '3d', near = map.getCenter().distanceTo(maplibregl.LngLat.convert([lon(h.c[0]), lat(h.c[1])])) < 60;
  map.flyTo({ center: [lon(h.c[0]), lat(h.c[1])], zoom: z, pitch: d3 ? pitch ?? 58 : 0, bearing: d3 ? bearing ?? map.getBearing() : 0, padding: padding(), duration: calm() ? 0 : near ? 900 : duration, curve: 1.3, essential: true });
}
export const flyIds = (ids, o = {}) => { const b = bounds(ids); map.fitBounds(b, { padding: padding(), maxZoom: 18.3, pitch: S.dim === '3d' ? 50 : 0, bearing: S.dim === '3d' ? map.getBearing() : 0, duration: calm() ? 0 : 1800, ...o }); };

function wallShapes(h) {
  if (!h) return fc([]);
  const g = S.groups[h.g], t = .3;
  return fc(g.walls.map(([x1, y1, x2, y2]) => {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / l * t, ny = (x2 - x1) / l * t;
    return poly([[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]], { h: (h.part.top ?? h.h) + 1.1 });
  }));
}

// Areas covered by only one of the two outlines, drawn the way check.py measures them.
export function drawDiff() {
  for (const id of ['diff']) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
  if (S.selected === null || !layers.diff) return;
  const h = S.homes[S.selected], g = S.groups[h.g];
  const a = S.mode === 'alone' ? [h.ring] : [...g.homes.map(i => S.homes[i].ring), ...S.extra.filter(o => o.g === h.g).map(o => o.ring)], b = g.ms.map(i => S.ms[i]);
  const all = [...a, ...b].flat(), x0 = Math.min(...all.map(p => p[0])) - 1, x1 = Math.max(...all.map(p => p[0])) + 1, y0 = Math.min(...all.map(p => p[1])) - 1, y1 = Math.max(...all.map(p => p[1])) + 1;
  const k = Math.min(16, 1400 / Math.max(x1 - x0, y1 - y0)), W = Math.ceil((x1 - x0) * k), H = Math.ceil((y1 - y0) * k);
  const draw = (rings, color) => { const c = new OffscreenCanvas(W, H), t = c.getContext('2d'); t.fillStyle = color; for (const r of rings) { t.beginPath(); r.forEach(([x, y], i) => t[i ? 'lineTo' : 'moveTo']((x - x0) * k, (y1 - y) * k)); t.fill(); } return c; };
  const only = (p, q, color) => { const c = draw(p, color), t = c.getContext('2d'); t.globalCompositeOperation = 'destination-out'; t.drawImage(draw(q, '#000'), 0, 0); return c; };
  const c = document.createElement('canvas'); c.width = W; c.height = H; const t = c.getContext('2d');
  t.globalAlpha = .72; t.drawImage(only(a, b, SOURCE.county), 0, 0); t.drawImage(only(b, a, SOURCE.microsoft), 0, 0);
  map.addSource('diff', { type: 'image', url: c.toDataURL(), coordinates: [[lon(x0), lat(y1)], [lon(x1), lat(y1)], [lon(x1), lat(y0)], [lon(x0), lat(y0)]] });
  map.addLayer({ id: 'diff', type: 'raster', source: 'diff', paint: { 'raster-fade-duration': 0 } }, 'county-line');
}

// ---------- orbit ----------
let spin = 0;
export function orbit(onoff, speed = 11) {
  cancelAnimationFrame(spin); spin = 0; document.body.classList.toggle('orbiting', onoff);
  if (!onoff) { emit('orbit', false); return; }
  let t = performance.now();
  const step = now => { map.setBearing(map.getBearing() + (now - t) / 1000 * speed); t = now; spin = requestAnimationFrame(step); };
  spin = requestAnimationFrame(step); emit('orbit', true);
}
export const orbiting = () => spin !== 0;
export const findHome = (lng, la) => {
  const p = toXY(lng, la); let best = null, d = 1e9;
  for (const h of S.homes) { if (inside(p, h.ring)) return { h, d: 0 }; const q = Math.hypot(h.c[0] - p[0], h.c[1] - p[1]); if (q < d) { d = q; best = h; } }
  return { h: best, d };
};
export { maplibregl, flagged };
