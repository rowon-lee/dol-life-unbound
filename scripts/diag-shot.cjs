// node shot.cjs <html> <out.png>  : 게임을 열어 시작하고 사이드바 캔버스를 저장
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [html, out] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--allow-file-access-from-files', '--disable-web-security'] });
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  p.on('console', (m) => { const t = m.text(); if (/mouth|face\//i.test(t)) console.log('console:', t.slice(0, 300)); });
  await p.addInitScript(() => { try { localStorage.verifiedAge = 'true'; } catch (e) {} });
  await p.goto('file://' + require('path').resolve(html), { timeout: 300000 });
  await p.waitForFunction(() => window.SugarCube && SugarCube.State && SugarCube.State.passage, null, { timeout: 300000 });
  console.log('passage', await p.evaluate(() => SugarCube.State.passage));
  const clickText = async (re) => {
    const ok = await p.evaluate((src) => {
      const r = new RegExp(src);
      const el = [...document.querySelectorAll('#passages a, #passages button, button')].find((a) => r.test(a.textContent.trim()) && a.offsetParent);
      if (el) { el.click(); return el.textContent.trim(); }
      return null;
    }, re.source);
    console.log('click', re.source, '->', ok);
    await p.waitForTimeout(1500);
    return ok;
  };
  await clickText(/게임 시작|Start Game/);
  await p.waitForTimeout(3000);
  console.log('passage', await p.evaluate(() => SugarCube.State.passage));
  for (let i = 0; i < 4 && !(await p.evaluate(() => !!document.querySelector('#img canvas.mainCanvas'))); i++) {
    await clickText(/^(Start2|Next|다음|시작)/);
    console.log('passage', await p.evaluate(() => SugarCube.State.passage));
  }
  await p.waitForTimeout(4000);
  const info = await p.evaluate(() => {
    const c = document.querySelector('#img canvas.mainCanvas');
    const V = SugarCube.State.variables;
    return { has: !!c, w: c && c.width, h: c && c.height, data: (() => { try { return c && c.toDataURL('image/png'); } catch (e) { return null; } })(), facestyle: V.facestyle, facevariant: V.facevariant, mods: typeof modUtils !== 'undefined' ? modUtils.getModListName() : null };
  });
  console.log(JSON.stringify({ ...info, data: undefined }));
  if (info.data) fs.writeFileSync(out, Buffer.from(info.data.split(',')[1], 'base64'));
  else { const el = await p.$('#img canvas.mainCanvas'); if (el) await el.screenshot({ path: out }); }
  await p.setViewportSize({ width: 400, height: 700 });
  await p.waitForTimeout(3000);
  const hud = await p.$('.lu-face');
  console.log('lu-face', !!hud);
  await p.screenshot({ path: out.replace(/\.png$/, '-mobile.png'), clip: { x: 0, y: 0, width: 400, height: 120 } });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
