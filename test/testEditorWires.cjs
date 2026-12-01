var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph, GraphError = lib.GraphError;

// The editor's wire rules (editor/wires.ts, #175): the editor asks the library's own table, so it cannot allow a wire
// the compiler refuses. Bundled here against the built library, as test/testEditorMeshes.cjs does for editor/meshes.ts.

var root = path.join(__dirname, '..');
var W;
before(function () {
	var out = esbuild.buildSync({ entryPoints : [path.join(root, 'editor', 'wires.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] });
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, req);
	W = m.exports;
});

var port = function (type, name) { return Graph.REGISTRY[type].inputs[name]; };

describe("the editor's wire rules ask the compiler's table (#175)", function () {
	this.timeout(budget(60000));

	describe('verdict, portWire and edgeClass', function () {
		it('takes a curve into a pipe path exactly, and refuses a curve into a union and a solid into a path', function () {
			W.verdict('curve', port('freeform/pipe', 'path')).should.eql({ verdict : 'exact' });
			W.verdict('curve', port('boolean/union', 'a')).verdict.should.equal('refused');
			W.verdict('solid', port('freeform/pipe', 'path')).verdict.should.equal('refused');
		});

		it('takes a number into a number port exactly', function () {
			W.verdict('number', port('primitive/box', 'width')).should.eql({ verdict : 'exact' });
		});

		it('names the wire a port takes, and none for a port that takes no wire', function () {
			W.portWire(port('freeform/pipe', 'path')).should.equal('curve');
			W.portWire(port('boolean/union', 'a')).should.equal('solid');
			W.portWire(port('primitive/box', 'width')).should.equal('number');
			should(W.portWire(port('freeform/pipe', 'x'))).equal(null);
		});

		it('refuses every wire into a port that takes none', function () {
			['curve', 'solid', 'number'].forEach(function (have) {
				W.verdict(have, port('freeform/pipe', 'x')).verdict.should.equal('refused');
			});
		});

		it('names an edge class after the wire type', function () {
			W.edgeClass('curve').should.equal('e-curve');
			W.edgeClass('number').should.equal('e-number');
			W.edgeClass('solid').should.equal('e-solid');
		});
	});

	describe('the editor refuses exactly what Graph.compile refuses', function () {
		// one node of each source type, and the output it gives
		var SOURCES = { curve : 'curve/function', solid : 'primitive/box', number : 'number' };

		// what compile says of the wire from `src` into `type.k`, in a document of the two nodes with a box (`ok`) in every other
		// solid port so that no other port is the first at fault: the GraphError at that node whose message names that port, or null. A port that must
		// be written inline (a count of samples) is refused for any wire, with a message of its own.
		var compileSays = function (src, type, k) {
			var doc = { version : 2, nodes : { src : { type : SOURCES[src] }, ok : { type : 'primitive/box' }, dst : { type : type, in : {} } }, outputs : { out : '@dst' } };
			var inputs = Graph.REGISTRY[type].inputs;
			Object.keys(inputs).forEach(function (other) { if (W.portWire(inputs[other]) == 'solid') doc.nodes.dst.in[other] = '@ok'; });
			doc.nodes.dst.in[k] = '@src';
			try { Graph.compile(doc); } catch (e) {
				return e instanceof GraphError && e.node == 'dst' && e.message.indexOf('"dst.' + k + '"') >= 0 ? e : null;
			}
			return null;
		};

		Object.keys(SOURCES).forEach(function (have) {
			it('agrees for a ' + have + ' wire into every curve, solid and number port of the registry', function () {
				var n = 0;
				Object.keys(Graph.REGISTRY).forEach(function (type) {
					var inputs = Graph.REGISTRY[type].inputs;
					Object.keys(inputs).forEach(function (k) {
						if (W.portWire(inputs[k]) == null) return;
						n++;
						var says = compileSays(have, type, k), at = type + '.' + k + ' from a ' + have;
						if (W.verdict(have, inputs[k]).verdict == 'refused') should(says).not.equal(null, at);
						else should(says == null || !/ takes an? /.test(says.message)).equal(true, at);
					});
				});
				n.should.be.above(100);
			});
		});
	});

	describe('connect writes a wire into the document', function () {
		var read = function (f) { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); };
		var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
		// the inline pipe, sweep and two-rail sweep, and a rail to wire into them
		var doc = function () {
			var d = read('test/fixtures/wires/curve-inline.graph.json');
			d.nodes.rail = { type : 'curve/function', in : { x : '20 * cos(2 * pi * t)', y : '20 * sin(2 * pi * t)', z : '30 * t' } };
			return d;
		};

		it("wires a curve into a pipe's path and removes x, y and z, and nothing else", function () {
			var d = doc(), before = clone(d);
			W.connect(d, { source : 'rail', target : 'tube', targetHandle : 'path' });
			d.nodes.tube.in.should.eql({ path : '@rail', radius : 2, samples : 24 });
			['rail', 'groove', 'lever'].forEach(function (id) { d.nodes[id].should.eql(before.nodes[id], id); });
			d.outputs.should.eql(before.outputs);
		});

		it('removes the ports of the second rail with its path, and only those', function () {
			var d = doc();
			W.connect(d, { source : 'rail', target : 'lever', targetHandle : 'path2' });
			d.nodes.lever.in.should.eql({ x : '60 * t', y : '0', z : '10 * sin(pi * t)', path2 : '@rail', samples : 64 });
		});

		it('writes the same document as the shared fixture, which the compiler builds as the inline one', function () {
			var d = doc();
			['tube', 'groove'].forEach(function (id) { W.connect(d, { source : 'rail', target : id, targetHandle : 'path' }); });
			var shared = read('test/fixtures/wires/curve-shared.graph.json');
			d.nodes.tube.in.should.eql(shared.nodes.tube.in);
			d.nodes.groove.in.should.eql(shared.nodes.groove.in);
			Graph.compile(d, { output : 'tube' }).should.eql(Graph.compile(shared, { output : 'tube' }));
		});

		it("leaves the pipe's own functions at their defaults when the wire is deleted", function () {
			var d = doc();
			W.connect(d, { source : 'rail', target : 'tube', targetHandle : 'path' });
			delete d.nodes.tube.in.path;
			var bare = doc();
			bare.nodes.tube.in = { radius : 2, samples : 24 };
			Graph.compile(d, { output : 'tube' }).should.eql(Graph.compile(bare, { output : 'tube' }));
		});

		it("writes an output other than the node's first as @node.output, and the first as @node", function () {
			var d = doc();
			d.nodes.b = { type : 'primitive/box' };
			W.connect(d, { source : 'groove', sourceHandle : 'start_x', target : 'b', targetHandle : 'width' });
			d.nodes.b.in.width.should.equal('@groove.start_x');
			W.connect(d, { source : 'groove', sourceHandle : 'solid', target : 'b', targetHandle : 'depth' });
			d.nodes.b.in.depth.should.equal('@groove');
		});

		it('deletes nothing when the target port replaces nothing', function () {
			var d = doc();
			d.nodes.n = { type : 'number' };
			d.nodes.tube.in.x = 'sin(t)';
			W.connect(d, { source : 'n', target : 'tube', targetHandle : 'radius' });
			d.nodes.tube.in.should.eql({ x : 'sin(t)', y : '20 * sin(2 * pi * t)', z : '30 * t', radius : '@n', samples : 24 });
		});
	});

	describe('edgesOf draws one edge for each wire', function () {
		var edges = function (d) { return W.edgesOf(d, function (id) { return Graph.REGISTRY[d.nodes[id].type] || null; }); };

		it('draws two curve edges from the one output handle of a shared rail', function () {
			var d = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/wires/curve-shared.graph.json'), 'utf8'));
			var fromRail = edges(d).filter(function (e) { return e.source == 'rail'; });
			fromRail.map(function (e) { return e.target + '.' + e.targetHandle; }).sort().should.eql(['groove.path', 'tube.path']);
			fromRail.forEach(function (e) { e.sourceHandle.should.equal('curve'); e.className.should.equal('e-curve'); });
			edges(d).length.should.equal(4);
		});

		it('keeps e-number and e-solid on the wires that carried them', function () {
			var d = { version : 2, nodes : { w : { type : 'number' }, a : { type : 'primitive/box', in : { width : '@w' } }, b : { type : 'primitive/box' },
				u : { type : 'boolean/union', in : { a : '@a', b : '@b' } } }, outputs : { out : '@u' } };
			var byId = {};
			edges(d).forEach(function (e) { byId[e.id] = e.className; });
			byId.should.eql({ 'a.width' : 'e-number', 'u.a' : 'e-solid', 'u.b' : 'e-solid' });
		});

		it('draws no edge for a reference to an output the node does not have', function () {
			var d = { version : 2, nodes : { w : { type : 'number' }, a : { type : 'primitive/box', in : { width : '@w.nothing' } } }, outputs : {} };
			edges(d).should.eql([]);
		});
	});

	describe('the curve look, read from editor/index.html', function () {
		var html = fs.readFileSync(path.join(root, 'editor', 'index.html'), 'utf8');
		var style = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
		var esc = function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };

		// the three theme blocks: light (:root), dark by the system's preference, dark by choice
		var blocks = function () {
			var light = /(?:^|\n):root\{([^}]*)\}/.exec(style)[1];
			var media = /@media \(prefers-color-scheme: dark\)\{:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/.exec(style)[1];
			var dark = /:root\[data-theme="dark"\]\{([^}]*)\}/.exec(style)[1];
			return { light : light, media : media, dark : dark };
		};
		var tokens = function (block) {
			var t = {}, re = /(--[\w-]+):\s*([^;]+?)\s*(?:;|$)/g, m;
			while ((m = re.exec(block)) != null) t[m[1]] = m[2];
			return t;
		};
		// the declarations of the rule with this selector, as written
		var rule = function (selector) {
			var m = new RegExp('(?:^|[}\\s])' + esc(selector) + '\\s*\\{([^}]*)\\}', 'm').exec(style);
			return m == null ? null : m[1].trim();
		};

		it('sets --w-curve in all three theme blocks', function () {
			var b = blocks();
			tokens(b.light)['--w-curve'].should.equal('#0a9275');
			tokens(b.media)['--w-curve'].should.equal('#00d6a3');
			tokens(b.dark)['--w-curve'].should.equal('#00d6a3');
		});

		it('colours the curve handle with the background alone, and draws the curve wire 2px in --w-curve', function () {
			rule('.react-flow__handle.h-curve').should.equal('background:var(--w-curve)');
			rule('.react-flow__edge.e-curve path').should.equal('stroke:var(--w-curve);stroke-width:2');
		});

		it('draws no wire with a dash pattern or a double line', function () {
			style.should.not.match(/stroke-dasharray/);
			(style.match(/[^{}]*react-flow__edge[^{}]*\{[^}]*\}/g) || []).length.should.be.above(2);
			(style.match(/[^{}]*react-flow__edge[^{}]*\{[^}]*\}/g) || []).forEach(function (r) { r.should.not.match(/dash|double/); });
		});

		it('keeps the number and solid rules and tokens as they were', function () {
			rule('.react-flow__edge.e-number path').should.equal('stroke:var(--num);stroke-width:2');
			rule('.react-flow__edge.e-solid path').should.equal('stroke:var(--solid);stroke-width:3');
			rule('.react-flow__handle.h-number').should.equal('background:var(--num)');
			rule('.react-flow__handle.h-solid').should.equal('background:var(--solid)');
			var b = blocks();
			tokens(b.light).should.containEql({ '--solid' : '#8fa7bf', '--num' : '#b26a1f' });
			tokens(b.media).should.containEql({ '--solid' : '#7f97b0', '--num' : '#e0a060' });
			tokens(b.dark).should.containEql({ '--solid' : '#7f97b0', '--num' : '#e0a060' });
		});

		it('styles the type tag, and lists curve/function under Curves right after Math in the palette', function () {
			rule('.ty').should.match(/^font:11\.5px var\(--mono\);color:var\(--muted\)$/);
			Graph.REGISTRY['curve/function'].category.should.equal('curve');
			var main = fs.readFileSync(path.join(root, 'editor', 'main.tsx'), 'utf8');
			main.should.containEql('["math", "Math"], ["curve", "Curves"]');
		});
	});
});
