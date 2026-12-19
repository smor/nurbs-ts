// The TV stand Vivatech (#620): the SolidCraft design of the same name, rebuilt as a graph of sketches and Booleans
// (docs/samples/support-tv-vivatech.md). The spec reads its frozen copy in test/fixtures/support-tv, never the editor's
// gallery (#623). It checks:
// - the owner's rule: every dependency is a visible wire (no expression names another node or parameter);
// - that this finished sample sets no node aside (a check for this purpose only: a graph may set nodes aside, #627);
// - at the defaults, each part's exact volume, bounding box and body count against SolidCraft;
// - the assembly: two bodies, its volume their sum, the gap moving only the stand;
// - a second setting against values worked out by hand;
// - every slider at both ends of its range: each part it changes stays one closed body of the same genus, as the kernel
//   and manifold-3d both say.
var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');

var FILE = path.join(__dirname, 'fixtures', 'support-tv', 'support-tv-vivatech.graph.json');
var read = function () { return JSON.parse(fs.readFileSync(FILE, 'utf8')); };

// SolidCraft's exact volumes (mm³) and bounding boxes (mm) of the three bodies, read from the design on 2026-12-18
var SOLIDCRAFT = {
	support : { volume : 15624.685388883767, min : [-120.8, -1.3, -5.7], max : [0, 53.2196152689548, 11.4] },
	facade : { volume : 63684.529720432365, min : [-126.1, -64.511629116, -33.7], max : [-14.1, -17.511629116, 27.3] },
	attache : { volume : 1826.4375, min : [-81.93, -29.8, -5.7], max : [-58.27, -1.3, -2.7] }
};
// the exact volume is measured on the B-rep with ShellBuilder at TOLERANCE; at that tolerance it differs from the
// measure at 1e-6 by 3e-4 mm³ on the stand (15624.68565 against 15624.68534), so volumes are compared to VOLUME_TOL
var TOLERANCE = 1e-4, VOLUME_TOL = 1e-3;
// SolidCraft gives its boxes to 1e-9 mm; the planar extremes of the mesh are the exact ones
var BOX_TOL = 1e-6;
// the clip's plate is 3 mm thick (z from -5.7 to -2.7), and its centre line is x = -70.1, the rail's
var CLIP_THICKNESS = 3, RAIL_X = -70.1;
// the window is cut WINDOW_HEIGHT - 1 = 3.01 mm deep, not 3: at 3 its floor is tangent to the web's 2 mm fillet, which the
// kernel cannot yet build (docs/samples/support-tv-vivatech.md). Its volume at 3 is extrapolated from 3.01, 3.02 and 3.03
// by a parabola; near the tangency the cut grows like a power 3/2 of the depth, so the parabola misses by 0.0033 mm³
// (a cubic through 3.04 too, by 0.0022): EXTRAPOLATION_TOL bounds that residue, far below what a wrong cut would remove.
// The margin is narrow: each volume is measured to about 2e-4 mm³ at TOLERANCE, and the formula weighs the three by up to
// 7, so a change in how the kernel measures volumes may need this bound looked at again, never widened to pass
var WINDOW_HEIGHT = 4.01, EXTRAPOLATION_TOL = 5e-3;

var exactVolume = function (r) { return lib.ShellBuilder.volume(lib.ShellBuilder.fromResult(r.result, { tolerance : TOLERANCE }), 12); };
// one evaluation: the exact volume, the mesh's box, its bodies, and the kernel's verdict on closedness and genus
var measure = function (doc, output, set) {
	var r = new lib.Graph().evaluate(doc, { output : output, set : set || {} }), m = r.result.mesh, box = m.boundingBox();
	return { volume : exactVolume(r), min : box.min, max : box.max, bodies : m.pieces().length, mesh : m,
		closed : r.result.report.manifold.closedManifold, genus : r.result.report.manifold.genus };
};
var near = function (a, b, tol, what) { Math.abs(a - b).should.be.below(tol, what + ': ' + a + ' against ' + b); };
var nearBox = function (got, want, what) {
	for (var i = 0; i < 3; i++) { near(got.min[i], want.min[i], BOX_TOL, what + ' min[' + i + ']'); near(got.max[i], want.max[i], BOX_TOL, what + ' max[' + i + ']'); }
};

