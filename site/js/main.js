import { S, $, load, on, phone } from './core.js';
import * as M from './map.js';
import * as panel from './panel.js';
import * as inspect from './inspect.js';
import * as tools from './tools.js';
import * as tour from './tour.js';
import { scanLayer } from './scan.js';

const fail = text => { $('#load-text').textContent = text; $('#loading svg').style.display = 'none'; };
try {
  let t; try { t = localStorage.getItem('outline-check-theme'); } catch { }
  tools.theme(t === 'light' ? 'light' : 'dark'); tools.left(!phone());
  await load();
  $('#load-text').textContent = 'Drawing the neighborhood';
  await M.start();
  panel.init(); inspect.init(); tools.init(); tour.init();
  const id = location.hash.match(/^#home=(\d+)$/)?.[1];
  if (id !== undefined && S.homes[id]) (await import('./core.js')).select(+id);
  on('select', () => history.replaceState(null, '', S.selected === null ? location.pathname + location.search : '#home=' + S.selected));
  // Lift the cover once buildings are really on screen.
  const gone = () => $('#loading').classList.add('gone'), look = () => M.map.queryRenderedFeatures({ layers: ['home-3d', 'home-fill'] }).length > 50 ? gone() : M.map.once('idle', look);
  M.map.once('idle', look); setTimeout(gone, 9000);
  window.app = { S, map: M.map, M, tour, tools, scanLayer };   // for tests and the console
} catch (e) {
  console.error(e);
  fail(location.protocol === 'file:' ? 'Open this through the local server: run "python serve.py".' : /webgl/i.test(String(e.message)) ? 'This browser cannot draw 3D maps. Try a current version of Chrome, Edge, Firefox or Safari.' : 'The map could not load. Check your connection and refresh the page.');
}
