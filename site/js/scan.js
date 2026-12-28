// Draws the scanned roofs and scan points inside the map's own 3D scene.
import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { S, lon, lat, paint, passes } from './core.js';
import { COLOR } from './map.js';

const VS = `#version 300 es
uniform mat4 M; uniform float size; in vec3 p; in vec3 n; in vec2 uv; in vec4 c; out vec3 vn; out vec2 vuv; out vec4 vc;
void main(){ gl_Position = M * vec4(p,1.); gl_PointSize = size; vn=n; vuv=uv; vc=c; }`;
const FS = `#version 300 es
precision mediump float; uniform sampler2D photo; uniform float mode; uniform float hasPhoto; in vec3 vn; in vec2 vuv; in vec4 vc; out vec4 o;
void main(){
  if(mode>.5){ vec2 d=gl_PointCoord-.5; if(dot(d,d)>.25) discard; o=vec4(vc.rgb,1.); return; }
  float sun=.62+.38*max(dot(normalize(vn),normalize(vec3(-.45,.35,.8))),0.);
  vec3 base=vc.rgb; if(vc.a>.5&&hasPhoto>.5) base=mix(texture(photo,vuv).rgb*1.06,vc.rgb,.0);
  if(vc.a>.2&&vc.a<.5) base=mix(texture(photo,vuv).rgb,vc.rgb,.55);
  o=vec4(base*sun,1.);
}`;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
let map, gl, prog, loc, tex, hasPhoto = 0, bin, origin, roofBuf, roofN = 0, ptBuf, ptN = 0, ptOrigin, current = [], center = [0, 0], builtAt = 0, ptAt = [0, 0], ptGround = 0;

export const scanLayer = {
  id: 'scan', type: 'custom', renderingMode: '3d', enabled: true,
  onAdd(m, g) {
    map = m; gl = g; prog = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    loc = { M: 0, size: 0, mode: 0, photo: 0, hasPhoto: 0 }; for (const k in loc) loc[k] = gl.getUniformLocation(prog, k);
    for (const k of ['p', 'n', 'uv', 'c']) loc[k + 'A'] = gl.getAttribLocation(prog, k);
    roofBuf = gl.createBuffer(); ptBuf = gl.createBuffer(); tex = gl.createTexture(); roofN = ptN = 0; hasPhoto = 0;
  },
  onRemove() { for (const b of [roofBuf, ptBuf]) gl.deleteBuffer(b); gl.deleteTexture(tex); gl.deleteProgram(prog); roofN = ptN = 0; },
  render(g, args) {
    if (!this.enabled || (!roofN && !ptN)) return;
    gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc.photo, 0); gl.uniform1f(loc.hasPhoto, hasPhoto);
    const go = (buf, n, o, mode, kind) => {
      if (!n) return;
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      [['pA', 3, 0], ['nA', 3, 12], ['uvA', 2, 24], ['cA', 4, 32]].forEach(([k, size, off]) => { if (loc[k] < 0) return; gl.enableVertexAttribArray(loc[k]); gl.vertexAttribPointer(loc[k], size, gl.FLOAT, false, 48, off); gl.vertexAttribDivisor(loc[k], 0); });
      gl.uniformMatrix4fv(loc.M, false, matrix(args.defaultProjectionData.mainMatrix, o)); gl.uniform1f(loc.mode, mode);
      gl.uniform1f(loc.size, Math.max(2, 2 ** (map.getZoom() - 18.6) * 3.2) * devicePixelRatio);
      gl.drawArrays(kind, 0, n);
    };
    go(roofBuf, roofN, origin, 0, gl.TRIANGLES); go(ptBuf, ptN, ptOrigin, 1, gl.POINTS);
    gl.enable(gl.BLEND);
  },
  tint() { if (map && current.length) buildRoofs(map, current, center); },
  // True when the ground under the roofs has moved since they were built.
  sunk() { return (roofN > 0 || ptN > 0) && Math.abs(ground(...(roofN ? center : ptAt)) - (roofN ? builtAt : ptGround)) > .25; },
  photo() { if (map && current.length) loadPhoto(); },
};

// Column-major: projection * translate(origin) * scale(metres to map units, north up).
function matrix(P, o) {
  const s = o.meterInMercatorCoordinateUnits(), out = new Float32Array(16);
  for (let r = 0; r < 4; r++) {
    out[r] = P[r] * s; out[4 + r] = -P[4 + r] * s; out[8 + r] = P[8 + r] * s;
    out[12 + r] = P[r] * o.x + P[4 + r] * o.y + P[8 + r] * o.z + P[12 + r];
  }
  return out;
}
const ground = (x, y) => map.queryTerrainElevation([lon(x), lat(y)]) ?? 0;
const roofFile = () => bin ??= fetch('data/roofs.bin').then(r => { if (!r.ok) throw Error('roofs.bin ' + r.status); return r.arrayBuffer(); }).then(b => { const need = Math.max(...Object.values(S.roofs).map(r => r[0] + r[3] * r[4])); if (b.byteLength < need) throw Error('roofs.bin is incomplete'); return new Uint8Array(b); }).catch(e => { bin = null; throw e; });

