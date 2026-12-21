// node tools/exact-view/shelf.cjs [edits] [--coverage]
// The shelf by rays (#650, slice 6): the pottery sample opened in the editor with the GPU on, the View menu's Rays chosen,
// then `edits` documents (20 by default) each changing one pot's height (its section's H, up and down by 0.5 mm in turn),
// opened as a person opens a file (Open…). For each: the ms the editor's preview worker took for every output's tree
// (XV-23's bar: 16 ms or less, its median), read from the worker's own replies (the page's Worker wrapped before Rays is
// chosen, so before the preview engine starts: each `preview` reply with every output's trees, its `ms`), and the ms from the open to the
// shelf's next picture by rays. The first edit is left out of the medians (it warms the worker).
// --coverage: runs test/testRayDraw.cjs's shelf coverage spec on this device's GPU for all 73 pots (RAYS_GPU=1,
// RAYS_SHELF_ALL=1) and prints its lines: each pot's differing pixels, and the worst five by share.
var lib = require('./lib.cjs');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');
var POTTERY = path.join(lib.ROOT, 'editor/samples/ceramics/italy-by-period.graph.json');

function coverage() {
  var r = child.spawnSync('npx', ['mocha', '--no-config', '--timeout', '3600000', 'test/testRayDraw.cjs', '-g', 'each pot framed alone'], { cwd : lib.ROOT, env : Object.assign({}, process.env, { RAYS_GPU : '1', RAYS_SHELF_ALL : '1' }), encoding : 'utf8' });
  var out = (r.stdout || '') + (r.stderr || '');
  process.stdout.write(out);
  var pots = [];
  out.split('\n').forEach(function (l) { var m = /^\s+(\S+): (\d+) pixels, (\d+) differ \(([0-9.]+) %\), (\d+) off the edges/.exec(l); if (m) pots.push({ name : m[1], share : +m[4], off : +m[5] }); });
  pots.sort(function (a, b) { return b.share - a.share; });
  console.log('pots compared: ' + pots.length + '; the worst five by share: ' + pots.slice(0, 5).map(function (p) { return p.name + ' ' + p.share.toFixed(3) + ' % (' + p.off + ' off the edges)'; }).join(', '));
  process.exit(r.status == null ? 1 : r.status);
}

(async function () {
  var args = process.argv.slice(2);
  if (args.indexOf('--coverage') >= 0) return coverage();
  var edits = +(args.find(function (a) { return /^\d+$/.test(a); }) || 20);
  var base = JSON.parse(fs.readFileSync(POTTERY, 'utf8'));
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-edits-'));
  // the preview worker's replies with every output's trees: their ms, counted; the page's Worker wrapped before its own
  // scripts run, so the preview engine, made when a tree is first asked, is always seen
  var watch = '(() => { window.__shelfTrees = []; const W = window.Worker; window.Worker = function (...a) { const w = new W(...a);' +
    ' w.addEventListener("message", e => { const d = e.data; if (d && d.kind == "preview" && d.ok && d.trees) window.__shelfTrees.push(d.ms); }); return w; };' +
    ' window.Worker.prototype = W.prototype; })();';
  var p = await lib.open(POTTERY, { timeDraws : true, script : watch });
  try {
    if (!(await lib.chooseRays(p.ev))) throw new Error('this editor has no View menu with Rays');
    var stamp = function () { return p.ev('[window.__shelfTrees.length, window.__shelfTrees[window.__shelfTrees.length - 1] || 0]'); };
    // the shelf built, its trees planned and its picture by rays on screen (the first shader can take a while): the time
    // from the first trees to the first picture is the shelf's program's compile and first draw
    await lib.until(p.ev, 'window.__shelfTrees.length > 0 && document.querySelector(".rays-view") != null', 900000);
    var c0 = Date.now();
    await lib.until(p.ev, 'document.querySelector(".rays-view").style.display == "block"', 900000);
    console.log('the shelf\'s first picture by rays ' + (Date.now() - c0) + ' ms after its first trees (the program compiled and drawn)');
    await lib.sleep(3000);
    var doc = await p.send('DOM.getDocument', {});
    var input = await p.send('DOM.querySelector', { nodeId : doc.root.nodeId, selector : 'input[type=file][accept*="json"]' });
    var trees = [], pictures = [];
    for (var k = 0; k < edits; k++) {
      var d = JSON.parse(JSON.stringify(base)), sec = d.nodes.EBA_cup_section.sketch.params;
      sec.H = +(sec.H + (k % 2 == 0 ? 0.5 : -0.5) * (1 + (k >> 1) % 3)).toFixed(3);
      var file = path.join(dir, 'edit-' + k + '.graph.json');
      fs.writeFileSync(file, JSON.stringify(d));
      var before = await stamp(), draws = await p.ev('window.__draws'), t0 = Date.now();
      await p.send('DOM.setFileInputFiles', { nodeId : input.nodeId, files : [file] });
      await p.ev('document.querySelector(\'input[type=file][accept*="json"]\').dispatchEvent(new Event("change", { bubbles : true }))');
      await lib.until(p.ev, 'window.__shelfTrees.length > ' + before[0], 300000);
      var now = await stamp();
      await lib.until(p.ev, 'window.__draws > ' + draws, 60000);
      var picture = Date.now() - t0;
      console.log('edit ' + (k + 1) + ': H ' + sec.H + ' mm; trees ' + now[1].toFixed(1) + ' ms in the worker; the open to the picture ' + picture + ' ms');
      if (k > 0) { trees.push(now[1]); pictures.push(picture); }
      await lib.sleep(500);
    }
    console.log('every output\'s tree, in the preview worker, after an edit: ' + lib.show(lib.stats(trees), 1) + ' (raw: ' + trees.map(function (x) { return x.toFixed(1); }).join(' ') + ')');
    console.log('the open to the shelf\'s picture by rays: ' + lib.show(lib.stats(pictures), 0));
  } finally { await p.close(); fs.rmSync(dir, { recursive : true, force : true }); }
})().catch(function (e) { console.error(e); process.exit(1); });
