// 调试:观察混匀测定偏差序列是否下降
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'],
});
const page = await browser.newPage();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:8080/#/sim', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 3000));
await page.evaluate(() => {
  document.querySelectorAll('.chk input')[0].checked = false;
  const sels = document.querySelectorAll('select');
  sels[0].value = '8'; sels[0].dispatchEvent(new Event('change'));
  const slider = document.querySelectorAll('input[type=range]')[1];
  slider.value = '500'; slider.dispatchEvent(new Event('input'));
  [...document.querySelectorAll('button')].find(b => b.textContent.includes('开始混匀测定')).click();
});
for (let i = 0; i < 8; i++) {
  await new Promise(r => setTimeout(r, 10000));
  const d = await page.evaluate(() => {
    const s = window.__devSeries || [];
    return { n: s.length, last: s.slice(-4).map(p => [p[0].toFixed(1), p[1].toFixed(1)]) };
  });
  console.log(`t+${(i + 1) * 10}s`, JSON.stringify(d));
}
await browser.close();