export async function buildRoofs(m, homes, at) {
  map = m; current = homes; center = at;
  if (!homes.length) { roofN = 0; map.triggerRepaint(); return true; }
  let bytes; try { bytes = await roofFile(); } catch { roofN = 0; current = []; return false; }
  const z0 = builtAt = ground(...at); origin = maplibregl.MercatorCoordinate.fromLngLat([lon(at[0]), lat(at[1])], z0);
  const v = [], c = COLOR[S.theme], [ox, oy] = at, R = 200;
  const put = (x, y, z, n, col, a) => v.push(x - ox, y - oy, z - z0, ...n, (x - ox + R) / (2 * R), (oy + R - y) / (2 * R), ...col, a);
  const face = (p, col, a) => {
    for (let i = 1; i < p.length - 1; i++) {
      const [A, B, C] = [p[0], p[i], p[i + 1]], u = B.map((k, j) => k - A[j]), w = C.map((k, j) => k - A[j]);
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; if (a > .2 && n[2] < 0) n = n.map(k => -k);
      for (const q of [A, B, C]) put(...q, n, col, a);
    }
  };
  for (const h of homes) {
    const [off, c0, r0, w, hh] = S.roofs[h.id], base = ground(...h.c), off2 = !h.extra && !passes(h);
    const col = hex(off2 ? c.off : h.extra ? '#8b9296' : c[paint(h)]).map((k, i) => off2 ? k : k * .72 + [.85, .82, .78][i] * .28);
    const cell = (i, j) => bytes[off + Math.max(0, Math.min(hh - 1, j)) * w + Math.max(0, Math.min(w - 1, i))];
    // Height at any point: average of the measured cells around it.
    const height = (x, y) => {
      const fx = (x + 40) * 2 - c0 - .5, fy = (y + 40) * 2 - r0 - .5, i = Math.floor(fx), j = Math.floor(fy); let s = 0, t = 0;
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const q = cell(i + a, j + b), k = (a ? fx - i : 1 - fx + i) * (b ? fy - j : 1 - fy + j) + 1e-4; if (q) { s += q * k; t += k; } }
      if (!t) for (let r = 2; r < 6 && !t; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const q = cell(i + a, j + b); if (q) { s += q; t++; } }
      return base + (t ? s / t / 10 : h.part.typical ?? h.h);
    };
    const xs = h.ring.map(p => p[0]), ys = h.ring.map(p => p[1]), step = 1;
    for (let x = Math.floor(Math.min(...xs)); x < Math.max(...xs); x += step) for (let y = Math.floor(Math.min(...ys)); y < Math.max(...ys); y += step) {
      const piece = clip(h.ring, x, y, x + step, y + step);
      if (piece.length > 2) face(piece.map(p => [...p, height(...p)]), off2 ? col : [.62, .59, .55], off2 ? .3 : 1);
    }
    h.ring.forEach((p, i) => {
      const q = h.ring[(i + 1) % h.ring.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])));
      for (let k = 0; k < n; k++) {
        const a = [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n], b = [p[0] + (q[0] - p[0]) * (k + 1) / n, p[1] + (q[1] - p[1]) * (k + 1) / n];
        face([[...a, base - 1.5], [...b, base - 1.5], [...b, height(...b)], [...a, height(...a)]], col, .1);
      }
    });
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, roofBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); roofN = v.length / 12;
  loadPhoto(); map.triggerRepaint(); return true;
}

// Keep the part of an outline inside one square.
function clip(ring, x0, y0, x1, y1) {
  for (const [ax, lim, s] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], ia = (a[ax] - lim) * s >= 0, ib = (b[ax] - lim) * s >= 0;
      if (ia !== ib) { const t = (lim - a[ax]) / (b[ax] - a[ax]); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
      if (ib) out.push(b);
    }
    ring = out; if (ring.length < 3) return [];
  }
  return ring;
}