var wasm;
before(async function () {
	var Module = (await import('manifold-3d')).default;
	wasm = await Module();
	wasm.setup();
});
// manifold-3d's own verdict: a mesh it accepts with no error, and its genus
var manifold = function (mesh) { return new wasm.Manifold(new wasm.Mesh(mesh.toManifoldMesh())); };
var closedFor = function (m, genus, what) {
	m.closed.should.be.true(what + ' is a closed 2-manifold');
	m.genus.should.equal(genus, what + ' genus');
	var mm = manifold(m.mesh);
	mm.status().should.equal('NoError', what + ' (manifold-3d)');
	mm.genus().should.equal(genus, what + ' genus (manifold-3d)');
};

/**
 * The dependencies of a graph that are not visible wires (the owner's rule on #620), as messages; empty when there are
 * none. A wire is an input written "@id" or "@id.port" naming a node of the graph. So:
 * - an input that holds any other text is an expression, a hidden link;
 * - a sketch dimension may be an expression, but only over its own sketch's parameters, and each of those parameters
 *   must be wired;
 * - an output is a wire to a node.
 * A node that feeds nothing is no hidden link: a graph may set things aside (the owner's decision of 2026-12-19, #627).
 */
function hiddenLinks(doc) {
	var out = [];
	var REF = /^@([A-Za-z_][A-Za-z0-9_]*)(?:\.[A-Za-z_][A-Za-z0-9_ -]*)?$/;
	var walk = function (id, where, v) {
		if (typeof v == 'string') {
			var m = REF.exec(v);
			if (m == null) out.push(id + '.' + where + ' holds "' + v + '", not a wire');
			else if (doc.nodes[m[1]] == null) out.push(id + '.' + where + ' names "' + m[1] + '", which is no node');
			
		} else if (Array.isArray(v)) v.forEach(function (x, i) { walk(id, where + '[' + i + ']', x); });
		else if (v != null && typeof v == 'object') Object.keys(v).forEach(function (k) { walk(id, where + '.' + k, v[k]); });
	};
	Object.keys(doc.nodes).forEach(function (id) {
		var n = doc.nodes[id];
		Object.keys(n.in || {}).forEach(function (k) { walk(id, k, n.in[k]); });
		if (n.type != 'sketch') return;
		var params = n.sketch.params || {};
		Object.keys(params).forEach(function (p) {
			if (typeof (n.in || {})[p] != 'string') out.push(id + ': the parameter "' + p + '" is not wired');
		});
		n.sketch.constraints.forEach(function (c) {
			if (typeof c.value != 'string') return;
			lib.Expr.names(c.value).forEach(function (name) {
				if (!Object.prototype.hasOwnProperty.call(params, name)) out.push(id + '.' + (c.id || c.kind) + ': "' + c.value + '" reads "' + name + '", which is not a parameter of its sketch');
			});
		});
	});
	Object.keys(doc.outputs).forEach(function (o) {
		var m = REF.exec(doc.outputs[o]);
		if (m == null || doc.nodes[m[1]] == null) out.push('the output "' + o + '" is "' + doc.outputs[o] + '", not a wire to a node');
	});
	return out;
}

/**
 * The nodes that feed no other node and are no output, as messages. This is no rule of graphs: a work in progress may
 * set nodes aside, and that is the user's right (the owner's decision of 2026-12-19). It is a check for one purpose,
 * "finished", which a future graph checker offers as an option (#627); this sample is finished, so it applies here.
 */
function setAside(doc) {
	var used = new Set(), REF = /^@([A-Za-z_][A-Za-z0-9_]*)/;
	var walk = function (v) {
		if (typeof v == 'string') { var m = REF.exec(v); if (m != null) used.add(m[1]); }
		else if (Array.isArray(v)) v.forEach(walk);
		else if (v != null && typeof v == 'object') Object.keys(v).forEach(function (k) { walk(v[k]); });
	};
	Object.keys(doc.nodes).forEach(function (id) { walk(doc.nodes[id].in || {}); });
	Object.keys(doc.outputs).forEach(function (o) { walk(doc.outputs[o]); });
	return Object.keys(doc.nodes).filter(function (id) { return !used.has(id); }).map(function (id) { return id + ' feeds no node and is no output'; });
}

