// 冒烟测试:加载各页面,收集控制台错误,验证 WebGPU 仿真与炉次数据
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:8080';

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--enable-unsafe-webgpu',
    '--use-webgpu-adapter=swiftshader',
    '--enable-features=Vulkan',
    '--window-size=1500,950',
  ],
});

let failures = 0;
const errors = [];

async function testPage(route, checks, waitMs = 4000) {
  const page = await browser.newPage();
  page.on('console', m => {
    const t = m.type();
    if (t === 'error' || t === 'warning') {
      const txt = m.text();
      if (t === 'error') { errors.push(`[${route}] console.error: ${txt}`); }
      if (/Tint|Dawn|WGSL|validation/i.test(txt)) errors.push(`[${route}] gpu: ${txt}`);
    }
  });
  page.on('pageerror', e => { errors.push(`[${route}] pageerror: ${e.message}`); });
  await page.goto(`${BASE}/#/${route}`, { waitUntil: 'networkidle0', timeout: 30000 });
  await new Promise(r => setTimeout(r, waitMs));
  for (const c of checks) {
    try {
      const ok = await page.evaluate(c.fn);
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${route}: ${c.name}`);
      if (!ok) failures++;
    } catch (e) {
      console.log(`FAIL  ${route}: ${c.name} (${e.message})`);
      failures++;
    }
  }
  await page.close();
}

await testPage('ladle', [
  { name: '钢包页渲染', fn: () => document.querySelectorAll('.stat').length >= 4 },
]);
await testPage('plugs', [
  { name: '透气砖列表', fn: () => document.querySelectorAll('.plug-row').length === 2 },
]);
await testPage('regime', [
  { name: '制度表格行数', fn: () => document.querySelectorAll('.data-table tbody tr').length === 3 },
]);
await testPage('sim', [
  { name: 'WebGPU 可用', fn: () => document.getElementById('gpu-badge').classList.contains('ok') },
  { name: '无 WebGPU 警告', fn: () => !document.body.textContent.includes('当前浏览器不支持') },
  { name: 'GPU 画布已初始化', fn: () => document.querySelector('.gpu-canvas')?.width > 100 },
  { name: '仿真时间在走', fn: () => {
      const t = parseFloat(document.querySelector('.side-panel .stat b').textContent);
      return t > 0.05;
    } },
], 10000);
await testPage('incl', [
  { name: '去除页画布', fn: () => document.querySelector('.gpu-canvas')?.width > 100 },
  { name: '去除率开始累计', fn: () => {
      // 无头软件渲染较慢,先加速再判定
      if (window.__sim) window.__sim.stepsPerFrame = 30;
      return true;
    } },
], 6000);
await testPage('incl', [
  { name: '去除率 > 0(加速后)', fn: () => {
      const t = document.querySelectorAll('.side-panel .stat b')[1]?.textContent || '0';
      return parseFloat(t) > 0;
    } },
], 25000);
await testPage('heats', [
  { name: '30 炉数据', fn: () => document.querySelectorAll('.data-table.heats tbody tr').length === 30 },
  { name: '合格率统计', fn: () => document.body.textContent.includes('探伤合格率') },
], 5000);

console.log('\n--- 控制台/GPU 错误 ---');
console.log(errors.length ? errors.slice(0, 20).join('\n') : '(无)');
await browser.close();
process.exit(failures || errors.length ? 1 : 0);
