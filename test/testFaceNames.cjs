var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph;

// A face name per triangle (#68 A3): every triangle of a graph evaluation, of the analysis mesh and of the export
// mesh, has the persistent name of its face, in the grammar of docs/model.md, nested through components.

var FIXTURES = path.join(__dirname, 'fixtures');
function load(file) { return JSON.parse(fs.readFileSync(path.join(FIXTURES, file), 'utf8')); }
function resolve(use) { return load(path.join('formats', use)); }

// a name of the grammar: segments of feature ids joined by "/", then ".<face>"; or round(...), corner(...); then
// optionally "#k" pieces and "~" for a shell's inside
var LEAF = '[A-Za-z_][A-Za-z0-9_]*(?:/[A-Za-z_][A-Za-z0-9_]*)*\\.[A-Za-z0-9_+\\-. ]+';
var NAME = new RegExp('^(?:(?:[A-Za-z_][A-Za-z0-9_]*/)*(?:' + LEAF + '|round\\(.+\\)|corner\\(.+\\))(?:#[0-9]+)*)$');

function names(r) {
	// every triangle of both meshes named
	r.result.faceOf.length.should.equal(r.result.mesh.triangles.length);
	r.result.faceOf.forEach(function(f){ (typeof r.faceNames[f]).should.equal('string'); });
	r.export.faceNames.length.should.equal(r.export.mesh.triangles.length);
	var all = new Set(r.faceNames);
	r.export.faceNames.forEach(function(n){ all.has(n).should.be.true(); });
	// each in the grammar, one face each (no two faces share a name), and found again through faceIndex
	all.size.should.equal(r.faceNames.length);
	all.forEach(function(n){
		n.should.match(NAME);
		r.faceNames[r.faceIndex[n]].should.equal(n);
	});
	// the export mesh names every face, as the analysis mesh does
	new Set(r.export.faceNames).size.should.equal(all.size);
	return all;
}

