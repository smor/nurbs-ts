var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var verb = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = verb.Graph;

// Make component and typed values (editor/components.ts, #175): inside a component a point, a vector, a domain, a plane, a
// curve or a surface written in a node may hold expressions over number nodes, and they are kept and renamed as in a number
// input. From outside a component takes numbers only (the owner's decision of 2026-11-30 on #175, D-15): any other value is
// refused with a sentence that names the limit, the node, the type and the node it comes from.

var C;
before(function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(__dirname, '..', 'editor', 'components.ts')], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	C = m.exports;
});

function clone(x) { return JSON.parse(JSON.stringify(x)); }
function volume(doc, output) { return new Graph().evaluate(doc, output ? { output : output } : {}).result.report.volume; }

// the sentence of D-15, as the owner and #218 quote it
function numbersOnly(node, type, source) {
	return 'Make component takes numbers only from outside, but "' + node + '" takes ' + type + ' from "' + source + '", which is not selected: select it too, or leave "' + node + '" out';
}

describe('Make component and typed values (#175)', function () {
	this.timeout(budget(120000));

	// a tube along a line whose ends are written with names: w and h are number nodes outside the selection
	function tube() {
		return { version : 2, nodes : {
			w : { type : 'number', in : { value : 20 } },
			h : { type : 'number', in : { value : 5 } },
			ln : { type : 'curve/line', in : { from : ['w', 0, 0], to : ['w', 0, 'h * 2'] } },
			tb : { type : 'freeform/pipe', in : { path : '@ln', radius : 1, samples : 9 } } },
			outputs : { tube : '@tb' },
			view : { nodes : { w : { x : 0, y : 0 }, h : { x : 0, y : 100 }, ln : { x : 300, y : 0 }, tb : { x : 600, y : 0 } } } };
	}

	describe('typed literals inside a component', function () {
		it('keeps the names a point written in a selected node uses: each is copied in as a number node, wired from the original', function () {
			var doc = tube();
			var m = C.makeComponent(doc, ['ln', 'tb'], 'Tube', {});
			Object.keys(m.component.nodes).sort().should.eql(['h', 'ln', 'tb', 'w']);
			m.component.nodes.w.type.should.equal('number'); m.component.nodes.w.in.value.should.equal(20);
			m.component.nodes.h.in.value.should.equal(5);
			// the literal is as it was, names and all
			m.component.nodes.ln.in.from.should.eql(['w', 0, 0]);
			m.component.nodes.ln.in.to.should.eql(['w', 0, 'h * 2']);
			m.graph.nodes[m.instance].in.should.eql({ w : '@w', h : '@h' });
			// the graph builds the same solid as before
			var lib = { Tube : m.component };
			var made = clone(m.graph); made.components = lib;
			volume(made).should.be.approximately(volume(doc), 1e-6);
			// and the instance follows the outer numbers
			made.nodes.h.in.value = 9; var longer = clone(doc); longer.nodes.h.in.value = 9;
			volume(made).should.be.approximately(volume(longer), 1e-6);
			volume(made).should.be.above(volume(doc));
		});

		it('reads the names in a vector, a domain, a plane and a curve too', function () {
			var doc = { version : 2, nodes : {
				a : { type : 'number', in : { value : 1 } }, b : { type : 'number', in : { value : 2 } }, c : { type : 'number', in : { value : 3 } },
				d : { type : 'number', in : { value : 4 } }, e : { type : 'number', in : { value : 5 } },
				v : { type : 'vector', in : { value : ['a', 0, 0] } },
				r : { type : 'domain', in : { value : [0, 'b + 1'] } },
				pl : { type : 'plane', in : { value : { origin : ['c', 0, 0], x : [1, 0, 0], y : [0, 1, 0] } } },
				cv : { type : 'curve', in : { value : { degree : 1, knots : [0, 0, 1, 1], points : [[0, 0, 0], ['d', 1, 0]] } } },
				box : { type : 'primitive/box', in : { width : 'e' } } }, outputs : { box : '@box' } };
			var m = C.makeComponent(doc, ['v', 'r', 'pl', 'cv', 'box'], 'Many', {});
			['a', 'b', 'c', 'd', 'e'].forEach(function (id) { m.component.nodes[id].type.should.equal('number'); });
			Object.keys(m.graph.nodes[m.instance].in).sort().should.eql(['a', 'b', 'c', 'd', 'e']);
		});

		it('leaves a name inside a literal alone when it is not a number node', function () {
			var doc = tube(); doc.nodes.ln.in.from = ['w', 0, 'nothing_here'];
			var m = C.makeComponent(doc, ['ln', 'tb'], 'Tube', {});
			m.graph.nodes[m.instance].in.should.eql({ w : '@w', h : '@h' });
		});

		it('renames a name inside a literal when unpacking gives its node another id', function () {
			// the component's w is a number node; the document already has a "w"
			var comp = { version : 2, nodes : { w : { type : 'number', in : { value : 6 } }, p : { type : 'point', in : { value : ['w', 0, 'h * 2'] } },
				h : { type : 'number', in : { value : 1 } }, b : { type : 'primitive/box', in : { width : 'w' } } }, outputs : { b : '@b' } };
			var doc = { version : 2, nodes : { w : { type : 'number', in : { value : 99 } }, c : { type : 'component', use : '#Part' } },
				outputs : { out : '@c.b' }, components : { Part : comp } };
			var g = C.unpack(doc, 'c', doc.components);
			g.nodes.w.in.value.should.equal(99);
			g.nodes.w2.in.value.should.equal(6);
			g.nodes.p.in.value.should.eql(['w2', 0, 'h * 2']);
			g.nodes.b.in.width.should.equal('w2');
			// a parameter of the instance wired to the outer node is that node
			doc.nodes.c.in = { w : '@w' };
			C.unpack(doc, 'c', doc.components).nodes.p.in.value.should.eql(['w', 0, 'h * 2']);
		});

		it('never reads an unknown key of a literal as a place for names, and never touches Object.prototype', function () {
			var doc = tube();
			doc.nodes.ln.in.from = JSON.parse('{"__proto__":{"polluted":"w"}}'); doc.nodes.ln.in.to = [0, 0, 'h * 2'];
			Object.keys(doc.nodes.ln.in.from).should.eql(['__proto__']);
			var m = C.makeComponent(doc, ['ln', 'tb'], 'Tube', {});
			should(({}).polluted).equal(undefined);
			// "from" is not a point here, and its "__proto__" key is no key a literal reads: only h (in "to") is used
			m.graph.nodes[m.instance].in.should.eql({ h : '@h' });
		});

		it('keeps a typed literal that is a wire: a string reference is a wire whatever the port', function () {
			var doc = tube(); doc.nodes.st = { type : 'point', in : { value : [1, 2, 3] } }; doc.nodes.ln.in.from = '@st';
			// st is outside: a point from outside is refused, not copied
			(function () { C.makeComponent(doc, ['ln', 'tb'], 'Tube', {}); }).should.throw(numbersOnly('ln', 'a point', 'st'));
			// selected too, it comes along
			var m = C.makeComponent(doc, ['st', 'ln', 'tb'], 'Tube', {});
			m.component.nodes.st.should.eql({ type : 'point', in : { value : [1, 2, 3] } });
			m.component.nodes.ln.in.from.should.equal('@st');
		});

		it('keeps a point node that something outside uses outside, as it does a number node', function () {
			var doc = tube(); doc.nodes.st = { type : 'point', in : { value : [1, 2, 3] } };
			doc.nodes.ln2 = { type : 'curve/line', in : { from : '@st', to : [1, 1, 1] } };
			var m = C.makeComponent(doc, ['st', 'ln', 'tb'], 'Tube', {});
			should(m.component.nodes.st).equal(undefined);
			m.graph.nodes.ln2.in.from.should.equal('@st');
			m.graph.nodes.st.should.eql(doc.nodes.st);
		});
	});

	describe('numbers only from outside (D-15)', function () {
		function pipeFromArc() {
			return { version : 2, nodes : {
				arc : { type : 'curve/arc', label : 'Arc', in : { radius : 10, angles : [0, 90] } },
				pipe : { type : 'freeform/pipe', label : 'Pipe', in : { path : '@arc', radius : 1, samples : 9 } } },
				outputs : { pipe : '@pipe' } };
		}

		it('numbers only from outside: a curve wired into a selected node is refused with the sentence of D-15', function () {
			(function () { C.makeComponent(pipeFromArc(), ['pipe'], 'Tube', {}); }).should.throw(
				'Make component takes numbers only from outside, but "Pipe" takes a curve from "Arc", which is not selected: select it too, or leave "Pipe" out');
		});

		it('numbers only from outside: a point wired into a selected node is refused, naming the point', function () {
			var doc = { version : 2, nodes : {
				start : { type : 'point', label : 'Start', in : { value : [0, 0, 0] } },
				line : { type : 'curve/line', label : 'Line', in : { from : '@start', to : [0, 0, 20] } },
				pipe : { type : 'freeform/pipe', label : 'Pipe', in : { path : '@line', radius : 1, samples : 9 } } },
				outputs : { pipe : '@pipe' } };
			(function () { C.makeComponent(doc, ['line', 'pipe'], 'Tube', {}); }).should.throw(
				'Make component takes numbers only from outside, but "Line" takes a point from "Start", which is not selected: select it too, or leave "Line" out');
		});

		it('numbers only from outside: the same sentence for a vector, a plane, a domain, a boolean, a colour, a surface and a mesh', function () {
			// [the type, its article, a node that gives it, a node that takes it from "src" at the port]
			var cases = [
				['vector', 'a vector', { type : 'vector', in : { value : [0, 0, 1] } }, { type : 'vector', in : { value : '@src' } }],
				['plane', 'a plane', { type : 'plane' }, { type : 'curve/circle', in : { plane : '@src', radius : 3 } }],
				['domain', 'a domain', { type : 'domain' }, { type : 'curve/arc', in : { angles : '@src' } }],
				['boolean', 'a boolean', { type : 'boolean' }, { type : 'boolean', in : { value : '@src' } }],
				['colour', 'a colour', { type : 'colour' }, { type : 'colour', in : { value : '@src' } }],
				['surface', 'a surface', { type : 'surface' }, { type : 'transform/move', in : { geometry : '@src' } }],
				['mesh', 'a mesh', { type : 'mesh/from-solid', in : { of : '@b0' } }, { type : 'transform/move', in : { geometry : '@src' } }]];
			cases.forEach(function (c) {
				var doc = { version : 2, nodes : { b0 : { type : 'primitive/box' }, src : clone(c[2]), tgt : clone(c[3]), sol : { type : 'transform/move', in : { of : '@b0' } } },
					outputs : { out : '@sol' } };
				doc.nodes.src.label = 'Src'; doc.nodes.tgt.label = 'Tgt';
				// the selection holds the target and a node that makes a solid
				(function () { C.makeComponent(doc, ['tgt', 'sol'], 'X', {}); }).should.throw(numbersOnly('Tgt', c[1], 'Src'), c[0]);
			});
		});

		it('numbers only from outside: a curve from a transform of a curve is named by what it gives, a curve', function () {
			var doc = pipeFromArc(); doc.nodes.mv = { type : 'transform/move', label : 'Move', in : { geometry : '@arc', x : 1 } };
			doc.nodes.pipe.in.path = '@mv.geometry';
			(function () { C.makeComponent(doc, ['pipe'], 'Tube', {}); }).should.throw(numbersOnly('Pipe', 'a curve', 'Move'));
		});

		it('numbers only from outside: a curve that is selected too comes along, and the component builds', function () {
			var doc = pipeFromArc();
			var m = C.makeComponent(doc, ['arc', 'pipe'], 'Tube', {});
			Object.keys(m.component.nodes).sort().should.eql(['arc', 'pipe']);
			var made = clone(m.graph); made.components = { Tube : m.component };
			volume(made).should.be.approximately(volume(doc), 1e-6);
		});

		it('copies an integer from outside in as a number, as it does a number, and the graph builds the same', function () {
			var doc = { version : 2, nodes : { n : { type : 'integer', label : 'Count', in : { value : 2 } },
				pipe : { type : 'freeform/pipe', in : { x : 't * 30', y : '0', z : '0', radius : '@n', samples : 9 } } }, outputs : { pipe : '@pipe' } };
			var m = C.makeComponent(doc, ['pipe'], 'Tube', {});
			m.component.nodes.n.should.eql({ type : 'number', in : { value : 2 }, label : 'Count' });
			m.graph.nodes[m.instance].in.should.eql({ n : '@n' });
			var made = clone(m.graph); made.components = { Tube : m.component };
			volume(made).should.be.approximately(volume(doc), 1e-9);
			// a name used in an expression is copied too
			doc.nodes.pipe.in.radius = 'n / 2';
			var m2 = C.makeComponent(doc, ['pipe'], 'Tube2', {});
			m2.component.nodes.n.type.should.equal('number');
			m2.graph.nodes[m2.instance].in.should.eql({ n : '@n' });
			var made2 = clone(m2.graph); made2.components = { Tube2 : m2.component };
			volume(made2).should.be.approximately(volume(doc), 1e-9);
		});

		it('keeps the released message for a solid from outside, word for word', function () {
			var doc = { version : 2, nodes : { box : { type : 'primitive/box', label : 'Base' },
				mv : { type : 'transform/move', label : 'Lift', in : { of : '@box', z : 5 } } }, outputs : { out : '@mv' } };
			(function () { C.makeComponent(doc, ['mv'], 'X', {}); }).should.throw('"Lift" takes the solid of "Base", which is not selected: select it too, or leave "Lift" out');
		});

		it('states the limit as it stands: the refusal is worded without a passing state, and the file says so', function () {
			var fs = require('fs');
			var src = fs.readFileSync(path.join(__dirname, '..', 'editor', 'components.ts'), 'utf8');
			src.split('\n').filter(function (l) { return !/^\s*\/\//.test(l); }).join('\n').should.not.match(/for now/i);
			src.should.containEql('Make component takes numbers only from outside, but ');
			var msg;
			try { C.makeComponent(pipeFromArc(), ['pipe'], 'Tube', {}); } catch (e) { msg = e.message; }
			msg.should.not.match(/for now|yet|not supported|unsupported|invalid|error|oops/i);
		});
	});
});
