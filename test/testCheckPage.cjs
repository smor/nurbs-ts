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

	it("reads a document's components from its own folder: crank-pair's flywheel-1, flywheel-2 and rod-2 are closed solids, not refused, and a component outside the folder is refused @slow", async function () {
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

// The parts viewer (#427): each face drawn in its own flat colour, the colour of its label, with no blending between
// neighbouring faces; the face names folded behind one line, a tap lighting that face up; and a compact part picker,
// grouped by document with the changed parts first, "changed only" on by default, previous and next. The page is opened
// in Chrome Headless Shell with every http(s) request failed but the one for three.js, which is answered with this
// checkout's own three (node_modules, bundled by esbuild as the global THREE the page expects): a stand-in for the r128
// the page loads from cdnjs, using only what both versions have.
describe('check pages: the parts viewer (#427)', function () {
	var B, D, Drive, png, L, CONE = 'test/fixtures/poles/cone.graph.json', THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', three;

	before(async function () {
		this.timeout(60000);
		B = await mod('build.mjs');
		D = await mod('data.mjs');
		Drive = await mod('configurator-drive.mjs');
		png = await mod('png.mjs');
		L = await D.load(root);
		three = require('esbuild').buildSync({ stdin : { contents : "export * from 'three';", resolveDir : root }, bundle : true, format : 'iife', globalName : 'THREE', write : false, minify : true }).outputFiles[0].text;
	});

	var open = async function (data, o) {
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-viewer-')), file = path.join(dir, 'page.html');
		fs.writeFileSync(file, B.page(data, { title : 'Viewer test' }));
		var p = await Drive.openPage(file, Object.assign({ serve : { [THREE_URL] : { body : three, type : 'text/javascript' } } }, o || {}));
		var close = p.close;
		p.close = async function () { await close(); fs.rmSync(dir, { recursive : true, force : true }); };
		return p;
	};
	var until = async function (p, expr) {
		for (var i = 0; i < 400; i++) {
			// the page may still be loading: an expression that throws is not true yet
			if (await p.value(expr).catch(function () { return false; })) return;
			await new Promise(function (r) { setTimeout(r, 50); });
		}
		throw new Error('never true: ' + expr);
	};
	// a rendered pixel's hue in degrees, its saturation and value (HSV), from 8-bit RGB
	var hsv = function (r, g, b) {
		var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
		if (d > 0) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
		return [ (h * 60 + 360) % 360, mx === 0 ? 0 : d / mx, mx / 255 ];
	};
	var hueGap = function (a, b) { var d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
	// Tolerance on the hue of a lit face, in degrees: the lights are white, so the hue moves only by the sRGB curve,
	// applied per channel, and by the rounding to 8 bits; the two faces' hues are 137.5° apart, and a blend of the two
	// passes through hues 30° and more from both.
	var HUE_TOL = 12;
	// a pixel counts as part of a face when it is saturated and lit enough to have a hue; the panel behind is grey
	var SAT = 0.25, VAL = 0.05;
	// Sorts the view's pixels by the face hue they are within HUE_TOL of. A pixel with a hue near neither is "blended",
	// unless one of its 8 neighbours is a pixel of each face, or is not part of a face: those are the antialiased pixels
	// along the line where the faces meet and along the outline.
	var classify = function (pic, hues) {
		var w = pic.width, h = pic.height, cls = new Int8Array(w * h).fill(-1), counts = hues.map(function () { return 0; }), blended = 0;
		for (var i = 0; i < w * h; i++) {
			var c = hsv(pic.rgba[4 * i], pic.rgba[4 * i + 1], pic.rgba[4 * i + 2]);
			if (c[1] < SAT || c[2] < VAL) continue;
			var k = hues.findIndex(function (x) { return hueGap(x, c[0]) <= HUE_TOL; });
			cls[i] = k === -1 ? -2 : k;
			if (k >= 0) counts[k]++;
		}
		for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
			if (cls[y * w + x] !== -2) continue;
			var near = new Set();
			for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) near.add(cls[(y + dy) * w + x + dx]);
			if (!near.has(-1) && !(near.has(0) && near.has(1))) blended++;
		}
		return { counts : counts, blended : blended };
	};
	var viewShot = async function (p) {
		var r = await p.value('(() => { const v = document.getElementById("view"); v.scrollIntoView({ block: "center" }); const b = v.getBoundingClientRect(); return { x: b.x + scrollX + 2, y: b.y + scrollY + 2, width: b.width - 4, height: b.height - 4 }; })()');
		// two frames, so the drawing is on screen
		await p.value('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
		return png.decode(await p.shot(r));
	};

	it('draws each face of a two-face cone in one hue, its label\'s, with no pixel blended between the faces, and lights up the face whose label is tapped @slow', async function () {
		this.timeout(120000);
		var data = { commit : D.commitOf(root), before : null, docs : D.collect(L, [ { file : CONE, doc : read(CONE) } ]) };
		data.docs[0].outputs[0].after.faces.should.eql([ 'cone.bottom', 'cone.side' ]);
		var p = await open(data);
		try {
			await until(p, 'document.getElementById("hint").textContent.startsWith("Drag")');
			// with no build before, nothing was compared: no "changed only"
			(await p.value('document.getElementById("only-box").hidden')).should.be.true();
			// the labels: folded behind one line, each with its face's colour
			(await p.value('document.querySelector("#info details.faces").open')).should.be.false();
			(await p.value('document.querySelector("#info details.faces summary").textContent')).should.equal('2 faces ▸');
			var labels = await p.value('[...document.querySelectorAll("#face-names button")].map(b => [ b.textContent, getComputedStyle(b).backgroundColor ])');
			labels.map(function (l) { return l[0]; }).should.eql([ 'cone.bottom', 'cone.side' ]);
			var hues = labels.map(function (l) { var c = l[1].match(/\d+/g).map(Number); return hsv(c[0], c[1], c[2])[0]; });
			hueGap(hues[0], hues[1]).should.be.above(4 * HUE_TOL);
			// turned to look from below, so that the bottom and the side are both in view
			// the view is brought on screen first: since #485 the header's contents push it lower on the page
			var box = await p.value('(() => { const v = document.getElementById("view"); v.scrollIntoView({ block: "center" }); const b = v.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()');
			await p.drag(box.x, box.y + 60, box.x, box.y - 60);
			var all = classify(await viewShot(p), hues);
			all.counts[0].should.be.above(2000, 'pixels of the bottom');
			all.counts[1].should.be.above(2000, 'pixels of the side');
			all.blended.should.equal(0, 'pixels blended between the faces');
			// a tap on the side's label: the side keeps its colour, the bottom turns grey (no pixel of its hue is left)
			await p.value('document.querySelector("#face-names button[data-f=\\"1\\"]").click()');
			(await p.value('document.querySelector("#face-names button[data-f=\\"1\\"]").getAttribute("aria-pressed")')).should.equal('true');
			var lit = classify(await viewShot(p), hues);
			lit.counts[0].should.equal(0);
			lit.counts[1].should.be.above(0.9 * all.counts[1]);
			// a second tap lights every face again
			await p.value('document.querySelector("#face-names button[data-f=\\"1\\"]").click()');
			classify(await viewShot(p), hues).counts[0].should.be.above(0.9 * all.counts[0]);
			p.logs.should.eql([]);
		} finally { await p.close(); }
	});

	it('lists every part in one picker grouped by document, the changed ones first, shows exactly the changed parts with "changed only", steps with previous and next, and fits a 390 by 844 phone screen @slow', async function () {
		this.timeout(120000);
		// the build before: this one, whose groove is reported 1 mm³ larger; the build after: this one, which refuses the
		// lever; the cone's document comes first in the list
		var Before = class extends L.Graph {
			evaluate(d, o) { var r = super.evaluate(d, o); if (o.output === 'groove') r.result.report = Object.assign({}, r.result.report, { volume : r.result.report.volume + 1 }); return r; }
		};
		var After = class extends L.Graph {
			evaluate(d, o) { if (o.output === 'lever') throw new Error('the lever is refused'); return super.evaluate(d, o); }
		};
		var docs = D.collect(Object.assign({}, L, { Graph : After }), [ { file : CONE, doc : read(CONE) }, { file : FIXTURE, doc : read(FIXTURE) } ], Object.assign({}, L, { Graph : Before }));
		var changedOut = docs.flatMap(function (d) { return d.outputs.filter(function (o) { return o.changed.length > 0; }).map(function (o) { return o.out; }); });
		changedOut.should.eql([ 'groove', 'lever' ]);
		// on a phone: with the band's title at the top of the screen, the picker and the whole view are on it, and
		// nothing is wider than the screen
		var fits = async function () {
			var fit = await p.value('(() => { const band = document.getElementById("viewer-band"); scrollTo(0, band.offsetTop); const t = band.querySelector("h2").getBoundingClientRect(), v = document.getElementById("view").getBoundingClientRect(); return { top: t.top, bottom: v.bottom, height: innerHeight, width: innerWidth, wide: document.documentElement.scrollWidth }; })()');
			fit.width.should.equal(390);
			fit.height.should.equal(844);
			fit.top.should.be.aboveOrEqual(0);
			fit.bottom.should.be.belowOrEqual(fit.height);
			fit.wide.should.be.belowOrEqual(390);
		};
		var p = await open({ commit : D.commitOf(root), before : D.commitOf(root), docs : docs }, { width : 390, height : 844, mobile : true });
		try {
			await until(p, 'document.getElementById("hint").textContent.startsWith("Drag")');
			var options = '[...document.querySelectorAll("#pick optgroup")].map(g => [ g.label, [...g.querySelectorAll("option")].map(o => o.textContent) ])';
			(await p.value('document.getElementById("only").checked')).should.be.true();
			// exactly the changed parts: the groove, and the lever, refused after the change
			var got = await p.value(options);
			got.length.should.equal(1);
			got[0][0].should.equal(docs[1].name);
			got[0][1].length.should.equal(2);
			got[0][1][0].should.equal('● groove — changed: volume');
			got[0][1][1].should.startWith('● lever — changed: ');
			got[0][1][1].should.containEql('refused');
			(await p.value('document.getElementById("pos").textContent')).should.equal('1 of 2 changed');
			// as the page opens: the first changed part, with Before and After, fits the phone's screen
			(await p.value('document.querySelector("#when").hidden')).should.be.false();
			await fits();
			// every part, by document: the document with a change first, its changed part first
			await p.value('(() => { const c = document.getElementById("only"); c.click(); })()');
			got = await p.value(options);
			got.map(function (g) { return g[0]; }).should.eql([ docs[1].name, docs[0].name ]);
			got[0][1].slice(0, 1).concat(got[0][1].slice(2)).should.eql([ '● groove — changed: volume', 'tube' ]);
			got[0][1][1].should.startWith('● lever');
			got[1][1].should.eql([ 'cone' ]);
			(await p.value('document.querySelectorAll("#pick option").length')).should.equal(docs[0].outputs.length + docs[1].outputs.length);
			// previous and next step through that order
			(await p.value('document.getElementById("prev").disabled')).should.be.true();
			var seen = [];
			for (var i = 0; i < 4; i++) {
				seen.push(await p.value('document.querySelector("#info h2").textContent'));
				if (i < 3) await p.value('document.getElementById("next").click()');
			}
			seen.should.eql([ docs[1].name + ' · groove (after)', docs[1].name + ' · lever (after)', docs[1].name + ' · tube', docs[0].name + ' · cone' ]);
			(await p.value('document.getElementById("next").disabled')).should.be.true();
			(await p.value('document.getElementById("pos").textContent')).should.equal('4 of 4');
			await p.value('document.getElementById("prev").click()');
			(await p.value('document.querySelector("#info h2").textContent')).should.equal(docs[1].name + ' · tube');
			await fits();
			// the refused lever: its refusal after, and its part before
			await p.value('document.getElementById("prev").click()');
			(await p.value('document.querySelector("#info .no").textContent')).should.equal('the lever is refused');
			await p.value('document.querySelector("#when button[data-w=before]").click()');
			(await p.value('document.querySelector("#info h2").textContent')).should.equal(docs[1].name + ' · lever (before)');
			(await p.value('document.querySelector("#info details.faces summary").textContent')).should.match(/^\d+ faces ▸$/);
			p.logs.should.eql([]);
		} finally { await p.close(); }
	});
});

// The configurator band's view (#427): it draws the analysis mesh, which has no face per triangle, so its normals are
// split where neighbouring triangles turn by more than CREASE_DEGREES (creases.mjs): flat faces stay flat up to their
// edges, and a curved face stays smooth.
describe('check pages: the configurator view\'s sharp edges (#427)', function () {
	var C;
	before(async function () { C = await mod('creases.mjs'); });
	var meshOf = function (node) {
		var m = new Graph().evaluate({ version : 2, nodes : { p : node }, outputs : { part : '@p' } }, { output : 'part' }).result.mesh;
		var pos = new Float32Array(m.vertices.flat()), idx = new Uint32Array(m.triangles.flat());
		return { m : m, c : C.creased(pos, idx) };
	};
	var unit = function (a) { var l = Math.hypot(a[0], a[1], a[2]); return [ a[0] / l, a[1] / l, a[2] / l ]; };
	var normalOf = function (P, t) {
		var a = [ 0, 1, 2 ].map(function (j) { return [ P[9 * t + 3 * j], P[9 * t + 3 * j + 1], P[9 * t + 3 * j + 2] ]; });
		var u = [ a[1][0] - a[0][0], a[1][1] - a[0][1], a[1][2] - a[0][2] ], v = [ a[2][0] - a[0][0], a[2][1] - a[0][1], a[2][2] - a[0][2] ];
		return unit([ u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0] ]);
	};

	it('gives every corner of a box its own face\'s normal, so each of the twelve edges is sharp', function () {
		var got = meshOf({ type : 'primitive/box', in : { width : 40, depth : 30, height : 10 } }), c = got.c, n = c.positions.length / 9;
		n.should.equal(got.m.triangles.length);
		for (var t = 0; t < n; t++) {
			var f = normalOf(c.positions, t);
			for (var j = 0; j < 3; j++) for (var k = 0; k < 3; k++) c.normals[9 * t + 3 * j + k].should.be.approximately(f[k], 1e-6);
		}
	});

	it('gives a cylinder radial normals on its side, within 6° of the exact surface normal, and its caps ±z', function () {
		var got = meshOf({ type : 'primitive/cylinder', in : { radius : 10, height : 20 } }), c = got.c, n = c.positions.length / 9, side = 0, caps = 0;
		for (var t = 0; t < n; t++) {
			var f = normalOf(c.positions, t);
			for (var j = 0; j < 3; j++) {
				var o = 9 * t + 3 * j, N = [ c.normals[o], c.normals[o + 1], c.normals[o + 2] ];
				if (Math.abs(f[2]) > 0.99) { caps++; N[0].should.be.approximately(0, 1e-6); N[1].should.be.approximately(0, 1e-6); N[2].should.be.approximately(Math.sign(f[2]), 1e-6); continue; }
				side++;
				var r = unit([ c.positions[o], c.positions[o + 1], 0 ]);
				(Math.acos(Math.min(1, N[0] * r[0] + N[1] * r[1] + N[2] * r[2])) * 180 / Math.PI).should.be.below(6);
			}
		}
		side.should.be.above(0);
		caps.should.be.above(0);
	});
});

// The header's links and the contents (#485): the pull request's number at the end of the title, linked to it, the
// issues just below with the titles GitHub gives, and one link per band left on the page, each band linking back up.
// GitHub is never called here: `linksOf` reads a stub, and the pages carry the links it returned.
describe('check pages: the header\'s links and contents (#485)', function () {
	var B, D, Drive, measured, THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', three;
	// GitHub's answers, as `gh api` gives them, for a few numbers of a made-up repository
	var GH = {
		'repos/o/r/pulls/12' : { number : 12, title : 'Draw the links' },
		'repos/o/r/issues/7' : { number : 7, title : 'Check pages: links' },
		'repos/o/r/issues/9' : { number : 9, title : 'A second issue' },
		'repos/o/r/issues/12' : { number : 12, title : 'Draw the links', pull_request : {} },
	};
	var get = function (p) { if (!(p in GH)) throw new Error('HTTP 404: Not Found'); return GH[p]; };

	before(async function () {
		this.timeout(60000);
		B = await mod('build.mjs');
		D = await mod('data.mjs');
		Drive = await mod('configurator-drive.mjs');
		measured = { commit : D.commitOf(root), before : null, docs : D.collect(await D.load(root), [ { file : FIXTURE, doc : read(FIXTURE) } ]) };
		three = require('esbuild').buildSync({ stdin : { contents : "export * from 'three';", resolveDir : root }, bundle : true, format : 'iife', globalName : 'THREE', write : false, minify : true }).outputFiles[0].text;
	});

	it('reads the pull request and the issues from GitHub with their titles, and refuses a number GitHub does not know, an issue that is a pull request and a repository that is not one', function () {
		B.linksOf({ repo : 'o/r', pr : '#12', issues : [ 7, '#9', '7' ] }, get).should.eql({ repo : 'o/r', pr : { number : 12, title : 'Draw the links' }, issues : [ { number : 7, title : 'Check pages: links' }, { number : 9, title : 'A second issue' } ] });
		B.linksOf({ repo : 'o/r' }, get).should.eql({ repo : 'o/r', pr : null, issues : [] });
		(function () { B.linksOf({ repo : 'o/r', pr : 13 }, get); }).should.throw(/GitHub knows no pull request #13 in o\/r \(HTTP 404/);
		(function () { B.linksOf({ repo : 'o/r', issues : [ 8 ] }, get); }).should.throw(/GitHub knows no issue #8 in o\/r/);
		(function () { B.linksOf({ repo : 'o/r', issues : [ 12 ] }, get); }).should.throw(/#12 in o\/r is a pull request, not an issue/);
		(function () { B.linksOf({ repo : 'o/r', pr : 'twelve' }, get); }).should.throw(/is not a number/);
		(function () { B.linksOf({ repo : 'javascript:alert(1)//x', pr : 12 }, get); }).should.throw(/not a GitHub repository/);
		(function () { B.linksOf({ repo : null, pr : 12 }, get); }).should.throw(/give --repo/);
		[ 'https://github.com/smor/nurbs-ts', 'https://github.com/smor/nurbs-ts.git', 'git@github.com:smor/nurbs-ts.git', 'ssh://git@github.com/smor/nurbs-ts/' ].forEach(function (u) { B.githubRepoOfUrl(u).should.equal('smor/nurbs-ts', u); });
		[ 'git@github-smor:smor/nurbs-ts.git', 'https://gitlab.com/smor/nurbs-ts', 'https://github.com/smor' ].forEach(function (u) { (B.githubRepoOfUrl(u) === null).should.be.true(u); });
	});

	it('takes the links from --pr and --issue over the texts, from the texts alone, keeps the links of reused data when neither gives any, and refuses texts whose issues are not a list', function () {
		var reused = { repo : 'o/r', pr : { number : 12, title : 'Draw the links' }, issues : [] };
		B.headerLinks({ pr : '12', issues : [ '9' ], texts : { pr : 99, issues : [ 98 ] }, repo : 'o/r' }, get).should.eql({ repo : 'o/r', pr : { number : 12, title : 'Draw the links' }, issues : [ { number : 9, title : 'A second issue' } ] });
		B.headerLinks({ pr : null, issues : [], texts : { pr : 12, issues : [ 7 ] }, repo : 'o/r' }, get).should.eql({ repo : 'o/r', pr : { number : 12, title : 'Draw the links' }, issues : [ { number : 7, title : 'Check pages: links' } ] });
		B.headerLinks({ texts : { issues : [ 7 ] }, repo : 'o/r' }, get).should.eql({ repo : 'o/r', pr : null, issues : [ { number : 7, title : 'Check pages: links' } ] });
		B.headerLinks({ texts : {}, reused : reused, repo : 'o/r' }, get).should.equal(reused);
		B.headerLinks({ issues : [ '7' ], texts : {}, reused : reused, repo : 'o/r' }, get).should.eql({ repo : 'o/r', pr : null, issues : [ { number : 7, title : 'Check pages: links' } ] });
		B.headerLinks({ texts : {}, reused : null, repo : null }, get).should.eql({ repo : null, pr : null, issues : [] });
		(function () { B.headerLinks({ texts : { issues : 7 }, repo : 'o/r' }, get); }).should.throw(/"issues" must be a list/);
		(function () { B.headerLinks({ pr : '13', texts : {}, repo : 'o/r' }, get); }).should.throw(/no pull request #13/);
	});

	it('puts the pull request\'s number in the static title, escaped with the rest', function () {
		var links = B.linksOf({ repo : 'o/r', pr : 12, issues : [ 7 ] }, get);
		B.page(Object.assign({}, measured, { links : links }), { title : 'A & B' }).should.containEql('<title>A &amp; B (#12)</title>');
		B.page(measured, { title : 'A & B' }).should.containEql('<title>A &amp; B</title>');
	});

	var open = async function (data, texts) {
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-toc-')), file = path.join(dir, 'page.html');
		fs.writeFileSync(file, B.page(data, texts));
		var p = await Drive.openPage(file, { width : 390, height : 844, mobile : true, serve : { [THREE_URL] : { body : three, type : 'text/javascript' } } });
		var close = p.close;
		p.close = async function () { await close(); fs.rmSync(dir, { recursive : true, force : true }); };
		// the page's last script, the header's, has run once the document has loaded
		for (var i = 0; i < 400 && !(await p.value('document.readyState === "complete"').catch(function () { return false; })); i++) await new Promise(function (r) { setTimeout(r, 50); });
		return p;
	};
	// what the header and the contents show, read from the page; `bands` are the bands a reader can see, in page order
	var READ = '(() => { const h1 = document.getElementById("title"), a = h1.querySelector("a.pr"); return {'
		+ ' title: h1.textContent, doc: document.title, pr: a ? a.getAttribute("href") : null,'
		+ ' issues: document.getElementById("issues").hidden ? null : document.getElementById("issues").textContent,'
		+ ' issueLinks: [...document.querySelectorAll("#issues a")].map(x => x.getAttribute("href")),'
		+ ' toc: [...document.querySelectorAll("#toc-list a")].map(x => [ x.getAttribute("href"), x.textContent ]),'
		+ ' bands: [...document.querySelectorAll("section.band")].filter(b => b.offsetParent !== null).map(b => b.id),'
		+ ' ups: [...document.querySelectorAll("section.band a.up")].filter(x => x.offsetParent !== null).map(x => x.closest("section").id),'
		+ ' tocBottom: document.getElementById("toc").getBoundingClientRect().bottom, height: innerHeight, wide: document.documentElement.scrollWidth }; })()';
	// taps each entry of the contents: its band's title comes on screen near the top, or as high as the page's end lets
	// it, and the band's link back up brings the contents on screen again
	var tapEach = async function (p, ids) {
		for (var id of ids) {
			var at = await p.value('(() => { scrollTo(0, 0); document.querySelector("#toc-list a[href=\\"#' + id + '\\"]").click(); const t = document.querySelector("#' + id + ' h2").getBoundingClientRect(); return { top: t.top, bottom: t.bottom, end: Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight }; })()');
			at.top.should.be.aboveOrEqual(0, id);
			if (!at.end) at.top.should.be.belowOrEqual(80, id);
			at.bottom.should.be.belowOrEqual(844, id);
			var back = await p.value('(() => { document.querySelector("#' + id + ' a.up").click(); const t = document.getElementById("toc").getBoundingClientRect(); return { top: t.top, bottom: t.bottom }; })()');
			back.top.should.be.aboveOrEqual(0, id);
			back.bottom.should.be.belowOrEqual(844, id);
		}
	};

	it('on a 390 by 844 phone: ends the title with "(#12)" linked to the pull request, lists the issues below it, gives one entry per band shown, in order, each reached in one tap and left in one more, with nothing wider than the screen @slow', async function () {
		this.timeout(60000);
		var links = B.linksOf({ repo : 'o/r', pr : 12, issues : [ 7, 9 ] }, get);
		var finding = 'A finding of the usual length, three plain sentences that say what was seen. The second says why it matters. The third says what changed for the owner.';
		var p = await open(Object.assign({}, measured, { links : links }), { title : 'The links of the check page', finding : finding });
		try {
			var r = await p.value(READ);
			r.title.should.equal('The links of the check page (#12)');
			r.doc.should.equal('The links of the check page (#12)');
			r.pr.should.equal('https://github.com/o/r/pull/12');
			r.issues.should.equal('Fixes #7: Check pages: linksFixes #9: A second issue');
			r.issueLinks.should.eql([ 'https://github.com/o/r/issues/7', 'https://github.com/o/r/issues/9' ]);
			// this page has the viewer, the parts and the notes, and no speed, configurator, pictures or change band
			r.bands.should.eql([ 'viewer-band', 'parts-band', 'notes-band' ]);
			r.toc.should.eql([ [ '#viewer-band', 'Turn the parts' ], [ '#parts-band', 'Parts, measured' ], [ '#notes-band', 'Not checked, verdict, gate' ] ]);
			r.ups.should.eql(r.bands);
			r.tocBottom.should.be.belowOrEqual(r.height);
			r.wide.should.be.belowOrEqual(390);
			await tapEach(p, r.bands);
			p.logs.should.eql([]);
		} finally { await p.close(); }
	});

	it('on a docs-only page with no pull request yet: says so in the title, shows no issue line, and lists only the change and the notes @slow', async function () {
		this.timeout(60000);
		var data = { commit : D.commitOf(root), before : null, sameCommit : false, gate : null, docs : [], links : { repo : null, pr : null, issues : [] },
			change : { onto : 'origin/main', base : D.commitOf(root), files : [ { file : 'docs/check-pages.md', added : 3, removed : 1 } ], parts : false } };
		var p = await open(data, { title : 'Docs only' });
		try {
			var r = await p.value(READ);
			r.title.should.equal('Docs only (no pull request yet)');
			r.doc.should.equal('Docs only');
			should(r.pr).be.null();
			should(r.issues).be.null();
			r.bands.should.eql([ 'change-band', 'notes-band' ]);
			r.toc.map(function (t) { return t[0]; }).should.eql([ '#change-band', '#notes-band' ]);
			r.ups.should.eql(r.bands);
			r.wide.should.be.belowOrEqual(390);
			await tapEach(p, r.bands);
			p.logs.should.eql([]);
		} finally { await p.close(); }
	});

	// the owner's decision, 2026-12-17: CodeRabbit runs only on a pull request labelled `coderabbit`; a suggestion from
	// the builder is shown at the top, framed, above the contents and on the first screen of a phone
	it('shows a CodeRabbit suggestion just below the issue line, on the first screen, linked to the pull request, and nothing without one @slow', async function () {
		this.timeout(60000);
		var links = B.linksOf({ repo : 'o/r', pr : 12, issues : [ 7 ] }, get);
		var why = 'The change moves a tolerance in the Boolean\'s seam test.';
		var ASK = '(() => { const a = document.getElementById("coderabbit"), r = a.getBoundingClientRect(); return { hidden: a.hidden, text: a.textContent,'
			+ ' links: [...a.querySelectorAll("a")].map(x => x.getAttribute("href")), top: r.top, bottom: r.bottom,'
			+ ' issuesBottom: document.getElementById("issues").getBoundingClientRect().bottom, tocTop: document.getElementById("toc").getBoundingClientRect().top }; })()';
		var p = await open(Object.assign({}, measured, { links : links }), { title : 'A suggestion', coderabbit : why });
		try {
			var r = await p.value(ASK);
			r.hidden.should.be.false();
			r.text.should.equal('\u{1F407} CodeRabbit suggested: ' + why + ' To ask for its review, add the label "coderabbit" to the pull request #12.');
			r.links.should.eql([ 'https://github.com/o/r/pull/12' ]);
			r.top.should.be.aboveOrEqual(r.issuesBottom);
			r.bottom.should.be.belowOrEqual(r.tocTop);
			r.bottom.should.be.belowOrEqual(844);
			p.logs.should.eql([]);
		} finally { await p.close(); }
		var q = await open(Object.assign({}, measured, { links : links }), { title : 'No suggestion' });
		try {
			var none = await q.value(ASK);
			none.hidden.should.be.true();
			none.text.should.equal('');
		} finally { await q.close(); }
	});
});
