// node tools/exact-view/auto.cjs [part of a title]
// Every sample of the editor's menu opened under Auto, the View menu's default (#650, slice 7, XV-24), on this device's
// GPU: for each output, whether Auto draws it by rays (the rays' canvas on screen and the menu saying "Drawn by rays") or
// as the mesh, with the menu's words (the latency Auto measured, or why the mesh), and how many view meshes the engine
// sent once the part is at rest (#640: none where the rays draw). A document with a shelf (the pottery) is counted on its
// shelf, every output at once; the others output by output (`view.show`). The menu's built-in "Box less a cone, rounded"
// is not in a JSON document and is not counted, as in test/testRaysCoverage.cjs. With a title, only the samples whose title holds it.
var fs = require('fs'), path = require('path'), zlib = require('zlib');
var lib = require('./lib.cjs');

// counts the engine's view meshes as the page receives them: a refine reply, or a shelf part with refine
var COUNT = '(() => { window.__refines = 0; const W = window.Worker; window.Worker = class extends W { constructor(...a) { super(...a);' +
  ' this.addEventListener("message", e => { const d = e.data; if (d != null && (d.kind == "refine" || (d.kind == "part" && d.refine === true))) window.__refines++; }); } }; })();';
// how long a part may take to be built, planned, compiled and judged (the pottery's shelf builds its 73 pots first)
var WAIT_MS = 300000, SETTLE_MS = 3000;
// how long a part said "not timed yet" (its page stayed busy) is watched for its trial before it is counted untimed
var UNTIMED_MS = 30000;

var menu = function () {
  var text = fs.readFileSync(path.join(lib.ROOT, 'editor/samples.ts'), 'utf8'), files = {}, m, re = /^import (\w+) from "(\.\.?\/[^"]+\.json)";$/gm;
  while ((m = re.exec(text)) != null) files[m[1]] = path.join(lib.ROOT, 'editor', m[2]);
  var out = [], e = /\{ group : "[^"]+", title : "([^"]+)", doc : (?:g\( (\w+) \)|show\( (\w+), "(\w+)" \))/g;
  while ((m = e.exec(text)) != null) out.push({ title : m[1], file : files[m[2] || m[3]], show : m[4] || null });
  return out;
};
var link = function (doc) { return lib.BASE.replace(/#.*$/, '') + '#g=' + zlib.deflateRawSync(Buffer.from(JSON.stringify(doc))).toString('base64url'); };
var state = function (ev) {
  return ev('(() => { const m = document.querySelector(".view3d details.view-menu"), c = document.querySelector(".view3d canvas.rays-view");' +
    ' return { summary : m && m.querySelector("summary").textContent, status : (m && m.querySelector(".view-status") || {}).textContent || null,' +
    ' rays : c != null && c.style.display == "block", readout : (document.querySelector(".readout") || {}).innerText || "", refines : window.__refines }; })()');
};

// a run stopped by a signal closes its Chrome first: left running, a page drawing the shelf keeps the GPU busy and
// slows every later measure on the machine
var open = null;
['SIGINT', 'SIGTERM'].forEach(function (sig) { process.on(sig, function () { (open != null ? open.close() : Promise.resolve()).catch(function () {}).then(function () { process.exit(130); }); }); });

(async function () {
  var only = process.argv[2] || null, rows = [], drawn = 0, total = 0, untimed = 0, pending = 0;
  for (var s of menu()) {
    if (only != null && s.title.toLowerCase().indexOf(only.toLowerCase()) < 0) continue;
    var doc = JSON.parse(fs.readFileSync(s.file, 'utf8')), outs = Object.keys(doc.outputs), shelf = doc.view != null && doc.view.shelf != null;
    var cases = shelf ? [ { name : 'shelf (' + outs.length + ' outputs)', n : outs.length, doc : doc } ]
      : outs.map(function (o) { var v = doc.outputs[o], d = JSON.parse(JSON.stringify(doc)); d.view = Object.assign({}, d.view, { show : typeof v == 'string' && v[0] == '@' ? v.slice(1) : o }); return { name : o, n : 1, doc : d }; });
    if (!shelf && s.show != null && outs.length == 1) cases[0].doc.view.show = s.show;
    for (var c of cases) {
      var p = open = await lib.open(link(c.doc), { script : COUNT, console : false });
      try {
        var t0 = Date.now(), st = await state(p.ev), stable = 0, last = '', busySince = null;
        // at rest: the menu's words unchanged for SETTLE_MS, once the readout has a result and Auto has judged the part (a
        // part "not timed yet" is not judged: it is watched UNTIMED_MS for its trial, then counted apart)
        while (Date.now() - t0 < WAIT_MS) {
          st = await state(p.ev);
          var key = st.status + '|' + st.rays, busy = /not timed yet/.test(st.status || '');
          busySince = busy ? (busySince == null ? Date.now() : busySince) : null;
          if (busy && Date.now() - busySince >= UNTIMED_MS) break;
          var judged = st.status != null && !busy && !/Choosing|while the rays' shader is built|the rays are not drawn/.test(st.status) && (!st.rays || /about \d+ ms/.test(st.status));
          if (judged && /cm³/.test(st.readout) && key == last) { if ((stable += 250) >= SETTLE_MS) break; } else stable = 0;
          last = key;
          await lib.sleep(250);
        }
        var isUntimed = /not timed yet/.test(st.status || ''), byRays = !isUntimed && st.rays && /^Drawn by rays/.test(st.status || '');
        total += c.n; if (byRays) drawn += c.n; if (isUntimed) untimed += c.n;
        var isPending = byRays && /estimated[^)]*past the bar/.test(st.status || ''); if (isPending) pending += c.n;
        rows.push([s.title.slice(0, 40), c.name, isUntimed ? 'untimed' : isPending ? 'rays (within the band, not yet judged by drags)' : byRays ? 'rays' : 'mesh', st.refines, st.status, Math.round((Date.now() - t0) / 1000) + ' s']);
        console.log(rows[rows.length - 1].join(' | '));
      } finally { open = null; await p.close(); }
    }
  }
  console.log('\nUnder Auto: ' + drawn + ' of ' + total + ' outputs drawn by rays on this device' + (pending > 0 ? ', of them ' + pending + ' within the band, not yet judged by drags' : '') + (untimed > 0 ? ', ' + untimed + ' not timed yet (on rays, untimed, not counted)' : '') + '.');
})().catch(function (e) { console.error(e); process.exit(1); });
