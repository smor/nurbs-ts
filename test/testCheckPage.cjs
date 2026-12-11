var should = require('should');
var fs = require('fs');
var path = require('path');
var url = require('url');
var os = require('os');
var cp = require('child_process');
var lib = require('../dist/index.js');
var Graph = lib.Graph;

// Check pages (#278): the data script's numbers are the kernel's own (Graph.evaluate and checkClosedManifold on the
// built dist/), the built page carries them as text that cannot close its script element, and the script refuses a
// dirty tree or a stale build.

var root = path.join(__dirname, '..');
var FIXTURE = 'test/fixtures/wires/curve-shared.graph.json';
var read = function (p) { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); };
var mod = function (f) { return import(url.pathToFileURL(path.join(root, 'scripts/check-page', f)).href); };

describe('check pages (#278)', function () {
	var D, B, measured, doc;

	before(async function () {
		D = await mod('data.mjs');
		B = await mod('build.mjs');
		doc = read(FIXTURE);
		// the same build as the tests use, loaded the way the script loads it
		measured = D.collect(await D.load(root), [ { file : FIXTURE, doc : doc } ]);
	});

	it('records each output of curve-shared with the volume and closedness that Graph.evaluate and checkClosedManifold give', function () {
		var outs = measured[0].outputs;
		outs.map(function (o) { return o.out; }).should.eql(Object.keys(doc.outputs));
		outs.forEach(function (o) {
			var r = new Graph().evaluate(doc, { output : o.out });
			var c = r.result.mesh.checkClosedManifold();
			o.after.volume.should.equal(r.result.report.volume);
			o.after.volume.should.be.above(0);
			o.after.closed.should.equal(c.closedManifold);
			o.after.genus.should.equal(c.genus);
			o.after.verdict.should.equal(r.verdict.kind);
		});
	});

	it('lists the face names of each output as r.faceNames without repeats, in order', function () {
		measured[0].outputs.forEach(function (o) {
			var r = new Graph().evaluate(doc, { output : o.out });
			var seen = [];
			r.faceNames.forEach(function (n) { if (seen.indexOf(n) < 0) seen.push(n); });
			o.after.faces.should.eql(seen);
		});
	});

	it('gives a view mesh whose triangles index real vertices and whose face indices name a listed face', function () {
		measured[0].outputs.forEach(function (o) {
			var m = o.after.mesh, nv = m.v.length / 3;
			(m.v.length % 3).should.equal(0);
			(m.t.length % 3).should.equal(0);
			m.f.length.should.equal(m.t.length / 3);
			m.t.length.should.be.above(0);
			m.t.forEach(function (i) { Number.isInteger(i).should.be.true(); i.should.be.within(0, nv - 1); });
			m.f.forEach(function (i) { i.should.be.within(0, o.after.faces.length - 1); });
			// vertices are rounded to 1e-3
			m.v.forEach(function (x) { Math.abs(x * 1000 - Math.round(x * 1000)).should.be.below(1e-6); });
		});
	});

	it('marks nothing changed when the same build is before and after, and names the field that differs otherwise', async function () {
		var same = D.collect(await D.load(root), [ { file : FIXTURE, doc : doc } ], await D.load(root));
		same[0].outputs.forEach(function (o) { o.changed.should.eql([]); o.before.volume.should.equal(o.after.volume); should(o.before.mesh).be.undefined(); });
		var a = measured[0].outputs[0].after;
		D.changes(Object.assign({}, a, { volume : a.volume + 1 }), a).should.eql([ 'volume' ]);
		D.changes({ error : 'refused' }, a).should.containEql('error');
	});

	it('reports a moved or mirrored copy of curve-shared as changed in shape, and an identical copy as unchanged', async function () {
		var L = await D.load(root);
		var same = JSON.parse(JSON.stringify(doc));
		var moved = JSON.parse(JSON.stringify(doc));
		[ 'rail', 'spine', 'edge' ].forEach(function (n) { moved.nodes[n].in.z += ' + 256'; });
		var mirrored = JSON.parse(JSON.stringify(doc));
		mirrored.nodes.rail.in.x = '-(' + mirrored.nodes.rail.in.x + ')';
		Object.keys(doc.outputs).forEach(function (out) {
			var a = D.measure(L, doc, out, false);
			a.shape.should.match(/^[0-9a-f]{64}$/);
			D.changes(a, D.measure(L, same, out, false)).should.eql([]);
			var m = D.changes(a, D.measure(L, moved, out, false));
			m.should.containEql('shape');
			m.should.containEql('position');
		});
		// the groove follows the mirrored rail: same volume and face names, another shape; the lever does not use the rail
		var g = D.changes(D.measure(L, doc, 'groove', false), D.measure(L, mirrored, 'groove', false));
		g.should.containEql('shape');
		g.should.not.containEql('volume');
		D.changes(D.measure(L, doc, 'lever', false), D.measure(L, mirrored, 'lever', false)).should.eql([]);
	});

	it("reads a document's components from its own folder: crank-pair's flywheel-1, flywheel-2 and rod-2 are closed solids, not refused, and a component outside the folder is refused", async function () {
		var L = await D.load(root), file = 'test/fixtures/formats/crank-pair.graph.json', d = read(file), resolve = D.componentsNextTo(root, file);
		[ 'flywheel-1', 'flywheel-2', 'rod-2' ].forEach(function (out) {
			D.measure(L, d, out, false).error.should.match(/nothing was given to resolve components/);
			var m = D.measure(L, d, out, false, resolve);
			should(m.error).be.undefined();
			m.closed.should.be.true(out);
			m.volume.should.be.above(0);
		});
		// the engine's reply too: a scene from its own mesh
		var parts = await D.engineParts(L, d, [ 'flywheel-1' ], resolve), f = parts.get('flywheel-1');
		should(f.error).be.undefined();
		f.analysis.scene.buffers.length.should.equal(1);
		(function () { resolve('../wires/curve-shared.graph.json'); }).should.throw(/the component \.\.\/wires\/curve-shared\.graph\.json is outside the folder of test\/fixtures\/formats\/crank-pair\.graph\.json/);
	});

	it('reports triangles that pass to the neighbouring face, over the same vertices and triangles, as face boundaries and nothing else', async function () {
		var L = await D.load(root);
		// a kernel whose view meshes give the last quarter of the first face's triangles to the second face
		var Moved = class extends L.Graph {
			exportMesh(r, kind) {
				var v = super.exportMesh(r, kind), names = Array.from(new Set(v.faceNames)), fn = v.faceNames.slice();
				var last = fn.lastIndexOf(names[0]), n = Math.floor(fn.length / 4);
				for (var k = Math.max(0, last - n); k <= last; k++) if (fn[k] === names[0]) fn[k] = names[1];
				return Object.assign({}, v, { faceNames : fn });
			}
		};
		var L2 = Object.assign({}, L, { Graph : Moved });
		Object.keys(doc.outputs).forEach(function (out) {
			var a = D.measure(L, doc, out, true), b = D.measure(L2, doc, out, true);
			b.mesh.v.should.eql(a.mesh.v);
			b.mesh.t.should.eql(a.mesh.t);
			a.mesh.f.filter(function (f, i) { return f !== b.mesh.f[i]; }).length.should.be.above(0);
			D.changes(b, a).should.eql([ 'boundaries' ]);
		});
	});

	it('highlights a volume only beyond a relative 1e-9, and keeps the difference', function () {
		D.VOLUME_RTOL.should.equal(1e-9);
		D.volumeChanged(1000, 1000 * (1 + 5e-10)).should.be.false();
		D.volumeChanged(1000, 1000 * (1 + 2e-9)).should.be.true();
		D.volumeChanged(null, 1000).should.be.true();
		var a = measured[0].outputs[0].after;
		D.changes(Object.assign({}, a, { volume : a.volume * (1 + 1e-12) }), a).should.eql([]);
	});

	it('refuses a document outside the repository, and data measured at another commit', function () {
		D.inside(root, FIXTURE).should.equal(FIXTURE);
		(function () { D.inside(root, '../elsewhere.graph.json'); }).should.throw(/outside the repository/);
		(function () { D.inside(root, '/etc/passwd'); }).should.throw(/outside the repository/);
		should(B.reuseRefusal({ commit : { sha : 'a'.repeat(40), short : 'aaaaaaa' } }, 'a'.repeat(40))).be.null();
		B.reuseRefusal({ commit : { sha : 'a'.repeat(40), short : 'aaaaaaa' } }, 'b'.repeat(40)).should.match(/measured at aaaaaaa, not at HEAD bbbbbbb/);
	});

	it('reads the test counts from a gate log, summing every mocha run in it', function () {
		var log = 'x\n  1291 passing (3m)\n  2 pending\n\n  69 passing (40s)\n  1 failing\n';
		D.parseGateLog(log).should.eql({ passing : 1360, failing : 1, pending : 2, runs : 2 });
		(function () { D.parseGateLog('no tests here'); }).should.throw(/no "N passing" line/);
	});

	it('records the commit it ran on', function () {
		var c = D.commitOf(root);
		c.sha.should.match(/^[0-9a-f]{40}$/);
		c.sha.indexOf(c.short).should.equal(0);
	});

	it('refuses a dirty tree, a missing build and a build older than its sources', function () {
		should(D.refusal({ dirty : [], distTime : 2000, sourceTime : 1000 })).be.null();
		D.refusal({ dirty : [ ' M src/index.ts' ], distTime : 2000, sourceTime : 1000 }).should.match(/uncommitted/);
		D.refusal({ dirty : [], distTime : null, sourceTime : 1000 }).should.match(/no build/);
		D.refusal({ dirty : [], distTime : 1000, sourceTime : 2000 }).should.match(/older than its sources/);
	});

	it('refuses a real repository that is dirty, then one whose build is older than its sources', async function () {
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-page-'));
		// git runs here without the repository variables of a hook around the test (the pre-push hook runs the gate with
		// GIT_DIR set): with them, the fixture's commit would land on the branch being pushed
		var git = function () { return cp.execFileSync('git', Array.prototype.slice.call(arguments), { cwd : dir, encoding : 'utf8', env : D.gitEnv() }).trim(); };
		var head = cp.execFileSync('git', [ 'rev-parse', 'HEAD' ], { cwd : root, encoding : 'utf8', env : D.gitEnv() }).trim();
		var hookDir = cp.execFileSync('git', [ 'rev-parse', '--absolute-git-dir' ], { cwd : root, encoding : 'utf8', env : D.gitEnv() }).trim();
		var saved = process.env.GIT_DIR;
		try {
			fs.mkdirSync(path.join(dir, 'src'));
			fs.mkdirSync(path.join(dir, 'dist'));
			fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n');
			fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}\n');
			fs.writeFileSync(path.join(dir, '.gitignore'), 'dist/\n');
			fs.writeFileSync(path.join(dir, 'doc.graph.json'), '{}\n');
			git('init', '-q');
			git('add', '-A');
			git('-c', 'user.name=check-page test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Fixture for the check page test (#278)');
			// a build newer than the sources: measurable
			var t = Date.now() / 1000;
			fs.utimesSync(path.join(dir, 'src', 'a.ts'), t - 100, t - 100);
			fs.utimesSync(path.join(dir, 'tsconfig.json'), t - 100, t - 100);
			fs.writeFileSync(path.join(dir, 'dist', 'index.js'), 'export {};\n');
			fs.utimesSync(path.join(dir, 'dist', 'index.js'), t - 50, t - 50);
			should(D.refusal(D.stateOf(dir))).be.null();
			// as inside a hook: the script still reads the temporary repository, not the one in GIT_DIR
			process.env.GIT_DIR = hookDir;
			D.commitOf(dir).sha.should.equal(git('rev-parse', 'HEAD'));
			D.commitOf(dir).sha.should.not.equal(head);
			// dirty: an untracked file
			fs.writeFileSync(path.join(dir, 'scratch.txt'), 'x\n');
			D.refusal(D.stateOf(dir)).should.match(/uncommitted changes \(1\)/);
			var err = null;
			try { await D.run([ '--root', dir, 'doc.graph.json' ]); } catch (e) { err = e; }
			should(err).not.be.null();
			err.message.should.match(/^refused: the tree has uncommitted changes \(1\)/);
			fs.unlinkSync(path.join(dir, 'scratch.txt'));
			// stale: a source touched after the build
			fs.utimesSync(path.join(dir, 'src', 'a.ts'), t, t);
			D.refusal(D.stateOf(dir)).should.match(/dist\/ is older than its sources/);
			err = null;
			try { await D.run([ '--root', dir, 'doc.graph.json' ]); } catch (e) { err = e; }
			should(err).not.be.null();
			err.message.should.match(/^refused: the tree's dist\/ is older than its sources/);
		} finally {
			if (saved === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = saved;
			fs.rmSync(dir, { recursive : true, force : true });
		}
		// the repository the test runs in did not move
		cp.execFileSync('git', [ 'rev-parse', 'HEAD' ], { cwd : root, encoding : 'utf8', env : D.gitEnv() }).trim().should.equal(head);
	});

	it('builds a page whose data cannot close its script element, and reads back equal', function () {
		var texts = { title : 'A <b>title</b> & </script><script>alert(1)</script> __DATA__ __TITLE__', finding : '</SCRIPT> <!-- $& $1 __DATA__' };
		var html = B.page(measured, texts);
		var open = '<script type="application/json" id="data">';
		var start = html.indexOf(open) + open.length, end = html.indexOf('</script>', start);
		var body = html.slice(start, end);
		body.indexOf('<').should.equal(-1);
		JSON.parse(body).should.eql({ data : measured, texts : texts });
		// the title is escaped in the static <title>, and no value reaches the page as markup
		html.should.containEql('<title>A &lt;b&gt;title&lt;/b&gt; &amp; &lt;/script&gt;');
		html.indexOf('alert(1)</script>').should.equal(-1);
		html.should.not.match(/innerHTML/);
	});
});
