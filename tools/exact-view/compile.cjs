// node tools/exact-view/compile.cjs <document> [rounds]
// How long the first picture by rays takes once Rays is chosen: the ms from choosing Rays in the View menu (the document
// built and settled under Mesh) to the rays' canvas shown, which the adapter does only once the plan's program is
// compiled, drawn and finished by the GPU (`RayView.drawn`). Shaders are made fresh (lib.cjs's `fresh`: a never-true test
// on a new number in each fragment shader), so the driver's cache of compiled programs does not answer. Each round opens a
// new page. The frame's GPU time is latency.cjs's. #650, slice 5 (D-09).
var lib = require('./lib.cjs');
(async function () {
  var a = process.argv.slice(2);
  if (a.length < 1) { console.error('usage: compile.cjs <document> [rounds]'); process.exit(2); }
  var rounds = +(a[1] || 1), firsts = [];
  for (var r = 0; r < rounds; r++) {
    var p = await lib.open(a[0], { fresh : true });
    try {
      await lib.until(p.ev, '/verdict|cm³|mm³/i.test(document.querySelector(".readout").innerText)', 120000);
      await lib.sleep(1500);
      var t0 = await p.ev('performance.now()');
      if (!(await lib.chooseRays(p.ev))) throw new Error('this editor has no Rays in its View menu');
      await lib.until(p.ev, '(() => { const c = document.querySelector("canvas.rays-view"); return c != null && c.style.display != "none"; })()', 600000);
      firsts.push((await p.ev('performance.now()')) - t0);
    } finally { await p.close(); }
  }
  console.log('Rays chosen -> first picture ms:', firsts.map(Math.round).join(' '));
  console.log('first picture ' + lib.show(lib.stats(firsts), 0));
})().catch(function (e) { console.error(e); process.exit(1); });