// Paint the current aerial photo onto the scanned roofs.
let photoKey = '';
async function loadPhoto() {
  if (S.base !== 'satellite') { hasPhoto = 0; photoKey = ''; map.triggerRepaint(); return; }
  const key = S.photo + center.map(Math.round).join(); if (key === photoKey && hasPhoto) return;
  photoKey = key; const size = 2048, R = 200, c = document.createElement('canvas'); c.width = c.height = size;
  const t = c.getContext('2d'), k = size / (2 * R);
  const image = src => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = src; });
  // The saved 2024 photo goes down first, so a missing county tile never leaves a hole.
  try { const i = await image('data/naip2024.jpg'), q = i.width / (S.meta.w + 80), [cx, cy] = center; t.drawImage(i, (cx + 40 - R) * q, (S.meta.h + 40 - cy - R) * q, 2 * R * q, 2 * R * q, 0, 0, size, size); if (key !== photoKey) return; upload(c); } catch { }
  if (S.photo !== 'naip') {
    const n = 2 ** 20, tx = x => (lon(x) + 180) / 360 * n, ty = y => (1 - Math.asinh(Math.tan(lat(y) * Math.PI / 180)) / Math.PI) / 2 * n;
    const [cx, cy] = center, x0 = tx(cx - R), x1 = tx(cx + R), y0 = ty(cy + R), y1 = ty(cy - R), jobs = [];
    for (let x = Math.floor(x0); x <= x1; x++) for (let y = Math.floor(y0); y <= y1; y++)
      jobs.push(image(`https://maps.sbcounty.gov/img/rest/services/y${S.photo}_Cache/ImageServer/tile/20/${y}/${x}`).then(i => {
        const a = (x - x0) / (x1 - x0) * size, b = (y - y0) / (y1 - y0) * size, w = size / (x1 - x0), hh = size / (y1 - y0); t.drawImage(i, a, b, w + 1, hh + 1); }).catch(() => {}));
    await Promise.all(jobs);
  }
  if (key !== photoKey) return;
  upload(c);
}
function upload(c) {
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  hasPhoto = 1; map.triggerRepaint();
}

// ---------- scan points ----------
const cells = {}; let ptKey = '';
const cell = k => cells[k] ??= fetch(`data/points/${k}.bin`).then(r => r.ok ? r.arrayBuffer() : new ArrayBuffer(0)).then(b => new Uint16Array(b)).catch(() => { delete cells[k]; return new Uint16Array(0); });
export async function loadPoints(m, h, alone) {
  map = m; const key = h ? h.id + '/' + alone : ''; if (key === ptKey && ptN && Math.abs(ground(...ptAt) - ptGround) < .25) return; ptKey = key;
  if (!h) { ptN = 0; map.triggerRepaint(); return; }
  const [cx, cy] = h.c, R = alone ? 24 : 55, keys = [];
  for (let a = Math.floor((cx - R) / 100); a <= (cx + R) / 100; a++) for (let b = Math.floor((cy - R) / 100); b <= (cy + R) / 100; b++) if (a >= 0 && b >= 0) keys.push([a, b]);
  const data = await Promise.all(keys.map(k => cell(k.join('_')))); if (key !== ptKey) return;
  // Terrain height on a coarse grid, so thousands of points do not each query the map.
  const n = 12, st = 2 * R / n, z0 = ground(cx, cy), g = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) g.push(ground(cx - R + i * st, cy - R + j * st));
  const at = (x, y) => { const u = Math.min(n - .001, Math.max(0, (x - cx + R) / st)), w = Math.min(n - .001, Math.max(0, (y - cy + R) / st)), i = u | 0, j = w | 0, a = u - i, b = w - j, q = (p, r) => g[p * (n + 1) + r]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
  const v = [], KIND = [[.62, .55, .46], [.98, .93, .82], [.36, .78, .42], [.62, .68, .74]];
  data.forEach((d, i) => { for (let j = 0; j < d.length; j += 4) {
    const x = keys[i][0] * 100 + d[j] / 100, y = keys[i][1] * 100 + d[j + 1] / 100; if (Math.hypot(x - cx, y - cy) > R) continue;
    const t = d[j + 2] / 100, c = KIND[d[j + 3]], f = d[j + 3] === 1 ? .6 + Math.min(.4, t / 20) : d[j + 3] === 2 ? .65 + Math.min(.35, t / 25) : 1;
    v.push(x - cx, y - cy, at(x, y) - z0 + t + .15, 0, 0, 1, 0, 0, c[0] * f, c[1] * f, c[2] * f, 1);
  } });
  ptAt = [cx, cy]; ptGround = z0; ptOrigin = maplibregl.MercatorCoordinate.fromLngLat([lon(cx), lat(cy)], z0);
  gl.bindBuffer(gl.ARRAY_BUFFER, ptBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); ptN = v.length / 12; map.triggerRepaint();
}
