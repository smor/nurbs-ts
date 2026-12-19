// node tools/exact-view/latency.cjs <document> <number node id> <from> <to>
// A slider dragged in 12 steps from `from` to `to`, as a person drags it: the ms from each input to the preview's new
// picture, and the GPU time of the last 12 draws (each closed by a one-pixel read, so whole-ms readings: redraw.cjs
// is finer). The verdict line is the exact build's.
var lib = require('./lib.cjs');
(async function () {
  var a = process.argv.slice(2);
  if (a.length < 4) { console.error('usage: latency.cjs <document> <number node id> <from> <to>'); process.exit(2); }
  var p = await lib.open(a[0], { timeDraws : true });
  try {
    await lib.until(p.ev, '/rays/.test(document.querySelector(".readout").innerText)', 60000);
    await lib.sleep(1500);
    console.log((await lib.readout(p.ev)).split('\n').slice(0, 4).join(' | '));
    var id = a[1], from = +a[2], to = +a[3], times = [];
    await lib.press(p.ev, id);
    for (var k = 1; k <= 12; k++) times.push(Math.round(await lib.drag(p.ev, id, from + (to - from) * k / 12)));
    console.log('input -> picture ms:', times.join(' '));
    console.log('gpu draw+readback ms (last 12):', JSON.stringify(await p.ev('window.__gpu.slice(-12).map(Math.round)')));
    await lib.release(p.ev, id);
  } finally { await p.close(); }
})().catch(function (e) { console.error(e); process.exit(1); });
