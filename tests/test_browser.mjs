// Opens the real site in a browser and uses it. Run: node tests/test_browser.mjs [screenshot folder]
// Needs the local server running and the "playwright" package (set PLAYWRIGHT to its folder if it is elsewhere).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const URL = process.env.SITE ?? 'http://localhost:8493/', OUT = process.argv[2] ?? 'tests/shots', only = process.argv[3]; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const ok = (v, text) => { if (!v) throw Error(text); };
const eq = (a, b, text) => ok(JSON.stringify(a) === JSON.stringify(b), `${text}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

async function open({ size = [1440, 900], hash = '', phone = false, block } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage(), errors = []; p.errors = errors;
  p.on('pageerror', e => errors.push('page: ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !(block && /net::|Failed to load|ERR_/.test(m.text()))) errors.push(m.text() + ' ' + (m.location().url ?? '')); });
  if (block) await p.route(block, r => r.abort());
  await p.goto(URL + hash); await p.waitForFunction(() => window.app && document.querySelector('#loading.gone'), null, { timeout: 25000 });
  p.shot = n => p.screenshot({ path: `${OUT}/${n}.png` }); p.app = (f, a) => p.evaluate(f, a); p.still = () => p.waitForFunction(() => !app.map.isMoving(), null, { timeout: 9000 });
  return p;
}
const T = {
  async controls() {
    const p = await open(), n = s => p.locator(s), txt = s => p.locator(s).innerText();
    eq(await txt('#big'), '350', 'grouped count'); await n('[data-mode=alone]').click(); await p.waitForFunction(() => document.querySelector('#big').textContent === '523'); await n('[data-mode=grouped]').click();
    // The breakdown must add up to the headline in both methods, and each row must filter to its own number.
    for (const [mode, want] of [['alone', { match: 1328, conflict: 248, missing: 275 }], ['grouped', { match: 1325, attached: 176, conflict: 75, missing: 275 }]]) {
      await n(`[data-mode=${mode}]`).click(); const seen = {}; for (const b of await n('.rows button[data-cls]').all()) { const k = await b.getAttribute('data-cls'); seen[k] = +(await b.locator('.n').innerText()).replace(',', ''); }
      eq(seen, want, mode + ' breakdown'); eq(seen.conflict + seen.missing, mode === 'alone' ? 523 : 350, mode + ' adds up to the headline');
      for (const k of Object.keys(want)) { await n(`.rows [data-cls=${k}]`).click(); eq(await p.app(async () => (await import('/js/core.js')).shown().length), want[k], `${mode} filter ${k}`); await n(`.rows [data-cls=${k}]`).click(); }
      const bars = await p.app(() => [...document.querySelectorAll('[data-bin]')].slice(0, 10).reduce((s, b) => s + +b.getAttribute('aria-label').match(/: (\d+)/)[1], 0)); eq(bars, want.conflict, mode + ' chart below the pass line');
    }
    // Every statistic filters the map to exactly the number it shows.
    const rows = await p.locator('.rows button[data-cls], .rows button[data-says], .rows button[data-zone], .rows button[data-cluster], .rows button[data-lacks]:not([disabled])').count(); let checked = 0;
    for (let i = 0; i < rows; i++) {
      const b = p.locator('.rows button[data-cls], .rows button[data-says], .rows button[data-zone], .rows button[data-cluster], .rows button[data-lacks]:not([disabled])').nth(i), num = +(await b.locator('.n').innerText()).replace(',', ''), lacks = await b.getAttribute('data-lacks');
      await b.click(); const got = await p.app(async () => (await import('/js/core.js')).shown().length), off = await p.app(() => app.S.homes.filter(h => !app.map.getFeatureState({ source: 'homes', id: h.id }).off).length);
      eq(got, lacks ? 1851 - num : num, 'filter row ' + i); eq(off, got, 'homes lit on the map, row ' + i); await b.click(); checked++;
    }
    for (const i of [6, 12, 19]) { const b = n(`[data-bin="${i}"]`), want = +(await b.getAttribute('aria-label')).match(/: (\d+)/)[1]; await b.click(); eq(await p.app(async () => (await import('/js/core.js')).shown().length), want, 'overlap bar ' + i); await b.click(); }
    await n('[data-act=flagged]').click(); ok(/350 homes/.test(await txt('#chips')), 'filter chip'); await n('#chips button').first().click(); eq(await txt('#chips'), '', 'chip removes filter');
    // Views and map buttons.
    await n('[data-b="2d"]').click(); await p.still(); ok(await p.app(() => app.map.getPitch() < 1 && !app.map.getTerrain()), '2D is flat'); await n('[data-b="3d"]').click(); await p.still(); ok(await p.app(() => app.map.getPitch() > 40 && !!app.map.getTerrain()), '3D has terrain');
    await n('[data-b=map]').click(); await p.waitForTimeout(900); await p.shot('map-style'); eq(await p.app(() => app.map.getLayoutProperty('photo2026', 'visibility')), 'none', 'map view hides photo'); await n('[data-b=satellite]').click();
    const z = await p.app(() => app.map.getZoom()); await n('[data-n=in]').click(); await p.still(); ok(await p.app(z => app.map.getZoom() > z + .5, z), 'zoom in'); await n('[data-n=out]').click(); await p.still(); await n('[data-n=north]').click(); await p.still(); ok(await p.app(() => Math.abs(app.map.getBearing()) < 1), 'north'); await n('[data-n=home]').click(); await p.still();
    await n('[data-n=full]').click(); await p.waitForTimeout(300); ok(await p.app(() => !!document.fullscreenElement), 'full screen'); await n('[data-n=full]').click();
    // Layers: each switch changes the map.
    await n('[data-tab=layers]').click(); for (const y of ['2021', 'naip', '2026']) { await n(`[data-photo="${y}"]`).click(); await p.waitForTimeout(1600); eq(await p.app(() => app.S.photo), y, 'photo year'); }
    for (const k of ['fhsz', 'fires', 'buildings', 'roofs', 'points', 'county', 'microsoft', 'diff', 'walls']) { const b = n(`[data-layer=${k}]`), was = await b.isChecked(); await b.click(); eq(await p.app(k => app.M.layers[k], k), !was, 'layer ' + k); if (k === 'fires') { await p.waitForTimeout(1200); await p.shot('fire-layers'); } await n(`[data-layer=${k}]`).click(); }
    // Search.
    await n('#q').fill('Home 985'); await n('#q').press('Enter'); await n('#home-name').waitFor(); eq(await txt('#home-name'), 'Home 985', 'number search'); await n('#q').fill('99999'); await n('#q').press('Enter');
    await n('#q').fill('5000'); await n('#q').press('Enter'); ok(/0 to 1,850/.test(await txt('#found')), 'bad number is explained'); await n('#q').fill('Eucalyptus Avenue'); await n('#q').press('Enter'); await p.waitForFunction(() => !/Searching/.test(document.querySelector('#found').textContent), null, { timeout: 11000 }); await p.waitForTimeout(400);
    const said = await p.app(() => document.querySelector('#found').textContent + document.querySelector('#toast').textContent); await p.still(); 
    // Keyboard.
    await n('#map canvas').first().focus(); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); eq(await p.app(() => app.S.selected), null, 'Escape closes the home'); await p.keyboard.press('n'); ok(await p.app(() => app.S.selected !== null && !app.S.homes[app.S.selected].ok), 'N opens an open home'); await p.keyboard.press('g'); eq(await p.app(() => app.S.mode), 'alone', 'G'); await p.keyboard.press('g'); await p.keyboard.press('2'); eq(await p.app(() => app.S.dim), '2d', '2'); await p.keyboard.press('3'); await p.keyboard.press('b'); eq(await p.app(() => app.S.base), 'map', 'B'); await p.keyboard.press('b'); await n('#b-keys').click(); ok(await n('#keys').isVisible(), 'shortcut list'); await p.keyboard.press('Escape');
    return [p, `${checked} statistics match the map; street search said "${said.slice(0, 60)}"`];
  },
  async homes() {
    const p = await open(); let n = 0; const H = await p.app(() => app.S.homes.map(h => ({ id: h.id, code: h.code, ok: h.ok, overlap: h.overlap, area: h.area, says: h.says, units: h.units })));
    const pick = (c, k) => { const a = H.filter(h => h.code === c); return Array.from({ length: Math.min(k, a.length) }, (_, i) => a[Math.floor((i + .5) * a.length / Math.min(k, a.length))]); };
    const list = [...pick('match', 5), ...pick('attached', 5), ...pick('shifted', 5), ...pick('missing', 5), ...pick('joined', 2), ...pick('size', 2)];
    for (const h of list) {
      await p.app(async id => (await import('/js/core.js')).select(id, { duration: 1 }), h.id); await p.waitForTimeout(420);
      const t = await p.locator('#right').innerText(), word = { match: 'Outlines pass', attached: 'Attached homes', missing: 'Missing from Microsoft' }[h.code] ?? 'Outlines disagree';
      ok(t.includes('Home ' + h.id) && t.includes(word), `home ${h.id} heading`); ok(!/undefined|NaN|null|Infinity/.test(t), `home ${h.id} has a broken value`); ok(t.includes(h.area.toLocaleString('en-US') + ' m²'), `home ${h.id} area`); ok(h.ok || /Suggested fix/.test(t), `home ${h.id} fix`);
      const c = await p.app(id => { const h = app.S.homes[id], q = app.map.getCenter(); return Math.hypot((q.lng - app.S.meta.box[0]) * app.S.meta.kx - h.c[0], (q.lat - app.S.meta.box[1]) * app.S.meta.ky - h.c[1]); }, h.id); ok(c < 3, `home ${h.id} is centered, off by ${c}`);
      if (n % 4 === 0) { await p.waitForTimeout(1500); await p.shot(`home-${h.code}-${h.id}`); } n++;
    }
    return [p, `${n} homes`];
  },
  async tools() {
    const p = await open({ hash: '#home=437' }), n = s => p.locator(s); await p.still(); await p.waitForTimeout(1200);
    await n('[data-b=isolate]').click(); await p.waitForTimeout(900); ok(await p.app(() => app.S.isolate), 'isolate'); await p.shot('isolate'); await n('[data-b=isolate]').click(); const b0 = await p.app(() => app.map.getBearing()); await n('[data-b=orbit]').click(); await p.waitForTimeout(1500); ok(await p.app(b => Math.abs(app.map.getBearing() - b) > 6, b0), 'orbit turns'); await n('[data-b=orbit]').click();
    await n('[data-m=alone]').click(); ok(/Flagged when judged alone/.test(await n('#right').innerText()), 'judged alone'); await n('[data-m=grouped]').click();
    // Review: decide, note, flag, reload, export.
    await n('[data-s=county]').click(); eq(await n('[data-s=county]').getAttribute('aria-pressed'), 'true', 'decision'); await n('#note').fill('=SUM(1) "check" <b>'); await p.waitForTimeout(600); await n('[data-a=flag]').click(); await p.reload(); await p.waitForFunction(() => window.app && document.querySelector('#home-name')); eq(await n('#note').inputValue(), '=SUM(1) "check" <b>', 'note survives reload'); eq(await n('[data-s=county]').getAttribute('aria-pressed'), 'true', 'decision survives reload');
    await n('[data-tab=queue]').click(); const [dl] = await Promise.all([p.waitForEvent('download'), n('[data-act=csv]').click()]); const { readFileSync } = await import('node:fs'); const csv = readFileSync(await dl.path(), 'utf8').split('\r\n'); eq(csv.length, 352, 'export rows (350 flagged, 1 added, 1 header)'); ok(csv.some(l => l.includes(`"'=SUM(1) ""check"" <b>"`)), 'export makes formulas safe');
    await n('[data-show=done]').click(); await n('[data-show=all]').click(); await n('[data-act=more]').click(); eq(await n('.q button').count(), 120, 'show more');
    // Measure a known distance: two corners of a home.
    await p.app(async () => { const { select } = await import('/js/core.js'); select(null); app.map.jumpTo({ center: [-117.75, 33.988], zoom: 19, pitch: 0, bearing: 0 }); }); await p.waitForTimeout(700); await n('[data-b=measure]').click();
    const want = await p.app(() => { const a = app.map.unproject([600, 400]), b = app.map.unproject([800, 400]), c = app.map.unproject([800, 560]), k = app.S.meta; const d = (p, q) => Math.hypot((p.lng - q.lng) * k.kx, (p.lat - q.lat) * k.ky); return [d(a, b), d(a, b) * d(b, c) / 2]; });
    for (const q of [[600, 400], [800, 400], [800, 560]]) { await p.mouse.click(...q); await p.waitForTimeout(380); } await n('[data-x=close]').click(); const said = await n('#banner').innerText(), A = +said.match(/([\d,]+) m²/)[1].replace(',', ''); ok(Math.abs(A - want[1]) / want[1] < .06, `area ${A} vs ${want[1]}`); await p.shot('measure'); await n('[data-x=clear]').click(); await n('[data-x=done]').click();
    // Compare slider, all three views, by mouse and keyboard.
    await n('[data-b=compare]').click(); await p.waitForTimeout(1800); for (const v of ['photos', 'judge', 'outlines']) { await n(`[data-v=${v}]`).click(); await p.waitForTimeout(700); await p.shot('compare-' + v); } const x = +await n('#handle').getAttribute('aria-valuenow'); const box = await n('#handle').boundingBox(); await p.mouse.move(box.x + 22, box.y + 700); await p.mouse.down(); await p.mouse.move(box.x - 180, box.y + 700); await p.mouse.up(); ok(+await n('#handle').getAttribute('aria-valuenow') < x - 8, 'drag'); await n('#handle').focus(); const y = +await n('#handle').getAttribute('aria-valuenow'); await p.keyboard.press('ArrowRight'); eq(+await n('#handle').getAttribute('aria-valuenow'), y + 2, 'arrow key'); await n('[data-x=uncompare]').click(); await p.still(); eq(await p.app(() => app.S.dim), '3d', 'back to 3D');
    // Clicking a building on the map selects the one under the cursor.
    await p.app(() => app.map.jumpTo({ center: [-117.7560, 33.9880], zoom: 18, pitch: 0, bearing: 0 })); await p.waitForTimeout(900); const t = await p.app(() => { const h = app.S.homes.filter(h => h.area > 120).map(h => [h.id, app.map.project([app.S.meta.box[0] + h.c[0] / app.S.meta.kx, app.S.meta.box[1] + h.c[1] / app.S.meta.ky])]).find(([, q]) => q.x > 600 && q.x < 1000 && q.y > 250 && q.y < 600); return h && [h[0], h[1].x, h[1].y]; }); await p.mouse.click(t[1], t[2]); await p.waitForTimeout(300); eq(await p.app(() => app.S.selected), t[0], 'click selects'); 
    return [p, 'measured ' + A + ' m²'];
  },
  async demo() {
    const p = await open(), t0 = Date.now(), n = s => p.locator(s), seen = []; await n('#b-tour').click();
    await n('[data-t=pause]').click(); const w = await p.app(() => document.querySelector('#tour .steps i').style.getPropertyValue('--p')); await p.waitForTimeout(900); eq(await p.app(() => document.querySelector('#tour .steps i').style.getPropertyValue('--p')), w, 'pause holds'); await n('[data-t=pause]').click();
    const total = await p.app(() => app.tour.STEPS.reduce((s, x) => s + x.s, 0)); eq(total, 90, 'demo length');
    for (let i = 0; i < 8; i++) { await p.waitForFunction(i => document.querySelectorAll('#tour [data-go]')[i]?.getAttribute('aria-current') === 'step', i, { timeout: 5000 }); await p.waitForTimeout(i === 5 ? 4300 : 3300); seen.push(await n('#tour h2').innerText()); await p.shot('demo-' + (i + 1)); if (i === 0) await n('[data-t=skip]').click(); else if (i < 7) await n('#tour [data-go]').nth(i + 1).click(); }
    ok(/523 flags become/.test(seen[6]), 'headline keeps the before number'); await n('#tour [data-go]').nth(4).click(); await p.waitForTimeout(600); eq(await p.app(() => app.S.mode), 'alone', 'step 5 mode'); await n('[data-t=exit]').click(); eq(await p.app(() => app.S.mode), 'grouped', 'leaving at step 5 restores grouping'); await n('#b-tour').click();
    await n('[data-t=back]').click(); await n('[data-t=replay]').click(); await n('[data-t=exit]').click(); ok(!await n('#tour').isVisible(), 'exit'); await n('[data-act=demo]').click().catch(() => {});  if (!await n('#tour').isVisible()) await n('#b-tour').click(); await n('#tour [data-go]').nth(7).click(); await p.waitForFunction(() => document.querySelector('#tour .end'), null, { timeout: 25000 }); await p.waitForTimeout(2500); await p.shot('demo-end'); const end = await n('#tour').innerText(); ok(/1,851/.test(end) && /33\.1%/.test(end) && /329 of 350/.test(end), 'closing summary'); await n('#tour [data-t=exit]').click(); eq(await p.app(() => [app.S.mode, app.S.isolate, Object.keys(app.S.filters).length]), ['grouped', false, 0], 'demo cleans up'); return [p, seen.join(' / ')];
  },
  async phone() {
    const p = await open({ size: [390, 844], phone: true }), n = s => p.locator(s); await p.waitForTimeout(700); await p.shot('phone-1'); ok(await n('#intro').isVisible() && /33\.1% fewer/.test(await n('#intro').innerText()), 'phone introduction'); await n('#intro .ib').click(); ok(!await n('#intro').isVisible(), 'introduction closes'); ok(await p.app(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    await n('#b-left').click(); await p.waitForTimeout(500); await p.shot('phone-2'); await n('#b-left').click(); await p.app(async () => (await import('/js/core.js')).select(985)); await p.still(); await p.waitForTimeout(900); await p.shot('phone-3'); ok(await n('[data-s=county]').isVisible(), 'actions on phone'); await n('[data-a=close]').click(); await p.waitForTimeout(300); await n('[data-b=compare]').click(); await p.waitForTimeout(1600); await p.shot('phone-compare'); await n('[data-x=uncompare]').click(); await n('#b-tour').click(); await p.waitForTimeout(2500); await p.shot('phone-demo'); return [p, ''];
  },
  async light() { const p = await open({ hash: '#home=985' }); await p.locator('#b-theme').click(); await p.waitForTimeout(3500); await p.shot('light'); eq(await p.app(() => document.documentElement.dataset.theme), 'light', 'theme'); ok(await p.app(() => !!app.map.getLayer('scan')), 'scan layer after theme change'); ok(!await p.app(() => app.scanLayer.sunk()), 'roofs sit on the ground after theme change'); await p.locator('[data-b=map]').click(); await p.waitForTimeout(1500); await p.shot('light-map'); return [p, '']; },
  async roofless() { const p = await open({ block: /roofs\.bin/, hash: '#home=985' }); await p.still(); await p.waitForTimeout(1200); ok(await p.app(() => app.map.queryRenderedFeatures({ layers: ['home-3d'] }).some(f => f.properties.id === 985)), 'plain box stays when roofs fail'); await p.app(() => app.map.jumpTo({ zoom: 18 })); await p.keyboard.press('m'); for (const q of [[600, 400], [800, 400], [800, 560]]) { await p.mouse.click(...q); await p.waitForTimeout(380); } await p.locator('[data-x=close]').click(); await p.locator('#b-theme').click(); await p.waitForTimeout(2500); ok(await p.app(() => app.map.queryRenderedFeatures({ layers: ['tool-fill'] }).length > 0), 'measured shape survives a theme change'); await p.locator('[data-x=done]').click(); await p.waitForTimeout(500); eq(await p.app(() => app.map.querySourceFeatures('tool').length), 0, 'shape removed'); await p.locator('[data-a=next]').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300); eq(await p.app(() => document.activeElement.dataset.a), 'next', 'focus stays on Next'); p.errors.length = 0; return [p, '']; },
  async outage() { const p = await open({ block: /sbcounty\.gov|amazonaws|openfreemap|nationalmap|weather\.gov|nominatim/ }); await p.waitForTimeout(3500); eq(await p.app(() => app.S.photo), 'naip', 'falls back to the saved photo'); await p.app(async () => (await import('/js/core.js')).select(262)); await p.still(); await p.waitForTimeout(1500); await p.locator('[data-bit=wx] summary').click(); await p.waitForTimeout(600); ok(/did not answer/.test(await p.locator('#wx').innerText()), 'weather says so'); await p.locator('#q').fill('Moon Dust Drive'); await p.locator('#q').press('Enter'); await p.waitForTimeout(700); ok(/not responding/.test(await p.locator('#found').innerText()), 'search says so'); await p.shot('outage'); p.errors.length = 0; return [p, 'site still works with every outside server blocked']; },
};
const names = Object.keys(T).filter(k => !only || only.split(',').includes(k)); let bad = 0;
await Promise.all(names.map(async k => { const t = Date.now(); try { const [p, note] = await T[k](); if (p.errors.length) throw Error('console: ' + [...new Set(p.errors)].slice(0, 4).join(' | ')); console.log('PASS', k, ((Date.now() - t) / 1000).toFixed(0) + 's', note); } catch (e) { bad++; console.log('FAIL', k, String(e.message).slice(0, 700)); } }));
await browser.close(); console.log(bad ? `BROWSER TESTS FAILED: ${bad}` : 'BROWSER TESTS OK'); process.exit(bad ? 1 : 0);
