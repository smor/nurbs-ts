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

// The configurator band (#411): each build's library bundled into the page and run in a worker, one slider per number
// input, the readouts of both builds compared, an STL per build, and no mesh stored in the page. The browser tests open
// the built page in Chrome Headless Shell with every http(s) request failed, so the band can only use what the page holds.
describe('check pages: the configurator (#411)', function () {
	var B, Drive, CFG = 'test/fixtures/check-pages/configurator.graph.json', cfgDoc;

	before(async function () {
		B = await mod('build.mjs');
		Drive = await mod('configurator-drive.mjs');
		cfgDoc = read(CFG);
	});

	// the document at these values, evaluated in Node as data.mjs measures it, on a library
	var nodeAt = function (L, values) {
		var d = JSON.parse(JSON.stringify(cfgDoc));
		Object.keys(values).forEach(function (k) { d.nodes[k].in.value = values[k]; });
		var g = new L.Graph(), r = g.evaluate(d, { output : 'part' }), c = r.result.mesh.checkClosedManifold();
		return { volume : r.result.report.volume, closed : c.closedManifold, genus : c.genus, verdict : r.verdict ? r.verdict.kind : null, print : g.exportMesh(r, 'print').mesh.signedVolume() };
	};
	var close = function (a, b, rtol) { Math.abs(a - b).should.be.belowOrEqual(rtol * Math.max(Math.abs(a), Math.abs(b)), a + ' against ' + b); };
	var pageOf = async function (before, file) {
		var cfg = await B.configurator({ root : root, before : before, docs : [ CFG ] });
		var html = B.page({ commit : cfg.data.builds[cfg.data.builds.length - 1].commit, before : null, docs : [], configurator : cfg.data }, { title : 'Configurator test' }, undefined, null, cfg);
		if (file) fs.writeFileSync(file, html);
		return { cfg : cfg, html : html };
	};
	var dataOf = function (html) {
		var open = '<script type="application/json" id="data">', start = html.indexOf(open) + open.length;
		return JSON.parse(html.slice(start, html.indexOf('</script>', start))).data;
	};

	it('stores no mesh for the band, only the document, and states the page\'s exact size, made of the bundled library, the document, the band\'s script and the template', async function () {
		this.timeout(60000);
		var got = await pageOf(null), html = got.html, data = dataOf(html), C = data.configurator;
		// the band's data: the document as it is in the repository, its output, and the build's commit; nothing else
		C.items.should.have.length(1);
		Object.keys(C.items[0]).sort().should.eql([ 'doc', 'file', 'name', 'output' ]);
		C.items[0].doc.should.eql(cfgDoc);
		C.items[0].output.should.equal('part');
		data.docs.should.eql([]);
		var keys = [];
		(function walk(x) { if (x && typeof x === 'object') Object.keys(x).forEach(function (k) { keys.push(k); walk(x[k]); }); })(data);
		keys.should.not.containEql('mesh');
		keys.should.not.containEql('positions');
		// the size written on the page is the page's own, to the byte
		Number(C.sizes.page.trim()).should.equal(Buffer.byteLength(html));
		html.indexOf(B.PAGE_BYTES).should.equal(-1);
		// and it is the library, the document, the band's script and the template's few kilobytes
		var lib = html.slice(html.indexOf('<script type="text/plain" id="cfg-lib-after">'));
		lib = lib.slice(lib.indexOf('>') + 1, lib.indexOf('</script>'));
		Buffer.byteLength(lib).should.equal(C.sizes.bundles.after);
		var rest = Buffer.byteLength(html) - C.sizes.bundles.after - C.sizes.docs - C.sizes.ui;
		rest.should.be.below(150 * 1024);
		// a page with no configurator keeps none of the band
		B.page({ commit : C.builds[0].commit, before : null, docs : [] }, { title : 'none' }).should.not.match(/cfg-/);
	});

	it('draws in red exactly the edges checkClosedManifold counts as open: none on the closed plate, the three of a removed triangle, each one segment between that triangle\'s corners', async function () {
		var W = await mod('configurator-worker.mjs');
		var g = new lib.Graph(), mesh = g.evaluate(cfgDoc, { output : 'part' }).result.mesh;
		W.openEdges(mesh).length.should.equal(0);
		var open = new lib.TriMesh();
		open.vertices = mesh.vertices.slice();
		open.triangles = mesh.triangles.slice(1);
		var c = open.checkClosedManifold(), segs = W.openEdges(open);
		c.boundaryEdges.should.equal(3);
		(segs.length / 6).should.equal(c.boundaryEdges + c.badEdges);
		var gone = mesh.triangles[0].map(function (i) { return mesh.vertices[i]; });
		for (var k = 0; k < segs.length; k += 3) {
			var p = [ segs[k], segs[k + 1], segs[k + 2] ];
			gone.some(function (q) { return Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 1e-4; }).should.be.true();
		}
	});

	it('refuses a document outside the repository, an output the document lacks and a build with no dist/', async function () {
		this.timeout(30000);
		await B.configurator({ root : root, docs : [ '../outside.graph.json' ] }).should.be.rejectedWith(/outside the repository/);
		await B.configurator({ root : root, docs : [ CFG + ':nope' ] }).should.be.rejectedWith(/has no output nope/);
		var empty = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-cfg-'));
		try { await B.configuratorBundle(empty).should.be.rejectedWith(/has no build/); } finally { fs.rmSync(empty, { recursive : true, force : true }); }
	});

	it('gives, in Chrome with no network, the volume, closedness and genus that Graph.evaluate gives in Node at the slider\'s value, to 1e-9, and an STL that encloses the print mesh\'s volume to 1e-6 @slow', async function () {
		this.timeout(240000);
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-cfg-')), file = path.join(dir, 'page.html'), p = null;
		try {
			await pageOf(null, file);
			p = await Drive.openPage(file);
			var first = await p.ready();
			var check = function (col, values) {
				var n = nodeAt(lib, values);
				col.state.should.equal('ready');
				JSON.parse(col.key).should.eql(Object.assign({ w : 40, r : 6 }, values));
				close(col.fields.volume.v, n.volume, 1e-9);
				col.fields.closed.v.should.equal(n.closed);
				col.fields.genus.v.should.equal(n.genus);
				col.fields.verdict.v.should.equal(n.verdict);
				return n;
			};
			check(first[0], {});
			// the slider moved twice in a row: the second change wins, whatever the first was doing
			await p.slide('w', 30);
			await p.slide('w', 57);
			var cols = await p.ready();
			check(cols[0], { w : 57 });
			// an exact value typed beyond the slider's guessed range (r has none in the document)
			cols = (await p.set({ r : 7.25 })).cols;
			var n = check(cols[0], { w : 57, r : 7.25 });
			// the slider of r has the editor's guessed range around 6: 0 to 20 by 0.2
			(await p.value('[...document.querySelectorAll("#cfg-inputs input[type=range]")].map(s => [ s.dataset.id, s.min, s.max, s.step ])')).should.eql([ [ 'w', '20', '80', '1' ], [ 'r', '0', '20', '0.2' ] ]);
			var stl = await p.download('after');
			stl.name.should.equal('configurator-after-w57-r7.25.stl');
			var s = Drive.stlVolume(stl.bytes);
			s.triangles.should.be.above(0);
			close(s.volume, n.print, 1e-6);
			// every http(s) request was failed, and the band built its parts all the same
			p.blocked.every(function (u) { return /^https:\/\/(fonts\.googleapis\.com|cdnjs\.cloudflare\.com)\//.test(u); }).should.be.true();
		} finally {
			if (p) await p.close();
			fs.rmSync(dir, { recursive : true, force : true });
		}
	});

	it('with a build before that differs only in the volume above w = 50, highlights the volume of both sides there and nothing at w = 40, each side giving its own build\'s Node numbers @slow', async function () {
		this.timeout(240000);
		// the build before: a copy of this dist/ whose Graph adds 1 mm³ to the reported volume when w > 50, in a git
		// repository of its own (the page records each build's commit)
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-cfg-')), fake = path.join(dir, 'before'), file = path.join(dir, 'page.html'), p = null;
		try {
			fs.cpSync(path.join(root, 'dist'), path.join(fake, 'dist'), { recursive : true });
			fs.renameSync(path.join(fake, 'dist', 'index.js'), path.join(fake, 'dist', 'index-real.js'));
			fs.writeFileSync(path.join(fake, 'dist', 'index.js'), "export * from './index-real.js';\nimport { Graph as Real } from './index-real.js';\n" +
				'export class Graph extends Real {\n\tevaluate(doc, o) {\n\t\tconst r = super.evaluate(doc, o);\n\t\tif (doc.nodes.w.in.value > 50) r.result.report = { ...r.result.report, volume: r.result.report.volume + 1 };\n\t\treturn r;\n\t}\n}\n');
			// the library imports its own subpaths by name (nurbs-ts/sketch, #323), so the copy carries the package's name and exports
			var real = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
			fs.writeFileSync(path.join(fake, 'package.json'), JSON.stringify({ name : real.name, type : 'module', exports : real.exports }, null, '\t') + '\n');
			fs.symlinkSync(path.join(root, 'node_modules'), path.join(fake, 'node_modules'));
			var git = function () { return cp.execFileSync('git', Array.prototype.slice.call(arguments), { cwd : fake, encoding : 'utf8', env : Object.fromEntries(Object.entries(process.env).filter(function (e) { return !e[0].startsWith('GIT_'); })) }); };
			git('init', '-q');
			git('add', 'package.json');
			git('-c', 'user.name=check-page test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'The build before, for the configurator test (#411)');
			var before = await import(url.pathToFileURL(path.join(fake, 'dist', 'index.js')).href);
			await pageOf(fake, file);
			p = await Drive.openPage(file);
			var side = function (cols, s) { return cols.find(function (c) { return c.side === s; }); };
			var changed = function (col) { return Object.keys(col.fields).filter(function (k) { return col.fields[k].changed; }); };
			var cols = await p.ready();
			cols.map(function (c) { return c.side; }).should.eql([ 'before', 'after' ]);
			[ cols[0], cols[1] ].forEach(function (c) { changed(c).should.eql([]); });
			close(side(cols, 'before').fields.volume.v, nodeAt(before, {}).volume, 1e-9);
			close(side(cols, 'after').fields.volume.v, nodeAt(lib, {}).volume, 1e-9);
			cols = (await p.set({ w : 60 })).cols;
			[ 'before', 'after' ].forEach(function (s) { changed(side(cols, s)).should.eql([ 'volume' ]); });
			close(side(cols, 'before').fields.volume.v, nodeAt(before, { w : 60 }).volume, 1e-9);
			close(side(cols, 'after').fields.volume.v, nodeAt(lib, { w : 60 }).volume, 1e-9);
			(side(cols, 'before').fields.volume.v - side(cols, 'after').fields.volume.v).should.be.approximately(1, 1e-6);
			cols = (await p.set({ w : 40 })).cols;
			[ 'before', 'after' ].forEach(function (s) { changed(side(cols, s)).should.eql([]); });
		} finally {
			if (p) await p.close();
			fs.rmSync(dir, { recursive : true, force : true });
		}
	});
});
