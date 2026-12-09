var should = require('should');
var fs = require('fs');
var path = require('path');
var url = require('url');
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

	it('builds a page whose data cannot close its script element, and reads back equal', function () {
		var texts = { title : 'A <b>title</b> & </script><script>alert(1)</script>', finding : '</SCRIPT> <!-- $& $1' };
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