describe("Face names per triangle", function(){
	this.timeout(budget(180000));

	it('names every triangle of every 507 part, in both meshes @slow', function(){
		var dir = path.join(FIXTURES, '507');
		fs.readdirSync(dir).forEach(function(f){
			var doc = load(path.join('507', f));
			Object.keys(doc.outputs).slice(0, 2).forEach(function(o){
				names(new Graph().evaluate(doc, { output : o, mesh : 'view' }));
			});
		});
	});

	it('nests names through components: each instance\'s faces carry its id, and two instances share none @slow', function(){
		var doc = load('formats/crank-pair.graph.json'), g = new Graph();
		var a = names(g.evaluate(doc, { output : 'flywheel-1', resolve : resolve, mesh : 'view' }));
		var b = names(g.evaluate(doc, { output : 'flywheel-2', resolve : resolve, mesh : 'view' }));
		a.forEach(function(n){ n.should.match(/(^|\/|\()crank1\//); b.has(n).should.be.false(); });
		b.forEach(function(n){ n.should.match(/(^|\/|\()crank2\//); });
		var rod = names(g.evaluate(doc, { output : 'rod-2', resolve : resolve, mesh : 'view' }));
		rod.has('rod2/crank2/bar/crank2/barShape.+x').should.be.true();
	});

	it('keeps the names when a parameter changes', function(){
		var doc = load('formats/crank.graph.json'), g = new Graph();
		var nums = Object.keys(doc.nodes).filter(function(id){ return doc.nodes[id].type == 'number'; });
		nums.length.should.be.above(0);
		var before = names(g.evaluate(doc, { output : 'connecting-rod', mesh : 'view' }));
		var set = {}; set[nums[0]] = doc.nodes[nums[0]].in.value * 1.1;
		var after = names(g.evaluate(doc, { output : 'connecting-rod', set : set, mesh : 'view' }));
		Array.from(after).sort().should.eql(Array.from(before).sort());
	});
});

// The "#k" of a face split into pieces names the same piece after a small edit (#554). Seen on 2026-12-17: changing
// the wall bracket's thickness from 4 to 4.2 gave "base.-z#2" to the other of two equal pieces (their areas differed
// in the last bits), and turning one spoke of the 507 flywheel by 3 degrees reordered the pieces around its hub.
// Each numeric input of each node is raised by 5 %, one at a time; where the edit keeps the faces (the same names
// before "#k", as many pieces of each), every piece "name#k" must have the same neighbours, "#k" included, and be the
// nearest, by centroid, of the pieces of its face that have those neighbours. The geometry is read from the
// evaluated result's mesh.
describe("Pieces of a split face keep their #k across small edits (#554)", function(){
	this.timeout(budget(240000));

	function pieces(r) {
		var res = r.result, n = res.faces.length, area = new Array(n).fill(0), c = res.faces.map(function(){ return [0, 0, 0]; });
		res.mesh.triangles.forEach(function(t, k){
			var a = res.mesh.vertices[t[0]], b = res.mesh.vertices[t[1]], d = res.mesh.vertices[t[2]];
			var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
			var ar = 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]), f = res.faceOf[k];
			area[f] += ar;
			for (var i = 0; i < 3; i++) c[f][i] += ar * (a[i] + b[i] + d[i]) / 3;
		});
		var adj = res.faces.map(function(){ return new Set(); }), owner = new Map();
		res.mesh.triangles.forEach(function(t, k){
			for (var x = 0; x < 3; x++) {
				var a = t[x], b = t[(x + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a, o = owner.get(key), f = res.faceOf[k];
				if (o == null) owner.set(key, f); else if (o != f) { adj[o].add(f); adj[f].add(o); }
			}
		});
		var out = {};
		r.faceNames.forEach(function(name, f){
			out[name] = { at : c[f].map(function(x){ return x / area[f]; }), around : Array.from(adj[f]).map(function(g){ return r.faceNames[g]; }).sort().join(' ') };
		});
		return out;
	}
	var stem = function(name){ return name.replace(/#[0-9]+$/, ''); };
	var faces = function(p){ return Object.keys(p).map(stem).sort().join('\n'); };
	var dist = function(p, q){ return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

	// [file, output, pieces at least, edits keeping the faces at least, the nodes edited (all when absent)]; the six
	// windows take 7 s an edit, so only the inputs that moved a "#k" on main are edited there. The pieces are the counts
	// since #573 joined the pieces of a split face (#556): 2, 2, 15 and 12, where #554 found 11, 12, 50 on the wheel and 4
	// on rim-spoke, which now has none and is replaced by the flywheel (the owner's decision of 2026-12-18 on #590)
	[
		['test/fixtures/samples/wall-bracket.graph.json', 'bracket', 2, 10],
		['test/fixtures/507/D-six-windows.graph.json', 'one-by-one-2', 2, 3, ['hubS', 'w0']],
		['test/fixtures/507/A-pin-overhanging-window.graph.json', 'flywheel', 15, 21],
		['test/fixtures/507/A-pin-overhanging-window.graph.json', 'wheel', 12, 22],
	].forEach(function(c){
		var file = c[0], output = c[1];
		it(file.split('/').pop() + ', "' + output + '": every piece keeps its #k when one input changes by 5 % @slow', function(){
			var doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')), g = new Graph();
			var before = pieces(g.evaluate(doc, { output : output }));
			var split = Object.keys(before).filter(function(n){ return /#[0-9]+$/.test(n); });
			split.length.should.be.aboveOrEqual(c[2]);
			var edits = 0, wrong = [];
			(c[4] || Object.keys(doc.nodes)).forEach(function(id){
				Object.keys(doc.nodes[id].in || {}).forEach(function(port){
					var v = doc.nodes[id].in[port];
					if (typeof v != 'number' || v == 0) return;
					var d = JSON.parse(JSON.stringify(doc));
					d.nodes[id].in[port] = v * 1.05;
					var after = pieces(g.evaluate(d, { output : output }));
					if (faces(after) != faces(before)) return;
					edits++;
					split.forEach(function(n){
						var a = before[n], b = after[n];
						if (a.around != b.around) { wrong.push(id + '.' + port + ': ' + n + ' has other neighbours'); return; }
						var near = Object.keys(after).filter(function(m){ return stem(m) == stem(n) && after[m].around == a.around; })
							.sort(function(p, q){ return dist(after[p].at, a.at) - dist(after[q].at, a.at); })[0];
						if (near != n) wrong.push(id + '.' + port + ': ' + n + ' is now nearer to ' + near);
					});
				});
			});
			edits.should.be.aboveOrEqual(c[3]);
			wrong.should.eql([]);
		});
	});

	// A part added far away leaves the pieces' names alone: the classes are compared as numbers, so the places the new
	// faces take among the names shift every class without reordering them (a review finding on #554: compared as text,
	// "10:..." sorted before "9:..." and 44 of the flywheel's 50 pieces were renamed by one box far away). Since #573
	// (#556) the wheel has 12 pieces, all of which must keep their names.
	it('the 507 flywheel with boxes added far away: every piece keeps its #k @slow', function(){
		var doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'test/fixtures/507/A-pin-overhanging-window.graph.json'), 'utf8'));
		var g = new Graph(), before = pieces(g.evaluate(doc, { output : 'wheel' }));
		[1, 3].forEach(function(count){
			var d = JSON.parse(JSON.stringify(doc)), last = '@wheel';
			for (var i = 0; i < count; i++) {
				d.nodes['far' + i + 'S'] = { type : 'primitive/box', in : { width : 4, depth : 4, height : 4 } };
				d.nodes['far' + i] = { type : 'transform/move', in : { of : '@far' + i + 'S', x : 100 + 10 * i, y : 0, z : 0 } };
				d.nodes['with' + i] = { type : 'boolean/union', in : { a : '@far' + i, b : last } };
				last = '@with' + i;
			}
			d.outputs = { far : last };
			var after = pieces(g.evaluate(d, { output : 'far' }));
			var split = Object.keys(before).filter(function(n){ return /#[0-9]+$/.test(n); });
			split.length.should.be.aboveOrEqual(12);
			split.forEach(function(n){
				should.exist(after[n], n);
				dist(after[n].at, before[n].at).should.be.below(1e-6, count + ' boxes: ' + n);
			});
		});
	});
});
