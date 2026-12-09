var should = require('should');
var fs = require('fs'), path = require('path');
var verb = require('../dist/index.js');
var Graph = verb.Graph, ShellBuilder = verb.ShellBuilder;

// The batten bracket (équerre de liteaux), an editor sample and a configurator (#281): a side profile (a strap C-A-B
// bent at A, a brace E-D leaving a triangular window) extruded across the width, four countersunk screws square to
// the legs, a slot in the brace to drive the two near A, the ends' corners rounded in the strap's face.

var FILE = path.join(__dirname, '..', 'editor', 'samples', 'batten-bracket.graph.json');
function doc(values) {
	var d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
	Object.keys(values).forEach(function (k) { d.nodes[k].in.value = values[k]; });
	return d;
}
function numbers(d) {
	var p = {};
	Object.keys(d.nodes).forEach(function (k) { if (d.nodes[k].type == 'number' && typeof d.nodes[k].in.value == 'number') p[k] = d.nodes[k].in.value; });
	return p;
}

// The area of a polygon whose corners are rounded by tangent arcs, each [x, y, r]: the shoelace area less, at each
// corner, the area between its two sides and its arc, r^2 (tan(a / 2) - a / 2) for a turn of a (negative where the
// corner is concave, which adds).
function roundedArea(pts) {
	var n = pts.length, A = 0, cut = 0, i;
	for (i = 0; i < n; i++) A += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
	var s = Math.sign(A);
	for (i = 0; i < n; i++) {
		var a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
		var u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
		var turn = s * Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]), r = b[2] || 0;
		cut += r * r * (Math.tan(turn / 2) - turn / 2);
	}
	return Math.abs(A) / 2 - cut;
}

// The part's volume in closed form, from its parameters alone (not from the graph's expressions): the side profile
// less the window, times the width; less the four holes (a cylinder through the strap and a 90° countersink flush
// with its inner face), the slot (a stadium through the brace, t thick there), and the four end corners (r^2 (1 -
// pi / 4) each, through the strap)
function expected(p) {
	var PI = Math.PI, a = p.alpha * PI / 180, h = a / 2, t = p.t, L = p.L;
	var bx = -Math.sin(a), by = -Math.cos(a), ay = -t / Math.tan(h);
	var kL = p.kd * L - t / Math.tan(h), kw = kL - t / Math.cos(h), sa = p.kd * L / 2;
	var onB = function (s) { return [-t + s * bx, ay + s * by]; }, onC = function (s) { return [-t, ay - s]; };
	var profile = roundedArea([[0, -L], [0, 0], [L * bx, L * by], [L * bx + t * Math.cos(a), L * by - t * Math.sin(a)],
		onB(kL).concat([p.rj]), onC(kL).concat([p.rj]), [-t, -L]]);
	var win = roundedArea([[-t, ay, p.rw], onC(kw).concat([p.rw]), onB(kw).concat([p.rw])]);
	var rh = p.hole / 2, rH = p.head / 2, hc = rH - rh;
	var hole = PI * rh * rh * t + PI * hc / 3 * (rH * rH + rH * rh + rh * rh) - PI * rh * rh * hc;
	var cFar = (kL - sa - ay) / Math.sin(h) - kL * Math.sin(h), cWin = (kw - sa - ay) / Math.sin(h) - kw * Math.sin(h);
	var slot = 2 * Math.max(Math.abs(cFar), Math.abs(cWin)) + p.head + p.play;
	// the slot must end where the brace is t thick, or this volume would not be the part's
	var straight = 2 * (kw * Math.sin(h) - p.rw / Math.tan(PI / 4 - h / 2));
	slot.should.be.below(straight);
	var slotV = ((slot - p.slotW) * p.slotW + PI * p.slotW * p.slotW / 4) * t;
	return (profile - win) * p.w - 4 * hole - slotV - 4 * p.rEnd * p.rEnd * (1 - PI / 4) * t;
}

describe('the batten bracket sample (#281)', function () {
	[{}, { alpha : 105, L : 100, t : 5, w : 25 }].forEach(function (values) {
		it('is a closed 2-manifold of genus 6 whose exact volume is the closed form, to 1e-6, at ' + JSON.stringify(values) + ' @slow', function () {
			this.timeout(600000);
			var d = doc(values), r = new Graph().evaluate(d);
			var m = r.result.mesh.checkClosedManifold();
			m.closedManifold.should.be.true();
			m.genus.should.equal(6); // the window, four screw holes, the slot
			var V = ShellBuilder.volume(ShellBuilder.fromResult(r.result, { tolerance : 1e-4 }), 12), E = expected(numbers(d));
			Math.abs(V - E).should.be.below(E * 1e-6);
		});
	});

	it('offers its parameters on sliders, grouped, each with a range that holds its value', function () {
		var d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
		var params = d.view.params;
		Object.keys(params).length.should.equal(13);
		Object.keys(params).forEach(function (k) {
			d.nodes[k].type.should.equal('number');
			d.view.groups.should.containEql(params[k].group);
			d.nodes[k].in.value.should.be.within(params[k].min, params[k].max);
		});
	});
});