describe('TV stand Vivatech, rebuilt from SolidCraft (#620)', function () {
	this.timeout(budget(240000));

	describe('every dependency is a visible wire', function () {
		it('the graph holds no hidden link: every input is a wire, every computed dimension reads only its sketch\'s wired parameters, and every output is a wire to a node', function () {
			var doc = read();
			Object.keys(doc.nodes).length.should.equal(61);
			hiddenLinks(doc).should.eql([]);
			// the computed dimensions are there, and the check reads them: the clip's width is r - 2m
			var widths = doc.nodes.attache_section.sketch.constraints.filter(function (c) { return c.value === 'r - 2*m'; });
			widths.length.should.equal(1);
		});

		it('fails on a link written as an expression, on a dimension that reads a name its sketch does not wire, on an unwired parameter, on an expression node and on an output that is no wire', function () {
			var doc = read();
			doc.nodes.attache_rail.in.height = 'longueur_attache + 1';
			hiddenLinks(doc).should.eql(['attache_rail.height holds "longueur_attache + 1", not a wire']);

			doc = read();
			var c = doc.nodes.attache_section.sketch.constraints.find(function (x) { return x.value === 'r - 2*m'; });
			c.value = 'largeur_rail - 2*m';
			hiddenLinks(doc).should.eql(['attache_section.' + c.id + ': "largeur_rail - 2*m" reads "largeur_rail", which is not a parameter of its sketch']);

			doc = read();
			delete doc.nodes.attache_section.in.ep;
			hiddenLinks(doc).should.eql(['attache_section: the parameter "ep" is not wired']);

			// a node set aside is no hidden link
			doc = read();
			doc.nodes.orphan = { type : 'number', in : { value : 1 } };
			hiddenLinks(doc).should.eql([]);

			// an expression node holds its formula as text: the link it makes to largeur_rail is no wire
			doc = read();
			doc.nodes.demi_rail = { type : 'expression', in : { expr : 'largeur_rail / 2' } };
			doc.nodes.attache_rail.in.height = '@demi_rail';
			hiddenLinks(doc).should.eql(['demi_rail.expr holds "largeur_rail / 2", not a wire']);

			doc = read();
			doc.outputs.facade = 'facade';
			hiddenLinks(doc).should.eql(['the output "facade" is "facade", not a wire to a node']);
		});
	});

	describe('the sample is finished: it sets no node aside (a check for this purpose, not a rule of graphs, #627)', function () {
		it('every node feeds another or is an output', function () {
			setAside(read()).should.eql([]);
		});

		it('points out a node set aside, which a work in progress may hold', function () {
			var doc = read();
			doc.nodes.orphan = { type : 'number', in : { value : 1 } };
			setAside(doc).should.eql(['orphan feeds no node and is no output']);
		});
	});

	// The tests below take well under 3 s each, but their before hook builds every part (about 25 s). They keep the @slow
	// tag, so that the fast level, which skips them, never runs the hook (test/README.md, "@slow").
	describe('at the defaults, against SolidCraft', function () {
		var doc, parts = {};
		before(function () {
			this.timeout(budget(240000));
			doc = read();
			// the stand without its clip is not an output: read it from its node, as SolidCraft has it
			doc.outputs.support_seul = '@support';
			['support_seul', 'attache', 'facade', 'support'].forEach(function (o) { parts[o] = measure(doc, o); });
			// the façade with its window cut 3.02 and 3.03 mm deep, for the extrapolation to 3
			parts.deeper = [WINDOW_HEIGHT + 0.01, WINDOW_HEIGHT + 0.02].map(function (h) {
				var d = read(); d.nodes.facade_fenetre.in.height = h;
				return measure(d, 'facade').volume;
			});
		});

		it('the stand without its clip has SolidCraft\'s exact volume and box: one closed body of genus 3 @slow', function () {
			var p = parts.support_seul;
			near(p.volume, SOLIDCRAFT.support.volume, VOLUME_TOL, 'volume');
			nearBox(p, SOLIDCRAFT.support, 'stand');
			p.bodies.should.equal(1);
			closedFor(p, 3, 'the stand');
		});

		it('the clip has SolidCraft\'s exact volume and box: one closed body of genus 0 @slow', function () {
			var p = parts.attache;
			near(p.volume, SOLIDCRAFT.attache.volume, VOLUME_TOL, 'volume');
			nearBox(p, SOLIDCRAFT.attache, 'clip');
			p.bodies.should.equal(1);
			closedFor(p, 0, 'the clip');
		});

		it('the façade has SolidCraft\'s box, and its volume, extrapolated to a window 3 mm deep, is SolidCraft\'s: one closed body of genus 1 @slow', function () {
			doc.nodes.facade_fenetre.in.height.should.equal(WINDOW_HEIGHT);
			var p = parts.facade, v = [p.volume, parts.deeper[0], parts.deeper[1]];
			// the parabola through depths 3.01, 3.02, 3.03 (steps of 0.01), at 3.00: Newton's backward step, 3 v0 - 3 v1 + v2
			near(3 * v[0] - 3 * v[1] + v[2], SOLIDCRAFT.facade.volume, EXTRAPOLATION_TOL, 'volume extrapolated to a window 3 mm deep');
			// and each extra 0.01 mm of depth removes some material, so the façade as built is below SolidCraft's
			p.volume.should.be.below(SOLIDCRAFT.facade.volume);
			nearBox(p, SOLIDCRAFT.facade, 'façade');
			p.bodies.should.equal(1);
			closedFor(p, 1, 'the façade');
		});

		it('the stand with its clip is one closed body of genus 3, whose volume is the sum of the two and whose box spans both @slow', function () {
			var p = parts.support;
			near(p.volume, parts.support_seul.volume + parts.attache.volume, VOLUME_TOL, 'volume');
			nearBox(p, { min : [SOLIDCRAFT.support.min[0], SOLIDCRAFT.attache.min[1], SOLIDCRAFT.support.min[2]], max : SOLIDCRAFT.support.max }, 'stand with its clip');
			p.bodies.should.equal(1);
			closedFor(p, 3, 'the stand with its clip');
		});
	});

	it('the assembly shows the façade and the stand: two bodies whose volume is their sum, and the gap moves the stand only @slow', function () {
		var doc = read(), facade = measure(doc, 'facade').volume, stand = measure(doc, 'support').volume;
		[15, 80].forEach(function (gap) {
			var a = measure(doc, 'assemblage', { separation : gap });
			a.bodies.should.equal(2, 'gap ' + gap);
			near(a.volume, facade + stand, VOLUME_TOL, 'gap ' + gap + ' volume');
			// the façade keeps its place (the lowest y), the stand moves by the gap (the highest y)
			near(a.min[1], SOLIDCRAFT.facade.min[1], BOX_TOL, 'gap ' + gap + ' min y');
			near(a.max[1], SOLIDCRAFT.support.max[1] + gap, BOX_TOL, 'gap ' + gap + ' max y');
			// two bodies: the kernel's genus is the Euler figure of the whole, 1 - n + the sum of the bodies' genera,
			// here 1 - 2 + (1 + 3) = 3 for the façade (genus 1) and the stand (genus 3)
			closedFor(a, 3, 'the assembly at gap ' + gap);
		});
	});

	describe('a second setting, against values worked out by hand', function () {
		it('the clip: its box follows the rail and its length; a wider rail adds 3 mm × L per mm, a longer clip adds its section\'s area per mm @slow', function () {
			var doc = read(), r = 22, m = 0.3, ep = 2, L = 32;
			var p = measure(doc, 'attache', { largeur_rail : r, marge_impression : m, epaulement : ep, longueur_attache : L });
			// the clip is r - 2m wide about the rail's centre line, L long from the stand's edge at y = -1.3, 3 mm thick
			var half = (r - 2 * m) / 2;
			nearBox(p, { min : [RAIL_X - half, -1.3 - L, -5.7], max : [RAIL_X + half, -1.3, -5.7 + CLIP_THICKNESS] }, 'clip');
			p.bodies.should.equal(1);
			closedFor(p, 0, 'the clip');
			// its section: a lower band r - 2m wide and 1.5 - m high, an upper one narrower by the two shoulders, 1.5 + m high
			var section = (r - 2 * m) * (1.5 - m) + (r - 2 * m - 2 * ep) * (1.5 + m);
			var longer = measure(doc, 'attache', { largeur_rail : r, marge_impression : m, epaulement : ep, longueur_attache : L + 3 });
			near(longer.volume - p.volume, 3 * section, VOLUME_TOL, 'three more millimetres of clip');
			var wider = measure(doc, 'attache', { largeur_rail : r + 2, marge_impression : m, epaulement : ep, longueur_attache : L });
			near(wider.volume - p.volume, 2 * CLIP_THICKNESS * L, VOLUME_TOL, 'two more millimetres of rail');
		});

		it('the façade: its box follows its width about its centre and rises with its height above the rail; its volume is linear in its width and in its height @slow', function () {
			var doc = read(), W = 96, hh = 40;
			var p = measure(doc, 'facade', { largeur_facade : W, hauteur_haute : hh, epaisseur_paroi : 2 });
			var cx = (SOLIDCRAFT.facade.min[0] + SOLIDCRAFT.facade.max[0]) / 2;
			nearBox(p, { min : [cx - W / 2, SOLIDCRAFT.facade.min[1], SOLIDCRAFT.facade.min[2]], max : [cx + W / 2, SOLIDCRAFT.facade.max[1], SOLIDCRAFT.facade.max[2] + (hh - 30)] }, 'façade');
			p.bodies.should.equal(1);
			closedFor(p, 1, 'the façade');
			// a wider façade is the same section, extruded further: three widths, one straight line
			var v = [90, 112, 140].map(function (w) { return measure(doc, 'facade', { largeur_facade : w }).volume; });
			near((v[1] - v[0]) / 22, (v[2] - v[1]) / 28, VOLUME_TOL / 22, 'the slope of the volume in the width');
			// raising the top adds the same ring of walls per millimetre: at this width and wall, three heights, one line
			var h = [20, 30].map(function (x) { return measure(doc, 'facade', { largeur_facade : W, hauteur_haute : x, epaisseur_paroi : 2 }).volume; });
			near((h[1] - h[0]) / 10, (p.volume - h[1]) / 10, VOLUME_TOL / 10, 'the slope of the volume in the height');
		});
	});

	describe('every slider at both ends of its range leaves each part it changes one closed body of the same genus', function () {
		// the parts each slider changes, and the genus each keeps
		var GENUS = { facade : 1, attache : 0, support : 3, assemblage : 3 };
		var RAIL = ['facade', 'attache', 'support'];
		var CHANGES = {
			// the print clearance narrows the clip only: the façade's groove reads the rail's width and shoulder
			marge_impression : ['attache', 'support'], largeur_rail : RAIL, epaulement : RAIL,
			epaisseur_plaque : ['support'], hauteur_montant : ['support'], diametre_vis : ['support'], diametre_vis_montant : ['support'],
			largeur_facade : ['facade'], hauteur_haute : ['facade'], epaisseur_paroi : ['facade'],
			longueur_attache : ['attache', 'support'], separation : ['assemblage']
		};
		it('names every slider of the graph', function () {
			var doc = read();
			Object.keys(CHANGES).sort().should.eql(Object.keys(doc.nodes).filter(function (id) { return doc.nodes[id].type == 'number'; }).sort());
		});
		Object.keys(CHANGES).forEach(function (slider) {
			it(slider + ': ' + CHANGES[slider].join(', ') + ' @slow', function () {
				this.timeout(budget(120000));
				var doc = read(), range = doc.view.params[slider];
				[range.min, range.max].forEach(function (value) {
					CHANGES[slider].forEach(function (part) {
						var set = {}; set[slider] = value;
						var p = measure(doc, part, set), what = part + ' at ' + slider + ' = ' + value;
						p.bodies.should.equal(part == 'assemblage' ? 2 : 1, what);
						p.volume.should.be.above(0, what);
						closedFor(p, GENUS[part], what);
					});
				});
			});
		});
	});
});
