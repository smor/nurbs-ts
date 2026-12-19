// node tools/exact-view/probe.cjs <document> [out.png] [id=value ...]
// Sets number nodes as a slider drag and release would, then prints the readout (the volume, the view line with the
// preview's volume off the exact one) and saves a picture of the 3D view.
var lib = require('./lib.cjs'), fs = require('fs');
(async function () {
  var a = process.argv.slice(2);
  if (a.length < 1) { console.error('usage: probe.cjs <document> [out.png] [id=value ...]'); process.exit(2); }
  var out = a[1] && !/=/.test(a[1]) ? a[1] : null, sets = a.slice(out ? 2 : 1);
  var p = await lib.open(a[0]);
  try {
    await lib.until(p.ev, '/rays|Analysis mesh/.test(document.querySelector(".readout").innerText)', 60000);
    for (var kv of sets) {
      var id = kv.split('=')[0], v = kv.split('=')[1];
      await lib.press(p.ev, id); await lib.drag(p.ev, id, v); await lib.release(p.ev, id);
      await lib.sleep(1500);
    }
    await lib.sleep(3000);
    console.log((await lib.readout(p.ev)).split('\n').filter(function (l) { return /View|cm|Analysis/.test(l); }).join(' | '));
    if (out) {
      var r = await p.ev('JSON.parse(JSON.stringify(document.querySelector(".view3d .viewport").getBoundingClientRect()))');
      var shot = await p.send('Page.captureScreenshot', { format : 'png', clip : { x : r.x, y : r.y, width : r.width, height : r.height, scale : 1 } });
      fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
    }
  } finally { await p.close(); }
})().catch(function (e) { console.error(e); process.exit(1); });
