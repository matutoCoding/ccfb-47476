// ============ 入口:路由 + 导航 ============
import { renderLadle } from './pages/ladle.js';
import { renderPlugs } from './pages/plugs.js';
import { renderRegime } from './pages/regime.js';
import { renderSim } from './pages/sim.js';
import { renderInclusions } from './pages/inclusions.js';
import { renderHeats } from './pages/heats.js';
import type { Page } from './ui.js';

const routes: Record<string, (root: HTMLElement) => Page | void> = {
  ladle: renderLadle,
  plugs: renderPlugs,
  regime: renderRegime,
  sim: renderSim,
  incl: renderInclusions,
  heats: renderHeats,
};

const app = document.getElementById('app')!;
let current: Page | void;

function route() {
  const key = (location.hash.replace(/^#\//, '') || 'ladle').split('?')[0];
  const fn = routes[key] || renderLadle;
  if (current && current.destroy) current.destroy();
  app.innerHTML = '';
  current = fn(app);
  document.querySelectorAll('#nav a').forEach(a => {
    a.classList.toggle('active', (a as HTMLAnchorElement).dataset.route === key);
  });
}

window.addEventListener('hashchange', route);
route();

// WebGPU 支持检测
const badge = document.getElementById('gpu-badge')!;
if (navigator.gpu) {
  navigator.gpu.requestAdapter().then(a => {
    badge.textContent = a ? 'WebGPU ✓' : 'WebGPU 不可用';
    badge.classList.toggle('ok', !!a);
    badge.classList.toggle('bad', !a);
  });
} else {
  badge.textContent = 'WebGPU 不可用';
  badge.classList.add('bad');
}
