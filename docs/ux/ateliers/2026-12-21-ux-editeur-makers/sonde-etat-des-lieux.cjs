const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const t0=Date.now();
  await p.goto('file:///home/claude/nurbs-ts/editor/dist/index.html');
  await p.waitForFunction(() => /ms/.test(document.body.innerText) && /BUILT|PROVEN|BUILDABLE|VISUAL/i.test(document.body.innerText), null, {timeout:60000}).catch(()=>{});
  console.log('first verdict after ms', Date.now()-t0);
  const r = await p.evaluate(() => {
    const pal = [...document.querySelectorAll('.palette button')].map(b=>b.textContent);
    const cats = [...document.querySelectorAll('.palette h3')].map(h=>h.textContent);
    const tb = [...document.querySelectorAll('.toolbar button, .toolbar select')].map(b=>b.textContent.slice(0,30));
    const opts=[...document.querySelectorAll('.toolbar select option')].map(o=>o.textContent);
    return {palette: pal.length, cats: cats.length, toolbar: tb, samples: opts};
  });
  console.log(JSON.stringify(r,null,1));
  await b.close();
})();
