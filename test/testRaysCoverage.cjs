var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');

// The exact view by rays, slice 3 (#650, plan 03-02): how many of the editor's sample parts the rays draw, counted on
// the plans themselves (no GPU): every output of every document the Samples menu lists (editor/samples.ts, read as the
// menu reads it), its preview tree (Model.previewTree) and its ray plan (RayPlans.plan) within 1,000 vec4 of uniforms (of the
// 1,024 a fragment shader gets on Metal through ANGLE, the GPUs this editor is used on; WebGL 2 promises 224). The parts not
// drawn are listed with the kernel's reason, so that the list only shrinks: a part that was drawn and is no longer fails
// here. The menu's built-in "Box less a cone, rounded" (editor/sample.ts) is a round, which waits for the exact part by
// decision (D-01 of the milestone), and is not in a JSON document; it is not counted. Drawing them on a GPU is checked
// by hand on Metal (the phase's SUMMARY) and in Chrome's software GPU by test/testRayDraw.cjs.

var ROOT = path.join(__dirname, '..');
// what the editor gives a plan on that device: 1,024 less the ray view's own 24 (RAY_OWN_VECTORS of @nurbs-ts/draw-three)
var VECTORS = 1000;

// every document the menu lists, read from editor/samples.ts as the menu imports them
var menuFiles = function () {
	var menu = fs.readFileSync(path.join(ROOT, 'editor/samples.ts'), 'utf8'), files = [], m, re = /^import \w+ from "\.\/(samples\/[^"]+\.json)";$|^import \w+ from "\.\.\/(test\/[^"]+\.json)";$/gm;
	while ((m = re.exec(menu)) != null) files.push(m[1] != null ? 'editor/' + m[1] : m[2]);
	return files;
};
// how many of the documents' parts the rays draw, and why each other one is not drawn
var count = function (files) {
	var g = new lib.Graph(), drawn = 0, total = 0, missed = [];
	files.forEach(function (f) {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
		Object.keys(doc.outputs).forEach(function (out) {
			total++;
			var tree = g.previewTree(doc, { output : out });
			var plan = tree.unsupported != null ? tree : lib.RayPlans.plan(tree, { maxVectors : VECTORS });
			if (plan.unsupported == null) { drawn++; return; }
			missed.push(path.basename(f) + ' ' + out + ': "' + plan.feature + '", ' + plan.unsupported);
		});
	});
	console.log('      ' + drawn + ' of ' + total + ' sample parts drawn by rays' + (missed.length > 0 ? '; not drawn:\n        ' + missed.join('\n        ') : ''));
	return { drawn : drawn, total : total, missed : missed };
};
var POTTERY = 'editor/samples/ceramics/italy-by-period.graph.json';

describe('the samples the rays draw (#650)', function () {
	this.timeout(300000);

	it('the menu lists 15 documents; besides the pottery, the rays draw 19 of their 24 parts within ' + VECTORS + ' vec4, and the 5 they do not are the pipes, each named', function () {
		var files = menuFiles();
		files.length.should.equal(15);
		files.should.containEql(POTTERY);
		var c = count(files.filter(function (f) { return f != POTTERY; }));
		c.total.should.equal(24);
		c.drawn.should.be.aboveOrEqual(19);
		c.missed.should.eql([
			'art-nouveau-vase.graph.json vase: "handle", a pipe has no formula for a preview yet',
			'vine-column.graph.json column: "v1", a pipe has no formula for a preview yet',
			'fern-sprout.graph.json sprout: "frond", a pipe has no formula for a preview yet',
			'tulip-lamp.graph.json lamp: "stem", a pipe has no formula for a preview yet',
			'helix-frames.graph.json tube: "tube", a pipe has no formula for a preview yet',
		]);
	});

	it('the rays draw all 73 pots of the pottery within ' + VECTORS + ' vec4: 92 of the menu\'s 97 parts in all @slow', function () {
		var c = count([POTTERY]);
		c.total.should.equal(73);
		c.missed.should.eql([]);
	});

	// the wider corpus (D-05 of the phase): every *.graph.json under editor/samples and test/fixtures, each output
	it('across every sample and fixture document, the rays draw at least 304 of their 366 outputs, the others listed with why @slow', function () {
		var files = [];
		var walk = function (d) {
			fs.readdirSync(path.join(ROOT, d)).sort().forEach(function (n) {
				var p = d + '/' + n;
				if (fs.statSync(path.join(ROOT, p)).isDirectory()) walk(p);
				else if (/\.graph\.json$/.test(n)) files.push(p);
			});
		};
		walk('editor/samples'); walk('test/fixtures');
		var g = new lib.Graph(), total = 0, drawn = 0, why = {};
		files.forEach(function (f) {
			var doc = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')), outs = doc.outputs != null ? Object.keys(doc.outputs) : [null];
			outs.forEach(function (o) {
				total++;
				var r;
				// (a document a fixture keeps for a refusal, or whose components come from elsewhere, throws: counted as not drawn)
				try { var t = g.previewTree(doc, o == null ? {} : { output : o }); r = t.unsupported != null ? t.unsupported : lib.RayPlans.plan(t, { maxVectors : VECTORS }).unsupported; }
				catch (e) { r = 'not read: ' + e.message; }
				if (r == null) { drawn++; return; }
				var k = r.replace(/"[^"]*"/g, '"…"');
				(why[k] = why[k] || []).push(path.basename(f) + (o == null ? '' : ' ' + o));
			});
		});
		console.log('      ' + files.length + ' documents, ' + drawn + ' of ' + total + ' outputs drawn by rays; not drawn:\n'
			+ Object.keys(why).map(function (k) { return '        ' + why[k].length + ' ' + k + ': ' + why[k].join(', '); }).join('\n'));
		total.should.equal(366);
		drawn.should.be.aboveOrEqual(304);
	});
});
