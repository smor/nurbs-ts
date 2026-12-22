// node tools/exact-view/latency.cjs <document> <number node id> <from> <to> [rounds]
// A slider dragged in 12 steps from `from` to `to` and back, `rounds` times (1 by default), as a person drags it: the ms
// from each input to the GPU's end of that value's own picture (the rays under the View menu's Rays, or the spike's GPU
// preview), read by a fence that nothing waits for, the same way on the page and in the rays' worker (#650 slice 7b: a
// read-back after each draw held the worker and queued the next value; the first draw after an input may be the previous
// value's, still in flight), and their median. The first
// step of each round is left out of the median (it may compile a program). The verdict line is the exact build's.
// With EXACT_VIEW=auto, the View menu is left on Auto (the default since slice 7) and Auto's own words for the part (the
// latency it measured on this device) are printed at the end.
// The bar of #650 (XV-16): about 45 ms on the EIA2 krater, about 35 ms on the vine column, at 1280 x 800, device scale 2.
var lib = require('./lib.cjs');
(async function () {
  var a = process.argv.slice(2);
  if (a.length < 4) { console.error('usage: latency.cjs <document> <number node id> <from> <to> [rounds]'); process.exit(2); }
  var p = await lib.open(a[0], { fenceDraws : true });
  try {
    var auto = process.env.EXACT_VIEW === 'auto', rays = auto ? true : await lib.chooseRays(p.ev);
    await lib.until(p.ev, '/rays/i.test(document.querySelector(".readout").innerText)', 120000);
    await lib.sleep(1500);
    console.log((rays ? 'View: Rays | ' : '') + (await lib.readout(p.ev)).split('\n').slice(0, 4).join(' | '));
    var id = a[1], from = +a[2], to = +a[3], rounds = +(a[4] || 1), times = [], kept = [];
    for (var r = 0; r < rounds; r++) {
      await lib.press(p.ev, id);
      for (var k = 1; k <= 24; k++) {
        var x = k <= 12 ? from + (to - from) * k / 12 : to - (to - from) * (k - 12) / 12;
        var ms = await lib.drag(p.ev, id, x);
        times.push(Math.round(ms));
        if (k > 1) kept.push(ms);
      }
      await lib.release(p.ev, id);
      await lib.sleep(1500);
    }
    console.log('input -> picture ms:', times.join(' '));
    console.log('input -> picture ' + lib.show(lib.stats(kept), 1));
    if (auto) console.log('Auto says:', await p.ev('(document.querySelector(".view3d .view-status") || {}).textContent || "nothing"'));
  } finally { await p.close(); }
})().catch(function (e) { console.error(e); process.exit(1); });
