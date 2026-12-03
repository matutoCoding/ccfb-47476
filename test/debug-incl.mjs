// 调试:加速跑去除,验证去除率与卷渣
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'],
});
const page = await browser.newPage();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:8080/#/incl', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 3000));
// 手动大流量 + 30 倍速
await page.evaluate(() => {
  const s = window.__sim;
  s.stepsPerFrame = 30;
  document.querySelectorAll('.chk input')[0].checked = false;
  s.setFlow(300);
});
for (let i = 0; i < 6; i++) {
  await new Promise(r => setTimeout(r, 10000));
  const stats = await page.evaluate(() =>
    [...document.querySelectorAll('.side-panel .stat b')].map(b => b.textContent));
  console.log(`t+${(i + 1) * 10}s`, JSON.stringify(stats));
}
await browser.close();
