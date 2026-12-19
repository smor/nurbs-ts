// node tools/exact-view/samples.cjs [--fresh] [--profile] [--stable ms] [sample ...|all]
// Opens samples one after the other from the editor's menu, as a person does, and prints for each: when its GPU preview
// first appeared (ms after the switch), its volume off the exact one, and the last readout. --fresh gives every shader
// a number never compiled before (lib.cjs, hook), so the time is a first compile's, not the driver cache's.
// --profile adds the main thread's busiest functions during the switch. A sample is named by its index or a part of
// its title; with none, all.
var lib = require('./lib.cjs');
(async function () {
  var a = process.argv.slice(2), fresh = false, profile = false, stable = 3000, names = [];
  for (var i = 0; i < a.length; i++) {
    if (a[i] === '--fresh') fresh = true;
    else if (a[i] === '--profile') profile = true;
    else if (a[i] === '--stable') stable = +a[++i];
    else names.push(a[i]);
  }
  var p = await lib.open(lib.BASE, { fresh : fresh, console : false });
  try {
    // the starting document builds and draws first: switching before it has settled would time its work too
    for (var t1 = Date.now(), was = null, at = Date.now(); Date.now() - at < 2000 && Date.now() - t1 < 60000; ) { await lib.sleep(100); var now = await lib.readout(p.ev); if (now !== was) { was = now; at = Date.now(); } }
    var list = (await lib.samples(p.ev)).filter(function (x) { return !/^:/.test(x); });
    if (names.length === 0 || names[0] === 'all') names = list.map(function (x) { return x.split(':')[0]; });
    for (var name of names) {
      if (profile) { await p.send('Profiler.enable'); await p.send('Profiler.setSamplingInterval', { interval : 200 }); await p.send('Profiler.start'); }
      var t0 = Date.now(), hit = await lib.pick(p.ev, name);
      // the readout is polled until it has not changed for `stable` ms (some samples take seconds to settle)
      var last = null, since = Date.now(), first = null, text = '';
      while (Date.now() - since < stable && Date.now() - t0 < 60000) {
        await lib.sleep(50);
        text = await lib.readout(p.ev);
        if (first == null && lib.rays(text) != null) first = Date.now() - t0;
        if (text !== last) { last = text; since = Date.now(); }
      }
      var view = (/View:[^\n]*|Analysis mesh[^\n]*/.exec(text) || ['(no view line)'])[0];
      console.log(hit.slice(0, 48).padEnd(48) + ' first preview ' + (first == null ? '-' : first + ' ms').padStart(8) + ' | ' + view);
      if (profile) {
        var prof = (await p.send('Profiler.stop')).profile, self = new Map(), byId = new Map(prof.nodes.map(function (n) { return [n.id, n]; }));
        prof.samples.forEach(function (id, k) { var n = byId.get(id), key = n.callFrame.functionName || '(anonymous)'; key += ' ' + n.callFrame.url.split('/').pop() + ':' + n.callFrame.lineNumber; self.set(key, (self.get(key) || 0) + prof.timeDeltas[k]); });
        [...self.entries()].filter(function (x) { return !/idle|program/.test(x[0]); }).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 6)
          .forEach(function (x) { console.log('    ' + (x[1] / 1000).toFixed(0).padStart(6) + ' ms  ' + x[0]); });
      }
    }
  } finally { await p.close(); }
})().catch(function (e) { console.error(e); process.exit(1); });
