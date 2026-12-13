// The one-sample speed.json files of plan 02-08's run 15 (speed.mjs --only, each with the self-test of its own sample) as
// one, in the given order, with the viewer's scene times: every row, and every sample's self-test rows. Refuses files of
// different commits, base, runs, warm-ups, limit, machine, pause or collector (the pairs of processes may differ: the
// pottery shelf ran with 7), or one with no passing self-test.
// Usage: node merge-speed2.cjs <out> <viewer.json> <sample.json>...
const fs = require('fs');
const [ out, viewerFile, ...files ] = process.argv.slice(2);
const all = files.map(f => JSON.parse(fs.readFileSync(f, 'utf8'))), vw = JSON.parse(fs.readFileSync(viewerFile, 'utf8'));
const key = d => JSON.stringify([ d.commit.sha, d.before.sha, d.runs, d.warmups, d.limit, d.machine, d.pause, d.gc ]);
for (const [ i, d ] of all.entries()) {
	if (key(d) !== key(all[0])) throw new Error(files[i] + ' differs: ' + key(d) + ' against ' + key(all[0]));
	if (!d.selfTest || !d.selfTest.ok) throw new Error(files[i] + ' has no passing self-test');
}
if (vw.commit.sha !== all[0].commit.sha || !vw.viewer) throw new Error(viewerFile + ' is not the viewer\'s scene times at ' + all[0].commit.short);
const rows = all.flatMap(d => d.selfTest.rows);
const merged = { ...all[0], selfTest: { ok: true, why: null, tol: all[0].selfTest.tol, rows }, samples: all.flatMap(d => d.samples), viewer: vw.viewer };
fs.writeFileSync(out, JSON.stringify(merged));
console.log(merged.samples.length, 'samples at', merged.commit.short, 'against', merged.before.short, 'with', rows.length, 'self-tests and', vw.viewer.examples.length, 'viewer examples');
