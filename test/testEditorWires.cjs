var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph, GraphError = lib.GraphError;

// The editor's wire rules (editor/wires.ts, #175): the editor asks the library's own table, so it cannot allow a wire
// the compiler refuses. Bundled here against the built library, as test/testEditorMeshes.cjs does for editor/meshes.ts.

var root = path.join(__dirname, '..');
var W;
before(function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(root, 'editor', 'wires.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] });
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, req);
	W = m.exports;
});

var port = function (type, name) { return Graph.REGISTRY[type].inputs[name]; };
// a sketch node without parameters or entities: its type is the registry's (#323)
var EMPTY_SKETCH = { sketch : 1, entities : [], constraints : [] };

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
			if (type == 'sketch') doc.nodes.dst.sketch = EMPTY_SKETCH;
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

		it("wires a sketch's regions into an extrusion and removes the profile written out (#323)", function () {
			var d = { version : 2, nodes : { sk : { type : 'sketch', sketch : { sketch : 1, entities : [], constraints : [] } },
				plate : { type : 'profile/extrude', in : { profile : { outer : { kind : 'circle', center : [0, 0], r : 5 } }, height : 8 } } }, outputs : { plate : '@plate' } };
			W.connect(d, { source : 'sk', sourceHandle : 'regions', target : 'plate', targetHandle : 'region' });
			d.nodes.plate.in.should.eql({ height : 8, region : '@sk' });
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

// Plan 05: every port and wire in its family colour with its type in words, a transform's two ports shown as one (D-12, D-18),
// and a wire dragged says what fits, what converts and why the rest is refused (#175). The rules and sentences are in
// editor/wires.ts; the CSS is read from editor/index.html.
describe('wire types in the editor: families, rows, the transforms one port, dragging (#175)', function () {
	this.timeout(budget(120000));

	var read = function (f) { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); };
	var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
	var registryTypes = function (d) { return function (id) { return Graph.REGISTRY[d.nodes[id].type] || null; }; };
	var TYPES = ['point', 'vector', 'plane', 'domain', 'curve', 'sketch', 'region', 'surface', 'solid', 'mesh', 'number', 'integer', 'boolean', 'text', 'colour'];
	var TRANSFORMS = ['transform/move', 'transform/rotate', 'transform/scale', 'transform/place'];
	var GEOMETRY = ['curve', 'surface', 'solid', 'mesh'];

	// ---------------------------------------------------------------- the CSS
	var html = fs.readFileSync(path.join(root, 'editor', 'index.html'), 'utf8');
	var style = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
	var esc = function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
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
	var rule = function (selector) {
		var m = new RegExp('(?:^|[}\\s])' + esc(selector) + '\\s*\\{([^}]*)\\}', 'm').exec(style);
		return m == null ? null : m[1].trim();
	};
	// WCAG 2.x contrast ratio of two #rrggbb colours
	var luminance = function (hex) {
		var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
		return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
	};
	var contrast = function (a, b) { var x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

	describe('the colours, read from editor/index.html', function () {
		// the UI spec's values and its measured contrast against --bg and --panel of the same theme
		var SPEC = {
			'--w-placement' : { light : ['#3d24a8', 9.12, 10.42], dark : ['#6a58d6', 3.44, 3.11] },
			'--w-curve' : { light : ['#0a9275', 3.42, 3.90], dark : ['#00d6a3', 9.64, 8.70] },
			'--w-text' : { light : ['#a81f6e', 5.96, 6.80], dark : ['#e83381', 4.52, 4.08] },
		};

		it('sets --w-placement, --w-curve and --w-text in the three theme blocks', function () {
			var b = blocks();
			Object.keys(SPEC).forEach(function (k) {
				tokens(b.light)[k].should.equal(SPEC[k].light[0], k + ' light');
				tokens(b.media)[k].should.equal(SPEC[k].dark[0], k + ' dark by preference');
				tokens(b.dark)[k].should.equal(SPEC[k].dark[0], k + ' dark by choice');
			});
		});

		it('gives each new colour a contrast of at least 3:1 against --bg and --panel, as the spec measured', function () {
			var b = blocks(), seen = [];
			[['light', b.light], ['dark', b.media], ['dark', b.dark]].forEach(function (th) {
				var t = tokens(th[1]);
				Object.keys(SPEC).forEach(function (k) {
					var onBg = contrast(t[k], t['--bg']), onPanel = contrast(t[k], t['--panel']);
					onBg.should.be.aboveOrEqual(3, k + ' on --bg, ' + th[0]);
					onPanel.should.be.aboveOrEqual(3, k + ' on --panel, ' + th[0]);
					Math.abs(onBg - SPEC[k][th[0]][1]).should.be.below(0.011, k + ' ' + th[0] + ' vs --bg: ' + onBg.toFixed(3));
					Math.abs(onPanel - SPEC[k][th[0]][2]).should.be.below(0.011, k + ' ' + th[0] + ' vs --panel: ' + onPanel.toFixed(3));
					seen.push(k + ' ' + th[0] + ' ' + onBg.toFixed(2) + '/' + onPanel.toFixed(2));
				});
			});
			seen.length.should.equal(9);
		});

		it('has one handle rule for each of the 15 types and geometry (sketch and region since #323), setting only the background in the spec\'s token', function () {
			var token = { number : '--num', integer : '--num', domain : '--num', boolean : '--num', point : '--w-placement', vector : '--w-placement', plane : '--w-placement',
				curve : '--w-curve', sketch : '--w-curve', region : '--w-curve', surface : '--solid', solid : '--solid', mesh : '--solid', text : '--w-text', colour : '--w-text', geometry : '--ink' };
			TYPES.concat(['geometry']).length.should.equal(16);
			TYPES.concat(['geometry']).forEach(function (ty) {
				rule('.react-flow__handle.h-' + ty).should.equal('background:var(' + token[ty] + ')', ty);
				W.FAMILIES[ty].token.should.equal(token[ty], 'FAMILIES ' + ty);
			});
		});

		it('has one edge rule for each of the 16 and the failed wire: 3px for surface, solid, mesh and failed, 2px for the rest, none dashed', function () {
			var wide = { surface : 1, solid : 1, mesh : 1, failed : 1 };
			var all = TYPES.concat(['geometry', 'failed']);
			all.length.should.equal(17);
			all.forEach(function (ty) {
				var r = rule('.react-flow__edge.e-' + ty + ' path');
				should(r).not.equal(null, ty);
				var m = /^stroke:var\((--[\w-]+)\);stroke-width:(\d)$/.exec(r);
				should(m).not.equal(null, ty + ': ' + r);
				m[2].should.equal(wide[ty] ? '3' : '2', ty);
				if (ty == 'failed') m[1].should.equal('--bad'); else { m[1].should.equal(W.FAMILIES[ty].token, ty); Number(m[2]).should.equal(W.FAMILIES[ty].width, ty); }
			});
			style.should.not.match(/dasharray/);
			(style.match(/[^{}]*react-flow__edge[^{}]*\{[^}]*\}/g) || []).forEach(function (r) { r.should.not.match(/dash|double|dot/); });
		});

		it('draws the drag rings solid and the refused ports faded, with no dash and no colour alone', function () {
			rule('.react-flow .react-flow__handle.drag-exact').should.equal('outline:2px solid var(--accent);outline-offset:2px');
			rule('.react-flow .react-flow__handle.drag-converted').should.equal('outline:1px solid var(--accent);outline-offset:2px');
			rule('.react-flow .react-flow__handle.drag-refused').should.equal('opacity:.35;cursor:not-allowed');
		});

		it('keeps the number and solid wires, ports and tokens byte for byte', function () {
			style.should.containEql('.react-flow__edge.e-number path{stroke:var(--num);stroke-width:2}');
			style.should.containEql('.react-flow__edge.e-solid path{stroke:var(--solid);stroke-width:3}');
			style.should.containEql('.react-flow__handle.h-number{background:var(--num)} .react-flow__handle.h-solid{background:var(--solid)}');
			var b = blocks();
			tokens(b.light).should.containEql({ '--solid' : '#8fa7bf', '--num' : '#b26a1f' });
			tokens(b.media).should.containEql({ '--solid' : '#7f97b0', '--num' : '#e0a060' });
		});
	});

	// ---------------------------------------------------------------- words
	describe('the words', function () {
		it('tags every type but number and solid', function () {
			should(W.tag('number')).equal(null);
			should(W.tag('solid')).equal(null);
			W.tag('curve').should.equal('curve');
			W.tag('geometry').should.equal('geometry');
			TYPES.filter(function (t) { return t != 'number' && t != 'solid'; }).forEach(function (t) { W.tag(t).should.equal(t); });
		});

		it('titles a handle with its type, and the generic port with the kinds it takes', function () {
			W.handleTitle('path', 'curve').should.equal('path: curve');
			W.handleTitle('width', 'number').should.equal('width: number');
			W.handleTitle('geometry', 'geometry', GEOMETRY).should.equal('geometry: any geometry. Takes a curve, a surface, a solid or a mesh.');
			W.handleTitle('solid', 'solid', GEOMETRY).should.equal('solid: solid. Takes a curve, a surface, a solid or a mesh.');
		});

		it('says what an unwired port needs, with the right article', function () {
			W.connectText('curve').should.equal('connect a curve');
			W.connectText('integer').should.equal('connect an integer');
			W.connectText('geometry').should.equal('connect any geometry');
			W.connectText('solid').should.equal('connect a solid');
		});

		it('says what is wired, and through a conversion what it becomes', function () {
			W.wiredText('Rail').should.equal('← Rail');
			W.wiredText('Rail', 'vector').should.equal('← Rail (as vector)');
			var d = { version : 2, nodes : { p : { type : 'point', label : 'Rail' }, v : { type : 'vector', in : { value : '@p' } } }, outputs : {} };
			W.wiredTextOf(d, registryTypes(d), 'v', 'value').should.equal('← Rail (as vector)');
			var e = read('test/fixtures/wires/types.graph.json');
			W.wiredTextOf(e, registryTypes(e), 'dn', 'value').should.equal('← n (as domain)');
			W.wiredTextOf(e, registryTypes(e), 'box', 'width').should.equal('← i (as number)');
			should(W.wiredTextOf(e, registryTypes(e), 'n', 'value')).equal(null);
		});
	});

	// ---------------------------------------------------------------- the editor and the compiler agree
	describe('the editor refuses exactly what Graph.compile refuses, for every port and every type', function () {
		// one node of each type, always present; a destination whose other required wire ports are satisfied by an exact source
		var SOURCE = { point : { type : 'point' }, vector : { type : 'vector' }, plane : { type : 'plane' }, domain : { type : 'domain' }, curve : { type : 'curve/function' },
			surface : { type : 'surface' }, solid : { type : 'primitive/box' }, mesh : { type : 'mesh/from-solid', in : { of : '@s_solid' } }, number : { type : 'number' },
			integer : { type : 'integer' }, boolean : { type : 'boolean' }, text : { type : 'text' }, colour : { type : 'colour' },
			// a sketch node's type is made from its document (#323): an empty sketch gives the two types
			sketch : { type : 'sketch', sketch : EMPTY_SKETCH }, region : { type : 'sketch', sketch : EMPTY_SKETCH } };
		// the wire of each type: a sketch node's output by its port
		var refOf = function (t) { return t == 'sketch' ? '@s_sketch.sketch' : t == 'region' ? '@s_region.regions' : '@s_' + t; };
		var takesWire = function (p) { return p.kind == 'geometry' || W.portWire(p) != null; };

		// whether compile refuses the wire from a source of type `have` at port `k` of a node of `type`: a GraphError at that node naming the port
		var refusal = function (have, type, k) {
			var nodes = {};
			TYPES.forEach(function (t) { nodes['s_' + t] = clone(SOURCE[t]); });
			var inputs = Graph.REGISTRY[type].inputs, dst = { type : type, in : {} };
			if (type == 'sketch') dst.sketch = EMPTY_SKETCH;
			Object.keys(inputs).forEach(function (o) {
				var p = inputs[o];
				var replaced = (inputs[k].replaces || []).indexOf(o) >= 0 || (p.replaces || []).indexOf(k) >= 0;
				if (o == k || replaced || !takesWire(p) || p.optional || p.kind == 'number' || p.kind == 'integer' || p.kind == 'boolean' || p.kind == 'colour' || p.value !== undefined) return;
				dst.in[o] = refOf(p.kind);
			});
			dst.in[k] = refOf(have);
			nodes.dst = dst;
			try { Graph.compile({ version : 2, nodes : nodes, outputs : { out : '@dst' } }); } catch (e) {
				return e instanceof GraphError && e.node == 'dst' && e.message.indexOf('"dst.' + k + '"') >= 0 ? e : null;
			}
			return null;
		};

		TYPES.forEach(function (have) {
			it('agrees for a ' + have + ' wire into every port of the registry that takes a wire', function () {
				var n = 0;
				Object.keys(Graph.REGISTRY).forEach(function (type) {
					var inputs = Graph.REGISTRY[type].inputs;
					Object.keys(inputs).forEach(function (k) {
						if (!takesWire(inputs[k])) return;
						n++;
						var says = refusal(have, type, k), at = type + '.' + k + ' from a ' + have;
						if (W.verdict(have, inputs[k]).verdict == 'refused') should(says).not.equal(null, at);
						else should(says == null || !/ takes an? /.test(says.message)).equal(true, at + ': ' + (says && says.message));
						// classify is the same verdict, through the row
						W.classify(have, W.wantOf({ key : k, port : inputs[k] })).class.should.equal(W.verdict(have, inputs[k]).verdict, at);
					});
				});
				n.should.be.above(100);
			});

			it('agrees for a ' + have + ' wire into each transform\'s one input: refused exactly when "of" and "geometry" both refuse', function () {
				TRANSFORMS.forEach(function (type) {
					var row = W.rowsOf(Graph.REGISTRY[type]).inputs[0];
					var both = refusal(have, type, 'of') != null && refusal(have, type, 'geometry') != null;
					var c = W.classify(have, W.wantOf(row)).class;
					(c == 'refused').should.equal(both, type + ' from a ' + have);
					// no conversion applies to a kind: it is listed or it is not
					c.should.not.equal('converted');
				});
			});
		});
	});

	// ---------------------------------------------------------------- rows and routes
	describe("a transform's one input and one output (D-12)", function () {
		var doc = function () {
			return { version : 2, nodes : { box : { type : 'primitive/box', label : 'Box' }, arc : { type : 'curve/arc', label : 'Arc' }, ms : { type : 'mesh/from-solid', in : { of : '@box' } },
				other : { type : 'primitive/box' }, m : { type : 'transform/move', in : { of : '@box', x : 5 } }, u : { type : 'boolean/union' },
				pp : { type : 'freeform/pipe' }, mv : { type : 'transform/move' }, w : { type : 'point' } }, outputs : {} };
		};

		it('draws one input row under the released handle, taking a curve, a surface, a solid or a mesh, and one output row under "solid"', function () {
			TRANSFORMS.forEach(function (type) {
				var t = Graph.REGISTRY[type], rows = W.rowsOf(t);
				rows.inputs.filter(function (r) { return r.port.kind == 'geometry'; }).length.should.equal(0, type);
				var merged = rows.inputs.filter(function (r) { return r.merged != null; });
				merged.length.should.equal(1, type);
				merged[0].key.should.equal('of');
				merged[0].merged.should.equal('geometry');
				W.wantOf(merged[0]).should.eql({ geometry : GEOMETRY });
				rows.inputs.length.should.equal(Object.keys(t.inputs).length - 1, type);
				rows.inputs[0].key.should.equal('of');
				rows.outputs.map(function (o) { return o.key; }).should.eql(['solid']);
				rows.outputs[0].merged.should.equal('geometry');
			});
		});

		it('draws a node with no merged port exactly as the registry lists it, one row and one handle per port', function () {
			['primitive/box', 'boolean/union', 'freeform/pipe', 'curve/arc', 'mesh/from-solid', 'number'].forEach(function (type) {
				var t = Graph.REGISTRY[type], rows = W.rowsOf(t);
				rows.inputs.map(function (r) { return r.key; }).should.eql(Object.keys(t.inputs), type);
				rows.outputs.map(function (r) { return r.key; }).should.eql(Object.keys(t.outputs), type);
				rows.inputs.concat(rows.outputs).forEach(function (r) { should(r.merged).equal(undefined); });
			});
		});

		it('writes a box dropped on a move into "of" and deletes "geometry", an arc into "geometry" and deletes "of", in one call', function () {
			var d = doc(); d.nodes.mv.in = { geometry : '@arc' };
			W.route(d, { source : 'box', sourceHandle : 'solid', target : 'mv', targetHandle : 'of' });
			d.nodes.mv.in.should.eql({ of : '@box' });
			W.route(d, { source : 'arc', sourceHandle : 'curve', target : 'mv', targetHandle : 'of' });
			d.nodes.mv.in.should.eql({ geometry : '@arc' });
			W.route(d, { source : 'ms', sourceHandle : 'mesh', target : 'mv', targetHandle : 'of' });
			d.nodes.mv.in.should.eql({ geometry : '@ms' });
			W.route(d, { source : 'other', sourceHandle : 'solid', target : 'm', targetHandle : 'of' });
			d.nodes.m.in.should.eql({ of : '@other', x : 5 });
		});

		it('leaves the rest of the document as it was', function () {
			var d = doc(), before = clone(d);
			W.route(d, { source : 'arc', sourceHandle : 'curve', target : 'm', targetHandle : 'of' });
			Object.keys(before.nodes).filter(function (id) { return id != 'm'; }).forEach(function (id) { d.nodes[id].should.eql(before.nodes[id], id); });
			d.nodes.m.in.should.eql({ geometry : '@arc', x : 5 });
		});

		it('writes a wire from a move into a port that takes a solid as "@m" and into any other as "@m.geometry", by what the move gives', function () {
			var d = doc();
			// a box moved: a solid; into a union and into another move's one input
			W.route(d, { source : 'm', sourceHandle : 'solid', target : 'u', targetHandle : 'a' });
			d.nodes.u.in.a.should.equal('@m');
			W.route(d, { source : 'm', sourceHandle : 'solid', target : 'mv', targetHandle : 'of' });
			d.nodes.mv.in.should.eql({ of : '@m' });
			// an arc moved: a curve, into a pipe's path and into another move's one input
			d.nodes.m.in = { geometry : '@arc' };
			W.route(d, { source : 'm', sourceHandle : 'solid', target : 'pp', targetHandle : 'path' });
			d.nodes.pp.in.path.should.equal('@m.geometry');
			W.route(d, { source : 'm', sourceHandle : 'solid', target : 'mv', targetHandle : 'of' });
			d.nodes.mv.in.should.eql({ geometry : '@m.geometry' });
		});

		it('writes a wire from a move with nothing wired as "@id" into a solid port and "@id.geometry" into any other', function () {
			var d = doc(); d.nodes.m.in = {};
			W.route(d, { source : 'm', sourceHandle : 'solid', target : 'u', targetHandle : 'b' });
			d.nodes.u.in.b.should.equal('@m');
			W.route(d, { source : 'm', sourceHandle : 'solid', target : 'pp', targetHandle : 'path' });
			d.nodes.pp.in.path.should.equal('@m.geometry');
		});

		it('writes a plain wire as connect does, and leaves every other node type alone', function () {
			var d = doc();
			W.route(d, { source : 'arc', sourceHandle : 'curve', target : 'pp', targetHandle : 'path' });
			d.nodes.pp.in.should.eql({ path : '@arc' });
			var e = clone(d);
			W.connect(e, { source : 'arc', sourceHandle : 'curve', target : 'pp', targetHandle : 'path' });
			e.should.eql(d);
		});

		it('maps a wire held by "geometry", or leaving a geometry output, onto the merged handles', function () {
			var g = read('test/fixtures/wires/geometry.graph.json');
			var edges = W.edgesOf(g, registryTypes(g)), byId = {};
			edges.forEach(function (e) { byId[e.id] = e; });
			['m', 'ro', 'sc', 'pc', 'm2', 'mm'].forEach(function (id) {
				var e = byId[id + '.geometry'];
				e.target.should.equal(id); e.targetHandle.should.equal('of', id);
				e.data.port.should.equal('geometry');
			});
			byId['m2.geometry'].source.should.equal('m');
			byId['m2.geometry'].sourceHandle.should.equal('solid');
			byId['m2.geometry'].className.should.equal('e-curve');
			byId['tube.path'].source.should.equal('m2');
			byId['tube.path'].sourceHandle.should.equal('solid');
			byId['tube.path'].className.should.equal('e-curve');
			byId['mm.geometry'].className.should.equal('e-mesh');
			// the released wire stays on its handle and its class
			byId['mb.of'].targetHandle.should.equal('of'); byId['mb.of'].className.should.equal('e-solid');
			byId['u.a'].sourceHandle.should.equal('solid'); byId['u.a'].className.should.equal('e-solid');
			Object.keys(byId).forEach(function (id) { byId[id].data.verdict.should.equal('exact', id); });
		});

		it('draws one edge from the same handle for each wire out of a shared curve, each of the curve class', function () {
			var d = read('test/fixtures/wires/curve-shared.graph.json');
			var edges = W.edgesOf(d, registryTypes(d)).filter(function (e) { return e.source == 'rail'; });
			edges.length.should.equal(2);
			edges[0].sourceHandle.should.equal(edges[1].sourceHandle);
			edges.forEach(function (e) { e.className.should.equal('e-curve'); e.data.src.should.equal('curve'); e.data.dst.should.equal('curve'); e.data.kind.should.equal('function'); });
		});

		it('judges a wire a hand-written document holds: a point in "geometry" is refused, with the table\'s verdict', function () {
			var d = doc(); d.nodes.mv.in = { geometry : '@w' };
			var e = W.edgesOf(d, registryTypes(d)).filter(function (x) { return x.id == 'mv.geometry'; })[0];
			e.data.verdict.should.equal('refused'); e.data.src.should.equal('point'); e.data.dst.should.equal('geometry');
			// a curve in "of" is refused too, though the row would take a curve
			d.nodes.mv.in = { of : '@arc' };
			W.edgesOf(d, registryTypes(d)).filter(function (x) { return x.id == 'mv.of'; })[0].data.verdict.should.equal('refused');
		});
	});

	describe("a transform's input and output show what is wired (D-18)", function () {
		var doc = function () {
			return { version : 2, nodes : { box : { type : 'primitive/box', label : 'Box' }, arc : { type : 'curve/arc', label : 'Arc' }, ms : { type : 'mesh/from-solid', in : { of : '@box' } },
				mb : { type : 'transform/move', in : { of : '@box' } }, ma : { type : 'transform/move', in : { geometry : '@arc' } }, mm : { type : 'transform/move', in : { geometry : '@ms' } },
				mn : { type : 'transform/move' }, mc : { type : 'transform/move', in : { geometry : '@ma.geometry' } } }, outputs : {} };
		};

		it('transform input row shows what is wired', function () {
			var d = doc(), L = function (id) { return W.inputLook(d, id); };
			var pick = function (l) { return { 'class' : l.class, label : l.label, tag : l.tag }; };
			pick(L('mb')).should.eql({ 'class' : 'h-solid', label : 'solid', tag : null });
			L('mb').text.should.equal('← Box');
			pick(L('ma')).should.eql({ 'class' : 'h-curve', label : 'geometry', tag : 'curve' });
			L('ma').text.should.equal('← Arc');
			pick(L('mm')).should.eql({ 'class' : 'h-mesh', label : 'geometry', tag : 'mesh' });
			pick(L('mn')).should.eql({ 'class' : 'h-geometry', label : 'geometry', tag : 'geometry' });
			L('mn').text.should.equal('connect any geometry');
			// through a chain, the wire's own type
			pick(L('mc')).should.eql({ 'class' : 'h-curve', label : 'geometry', tag : 'curve' });
			// the tooltips keep the kinds, and name the type shown
			L('mb').title.should.equal('solid: solid. Takes a curve, a surface, a solid or a mesh.');
			L('ma').title.should.equal('geometry: curve. Takes a curve, a surface, a solid or a mesh.');
			L('mn').title.should.equal('geometry: any geometry. Takes a curve, a surface, a solid or a mesh.');
			should(W.inputLook(d, 'box')).equal(null);
		});

		it('follows its input with its output: the released solid output, the type and tag of what is resolved, or the generic port', function () {
			var d = doc();
			var pick = function (l) { return { 'class' : l.class, label : l.label, tag : l.tag }; };
			pick(W.outputLook(d, 'mb')).should.eql({ 'class' : 'h-solid', label : 'solid', tag : null });
			pick(W.outputLook(d, 'ma')).should.eql({ 'class' : 'h-curve', label : 'geometry', tag : 'curve' });
			pick(W.outputLook(d, 'mm')).should.eql({ 'class' : 'h-mesh', label : 'geometry', tag : 'mesh' });
			pick(W.outputLook(d, 'mn')).should.eql({ 'class' : 'h-geometry', label : 'geometry', tag : 'geometry' });
			pick(W.outputLook(d, 'mc')).should.eql({ 'class' : 'h-curve', label : 'geometry', tag : 'curve' });
			// it is the type the library resolves
			['ma', 'mm', 'mc'].forEach(function (id) { W.outputLook(d, id).type.should.equal(Graph.resolvedType(d, id, 'geometry').type, id); });
			should(W.outputLook(d, 'box')).equal(null);
		});

		it('shows the row of a dropped arc as a curve, while the document before the drop (what undo restores) still shows a solid', function () {
			var d = doc(), before = clone(d);
			W.route(d, { source : 'arc', sourceHandle : 'curve', target : 'mb', targetHandle : 'of' });
			d.nodes.mb.in.should.eql({ geometry : '@arc' });
			var l = W.inputLook(d, 'mb');
			[l.class, l.label, l.tag].should.eql(['h-curve', 'geometry', 'curve']);
			var o = W.inputLook(before, 'mb');
			[o.class, o.label, o.tag].should.eql(['h-solid', 'solid', null]);
			W.outputLook(d, 'mb').class.should.equal('h-curve');
			W.outputLook(before, 'mb').class.should.equal('h-solid');
		});

		it('existing transforms keep their input row', function () {
			var base = require('./support/wireBaseline.cjs');
			var checked = 0, top = 0, inside = 0, named = [], unreadable = [];
			var each = function (d, file, scope) {
				Object.keys(d.nodes).forEach(function (id) {
					if (Graph.REGISTRY[d.nodes[id].type] == null || d.nodes[id].type.indexOf('transform/') != 0) return;
					var n = d.nodes[id], r = n.in.of.slice(1).split('.')[0];
					var l = W.inputLook(d, id), o = W.outputLook(d, id);
					var at = file + ' ' + scope + id;
					// what origin/main draws for this row: the solid dot, the port's label, no tag, and the node it is wired to (the editor's
					// reference reading takes no "-" in an output name: crank-pair's rod2 is wired to "@crank2.connecting-rod", reads "connect a solid"
					// and draws no wire at origin/main, and so it does here)
					var readable = /^@([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_ ]*))?$/.test(n.in.of.trim());
					if (!readable) unreadable.push(at);
					var text = readable ? '← ' + (d.nodes[r].label || r) : 'connect a solid';
					var ok = l.class == 'h-solid' && l.label == 'solid' && l.tag === null && l.text == text
						&& o.class == 'h-solid' && o.label == 'solid' && o.tag === null;
					if (!ok) named.push(at);
					checked++;
				});
			};
			base.FIXTURES.forEach(function (f) {
				var d = read(f.file);
				var before = checked;
				each(d, f.file, '');
				top += checked - before;
				Object.keys(d.components || {}).forEach(function (name) { var b2 = checked; each(d.components[name], f.file, name + '/'); inside += checked - b2; });
			});
			named.should.eql([]);
			unreadable.should.eql(['test/fixtures/formats/crank-pair.graph.json rod2']);
			// 50 and 2 at the baseline; the batten bracket sample (#281) adds 9 at the top (the window, four screws, the slot's
			// two moves, the two end corners) and 6 inside its components (a countersunk hole's bore and cone, the end
			// corners' two boxes and two cylinders)
			top.should.equal(59);
			inside.should.equal(8);
			checked.should.equal(67);
		});
	});

	// ---------------------------------------------------------------- dragging a wire
	describe('dragging a wire says what fits, what converts and why the rest is refused', function () {
		var N = function (label, id) { return label + ' (' + id + ')'; };

		it('refusal, no conversion exists: names both nodes, the port, both types and a different source', function () {
			W.refusalText({ why : 'type', from : N('Offset', 'offset1'), have : 'surface', to : N('Fillet', 'fillet1'), port : 'solid', want : 'solid', accept : { verdict : 'refused', why : 'none' } })
				.should.equal('Offset (offset1) gives a surface, but Fillet (fillet1) takes a solid at "solid". A surface cannot become a solid. Connect a solid output instead.');
		});

		it('refusal, a lossy conversion has a node: names the converter by its title in the registry', function () {
			var lossy = lib.Wires.accepts('mesh', 'solid');
			lossy.should.have.property('why', 'lossy');
			W.refusalText({ why : 'type', from : N('Box', 'box1'), have : 'solid', to : N('Slicer', 'slicer1'), port : 'mesh', want : 'mesh', accept : lossy })
				.should.equal('Box (box1) gives a solid, but Slicer (slicer1) takes a mesh at "mesh". Turning a solid into a mesh loses information, so it is never done silently. Add a "Solid to mesh" node between them.');
		});

		it('refusal, a generic port that does not list the kind: names the kinds it takes and the node and port', function () {
			W.refusalText({ why : 'type', from : N('Point', 'p'), have : 'point', to : N('Move', 'm'), port : 'geometry', want : { geometry : GEOMETRY }, accept : { verdict : 'refused', why : 'kind' } })
				.should.equal('Move (m) takes a curve, a surface, a solid or a mesh at "geometry", not a point. Connect a curve, a surface, a solid or a mesh output instead.');
			W.refusalText({ why : 'type', from : N('Point', 'p'), have : 'point', to : N('X', 'x'), port : 'g', want : { geometry : ['curve'] }, accept : { verdict : 'refused', why : 'kind' } })
				.should.equal('X (x) takes a curve at "g", not a point. Connect a curve output instead.');
		});

		it('refusal, a node\'s own output', function () {
			W.refusalText({ why : 'own', node : N('Pipe', 'pipe1') }).should.equal('Pipe (pipe1) cannot take its own output. Connect an output of another node instead.');
		});

		it('refusal, an output to an output or an input to an input', function () {
			W.refusalText({ why : 'ends' }).should.equal('Connect an output (on the right) to an input (on the left).');
		});

		it('refusal writes an integer with its article and a text as "some text", and takes the converter title from the registry', function () {
			W.refusalText({ why : 'type', from : 'A (a)', have : 'text', to : 'B (b)', port : 'width', want : 'number', accept : { verdict : 'refused', why : 'none' } })
				.should.equal('A (a) gives some text, but B (b) takes a number at "width". Some text cannot become a number. Connect a number output instead.');
			W.refusalText({ why : 'type', from : 'A (a)', have : 'number', to : 'B (b)', port : 'count', want : 'integer', accept : { verdict : 'refused', why : 'none' } })
				.should.equal('A (a) gives a number, but B (b) takes an integer at "count". A number cannot become an integer. Connect an integer output instead.');
			W.refusalText({ why : 'type', from : 'M (m)', have : 'geometry', to : 'B (b)', port : 'width', want : 'number', accept : { verdict : 'refused', why : 'none' } })
				.should.equal('M (m) gives any geometry, but B (b) takes a number at "width". Any geometry cannot become a number. Connect a number output instead.');
			Graph.REGISTRY[lib.Wires.CONVERSIONS.entries[3].converter].title.should.equal('Solid to mesh');
		});

		it('refusal never says invalid, error or oops, and keeps a 60-character label whole and a script as plain text', function () {
			var long = 'Rim of the wide three-handled storage jar from the south wall'.slice(0, 60);
			long.length.should.equal(60);
			var cases = [{ why : 'ends' }, { why : 'own', node : N(long, 'x') },
				{ why : 'type', from : N(long, 'x'), have : 'curve', to : N('<img src=x onerror=1>', 'y'), port : 'a', want : 'solid', accept : { verdict : 'refused', why : 'none' } },
				{ why : 'type', from : N(long, 'x'), have : 'solid', to : N(long, 'y'), port : 'mesh', want : 'mesh', accept : lib.Wires.accepts('mesh', 'solid') },
				{ why : 'type', from : N(long, 'x'), have : 'point', to : N(long, 'y'), port : 'geometry', want : { geometry : GEOMETRY }, accept : { verdict : 'refused', why : 'kind' } }];
			cases.forEach(function (c, i) {
				var t = W.refusalText(c);
				// (the script payload of the third case holds the letters "error" itself)
				if (i != 2) t.should.not.match(/invalid|error|oops/i);
				// (the sentence for a generic port names the port's node and not the source's)
				if (c.from && !(c.want && c.want.geometry)) t.should.containEql(c.from);
				if (c.to) t.should.containEql(c.to);
				if (c.node) t.should.containEql(c.node);
			});
			W.refusalText(cases[2]).should.containEql('<img src=x onerror=1>');
			lib.Wires.CONVERSIONS.entries.forEach(function (c) { c.note.should.not.match(/invalid|error|oops/i); });
		});

		it('conversion card reads "{src} → {dst}: {note}" with the note from the library\'s table', function () {
			W.conversionCard('point', 'vector').should.equal('point → vector: the vector from the origin to the point');
			W.conversionCard('number', 'domain').should.equal('number → domain: the domain from 0 to the number');
			lib.Wires.CONVERSIONS.entries.filter(function (c) { return c.lossless; }).forEach(function (c) {
				W.conversionCard(c.from, c.to).should.equal(c.from + ' → ' + c.to + ': ' + c.note);
			});
		});

		it('classify gives exact for the same type, a curve into a curve port and a listed kind into a transform\'s one input', function () {
			var path = Graph.REGISTRY['freeform/pipe'].inputs.path, a = Graph.REGISTRY['boolean/union'].inputs.a;
			W.classify('curve', W.wantOf({ key : 'path', port : path })).class.should.equal('exact');
			W.classify('solid', W.wantOf({ key : 'a', port : a })).class.should.equal('exact');
			var merged = W.rowsOf(Graph.REGISTRY['transform/move']).inputs[0];
			GEOMETRY.forEach(function (t) { W.classify(t, W.wantOf(merged)).class.should.equal('exact', t); });
			['point', 'number', 'text'].forEach(function (t) { W.classify(t, W.wantOf(merged)).class.should.equal('refused', t); });
		});

		it('classify gives converted for a table entry, refused otherwise, and refused for the dragged port\'s own node', function () {
			var vec = Graph.REGISTRY['vector'].inputs.value, dom = Graph.REGISTRY['domain'].inputs.value;
			W.classify('point', W.wantOf({ key : 'value', port : vec })).class.should.equal('converted');
			W.classify('number', W.wantOf({ key : 'value', port : dom })).class.should.equal('converted');
			W.classify('vector', W.wantOf({ key : 'value', port : Graph.REGISTRY['point'].inputs.value })).class.should.equal('refused');
			W.classify('solid', 'mesh').class.should.equal('refused');
			W.classify('solid', W.wantOf({ key : 'a', port : Graph.REGISTRY['boolean/union'].inputs.a }), true).class.should.equal('refused');
			W.classify('solid', null).class.should.equal('refused');
		});

		it('classify judges a drag from a transform output with nothing wired by the kinds it may give, exact where one fits', function () {
			var a = Graph.REGISTRY['boolean/union'].inputs.a, path = Graph.REGISTRY['freeform/pipe'].inputs.path, width = Graph.REGISTRY['primitive/box'].inputs.width;
			W.classify(GEOMETRY, W.wantOf({ key : 'a', port : a })).class.should.equal('exact');
			W.classify('geometry', W.wantOf({ key : 'path', port : path })).class.should.equal('exact');
			W.classify('geometry', W.wantOf({ key : 'width', port : width })).class.should.equal('refused');
		});

		// a document to drag over
		var doc = function () {
			return { version : 2, nodes : { p : { type : 'point', label : 'Origin' }, v : { type : 'vector' }, box : { type : 'primitive/box' }, arc : { type : 'curve/arc' },
				u : { type : 'boolean/union' }, pp : { type : 'freeform/pipe' }, mv : { type : 'transform/move' }, mb : { type : 'transform/move', in : { of : '@box' } },
				ma : { type : 'transform/move', in : { geometry : '@arc' } }, mp : { type : 'transform/move', in : { geometry : '@p' } }, nm : { type : 'number' } }, outputs : {} };
		};
		var out = function (node, handle) { return { node : node, handle : handle, side : 'source' }; };
		var inp = function (node, handle) { return { node : node, handle : handle, side : 'target' }; };

		it('judges a drag from a point over a vector port as converted, with the conversion card', function () {
			var d = doc(), j = W.judge(d, registryTypes(d), out('p', 'value'), inp('v', 'value'));
			j.class.should.equal('converted');
			j.text.should.equal('point → vector: the vector from the origin to the point');
		});

		it('judges a drag from a curve over a solid port as refused, with the sentence the note shows', function () {
			var d = doc(), j = W.judge(d, registryTypes(d), out('arc', 'curve'), inp('u', 'a'));
			j.class.should.equal('refused');
			j.text.should.equal('Arc (arc) gives a curve, but Union (u) takes a solid at "a". A curve cannot become a solid. Connect a solid output instead.');
			W.dragClass(d, registryTypes(d), out('arc', 'curve'), inp('u', 'a')).should.equal('drag-refused');
			W.dragClass(d, registryTypes(d), out('arc', 'curve'), inp('pp', 'path')).should.equal('drag-exact');
			W.dragClass(d, registryTypes(d), out('p', 'value'), inp('v', 'value')).should.equal('drag-converted');
			W.dragClass(d, registryTypes(d), out('p', 'value'), out('p', 'value')).should.equal('');
		});

		it('judges a drag from an input too: every output is classified against the port it was dragged from', function () {
			var d = doc();
			W.judge(d, registryTypes(d), inp('u', 'a'), out('box', 'solid')).class.should.equal('exact');
			var j = W.judge(d, registryTypes(d), inp('u', 'a'), out('arc', 'curve'));
			j.class.should.equal('refused');
			j.text.should.equal('Arc (arc) gives a curve, but Union (u) takes a solid at "a". A curve cannot become a solid. Connect a solid output instead.');
			W.judge(d, registryTypes(d), inp('v', 'value'), out('p', 'value')).class.should.equal('converted');
		});

		it('refuses the own node and the wrong end, naming both ways', function () {
			var d = doc();
			W.judge(d, registryTypes(d), out('mb', 'solid'), inp('mb', 'of')).should.eql({ class : 'refused', text : 'Move (mb) cannot take its own output. Connect an output of another node instead.' });
			W.judge(d, registryTypes(d), out('box', 'solid'), out('p', 'value')).should.eql({ class : 'refused', text : 'Connect an output (on the right) to an input (on the left).' });
			W.judge(d, registryTypes(d), inp('u', 'a'), inp('u', 'b')).class.should.equal('refused');
		});

		it('judges a drag from a transform output by what it gives now: a solid, a curve, or any geometry while its input is unwired', function () {
			var d = doc(), t = registryTypes(d);
			W.judge(d, t, out('mb', 'solid'), inp('u', 'a')).class.should.equal('exact');
			W.judge(d, t, out('mb', 'solid'), inp('pp', 'path')).class.should.equal('refused');
			W.judge(d, t, out('ma', 'solid'), inp('pp', 'path')).class.should.equal('exact');
			W.judge(d, t, out('ma', 'solid'), inp('u', 'a')).text.should.equal('Move (ma) gives a curve, but Union (u) takes a solid at "a". A curve cannot become a solid. Connect a solid output instead.');
			// nothing wired: it may give any of the four kinds, so a solid port and a curve port both fit, and a number port does not
			W.judge(d, t, out('mv', 'solid'), inp('u', 'a')).class.should.equal('exact');
			W.judge(d, t, out('mv', 'solid'), inp('pp', 'path')).class.should.equal('exact');
			var j = W.judge(d, t, out('mv', 'solid'), inp('box', 'width'));
			j.class.should.equal('refused');
			j.text.should.equal('Move (mv) gives any geometry, but Box (box) takes a number at "width". Any geometry cannot become a number. Connect a number output instead.');
			// into another transform's one input: every kind fits
			W.judge(d, t, out('ma', 'solid'), inp('mv', 'of')).class.should.equal('exact');
		});

		it('refuses a point at a transform\'s one input, naming the kinds it takes and the label the row shows', function () {
			var d = doc(), t = registryTypes(d);
			W.judge(d, t, out('p', 'value'), inp('mv', 'of')).text.should.equal('Origin (p) gives a point, but Move (mv) takes a curve, a surface, a solid or a mesh at "geometry", not a point. Connect a curve, a surface, a solid or a mesh output instead.'.replace('Origin (p) gives a point, but ', ''));
			// with a solid wired the row is labelled "solid"
			W.judge(d, t, out('p', 'value'), inp('mb', 'of')).text.should.equal('Move (mb) takes a curve, a surface, a solid or a mesh at "solid", not a point. Connect a curve, a surface, a solid or a mesh output instead.');
			W.judge(d, t, out('p', 'value'), inp('mv', 'of')).class.should.equal('refused');
			// the line's type follows what is dragged
			W.dragType(d, t, out('p', 'value')).should.equal('point');
			W.dragType(d, t, out('mb', 'solid')).should.equal('solid');
			W.dragType(d, t, out('ma', 'solid')).should.equal('curve');
			W.dragType(d, t, out('mv', 'solid')).should.equal('geometry');
			W.dragType(d, t, inp('u', 'a')).should.equal('solid');
		});

		it('gives the nodes of a document their names as sentences do: the label as shown, then the id', function () {
			W.nodeName('Rim', 'Pipe', 'pipe1').should.equal('Rim (pipe1)');
			W.nodeName(undefined, 'Pipe', 'pipe1').should.equal('Pipe (pipe1)');
		});
	});

	// ---------------------------------------------------------------- the node view, wired in
	describe('the node view uses the rules above, and nothing from the document reaches the DOM as markup', function () {
		var main = fs.readFileSync(path.join(root, 'editor', 'main.tsx'), 'utf8');
		var wires = fs.readFileSync(path.join(root, 'editor', 'wires.ts'), 'utf8');

		it('draws its rows, edges, drops and drags with editor/wires.ts', function () {
			['edgesOf', 'rowsOf', 'inputLook', 'outputLook', 'route(', 'judge(', 'onConnectStart', 'onConnectEnd', 'connectionLineStyle'].forEach(function (w) { main.should.containEql(w); });
			main.should.containEql('tell( j.text, 8000 )');
			main.should.containEql('const tell = ( text : string, ms = 4000 )');
			main.should.not.containEql('Graph.accepts');
		});

		it('renders texts as text', function () {
			main.should.not.match(/innerHTML|dangerouslySetInnerHTML/);
			wires.should.not.match(/innerHTML|dangerouslySetInnerHTML/);
			// the 3D view's one use, to empty its host when it goes, lives in the drawing adapter since #195
			var view = fs.readFileSync(path.join(root, 'packages', 'draw-three', 'src', 'View.ts'), 'utf8');
			(view.match(/innerHTML/g) || []).length.should.equal(1);
			view.should.containEql('el.innerHTML = ""');
			// the shelf's labels are the overlay layer's since #650 (editor/overlay/labels.ts), and are text (textContent), as
			// is every text of the overlay
			var overlay = path.join(root, 'editor', 'overlay');
			fs.readdirSync(overlay).forEach(function (f) { fs.readFileSync(path.join(overlay, f), 'utf8').should.not.match(/innerHTML|dangerouslySetInnerHTML|insertAdjacentHTML|outerHTML/, f); });
			var labels = fs.readFileSync(path.join(root, 'editor', 'overlay', 'labels.ts'), 'utf8');
			labels.should.containEql('div.textContent = l.text');
			labels.should.containEql('s.textContent = l.note');
		});

		it('writes no conversion note and no converter title of its own', function () {
			wires.should.not.containEql('the vector from the origin');
			wires.should.not.containEql('Solid to mesh');
			wires.should.not.containEql('mesh/from-solid');
			wires.should.containEql('CONVERSIONS');
			wires.should.containEql('resolvedType');
		});
	});
});

describe('a control for each value, and its text (#175)', function () {
	this.timeout(budget(60000));

	describe('literalText and parseLiteral', function () {
		it('writes a point, a vector and a domain as comma-separated values, a number as a number and an expression as written', function () {
			W.literalText('point', [1, 'w * 2', 0]).should.equal('1, w * 2, 0');
			W.literalText('vector', [0, 0, 1]).should.equal('0, 0, 1');
			W.literalText('domain', [0, 12.5]).should.equal('0, 12.5');
			W.literalText('integer', 7).should.equal('7');
			W.literalText('integer', 'n * 2').should.equal('n * 2');
			W.literalText('boolean', false).should.equal('false');
			W.literalText('colour', '#B5653A').should.equal('#B5653A');
		});

		it('reads comma-separated values into a point, a vector and a domain: a number where it is written as one', function () {
			W.parseLiteral('point', '1, w * 2, 0').should.eql({ ok : true, value : [1, 'w * 2', 0] });
			W.parseLiteral('vector', ' -1.5 ,2e-1, .5 ').should.eql({ ok : true, value : [-1.5, 0.2, 0.5] });
			W.parseLiteral('domain', '0, a + 1').should.eql({ ok : true, value : [0, 'a + 1'] });
			// an expression may call a function with commas of its own
			W.parseLiteral('point', 'max( a, b ), 0, 1').should.eql({ ok : true, value : ['max( a, b )', 0, 1] });
		});

		it('writes what it reads: the text of a value reads back as the value', function () {
			var vals = { point : [1, 'w * 2', 0], vector : [0, 0, 1], domain : [-3, 'n'], integer : 5, boolean : true, colour : '#a0b1c2',
				plane : { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 'h', 0] },
				curve : { degree : 1, knots : [0, 0, 1, 1], points : [[0, 0, 0], [1, 2, 3]] },
				surface : { degreeU : 1, degreeV : 1, knotsU : [0, 0, 1, 1], knotsV : [0, 0, 1, 1], points : [[[0, 0, 0], [0, 1, 0]], [[1, 0, 0], [1, 1, 0]]] } };
			Object.keys(vals).forEach(function (t) { W.parseLiteral(t, W.literalText(t, vals[t])).should.eql({ ok : true, value : vals[t] }, t); });
		});

		it('refuses with the reason Wires.check gives', function () {
			var r = W.parseLiteral('domain', '0, 1, 2');
			r.ok.should.equal(false);
			r.reason.should.equal(lib.Wires.check('domain', [0, 1, 2]));
			W.parseLiteral('point', '1, 2').reason.should.equal(lib.Wires.check('point', [1, 2]));
			W.parseLiteral('point', '1, , 3').ok.should.equal(false);
			W.parseLiteral('boolean', 'yes').reason.should.equal('a boolean is true or false');
			W.parseLiteral('integer', '2.5').ok.should.equal(false);
			W.parseLiteral('integer', '').ok.should.equal(false);
			W.parseLiteral('integer', 'n * 2').should.eql({ ok : true, value : 'n * 2' });
			W.parseLiteral('integer', '4').should.eql({ ok : true, value : 4 });
			W.parseLiteral('boolean', 'true').should.eql({ ok : true, value : true });
		});

		it('refuses a colour that is not #rrggbb and keeps one that is as written', function () {
			W.parseLiteral('colour', 'red').ok.should.equal(false);
			W.parseLiteral('colour', 'red').reason.should.equal('a colour is written #rrggbb');
			W.parseLiteral('colour', '#B5653A').should.eql({ ok : true, value : '#B5653A' });
			W.parseLiteral('colour', '  #b5653a ').should.eql({ ok : true, value : '#b5653a' });
		});

		it('reads a plane, a curve and a surface as JSON, refusing JSON that is not one with the reason', function () {
			W.parseLiteral('plane', '{"origin":[0,0,0],"x":[1,0,0],"y":[0,1,0]}').ok.should.equal(true);
			var bad = W.parseLiteral('plane', '{"origin":[0,0,0],"x":[1,0,0]}');
			bad.ok.should.equal(false); bad.reason.should.equal('a plane needs "y"');
			W.parseLiteral('plane', '{"origin":').ok.should.equal(false);
			W.parseLiteral('plane', '{"origin":').reason.should.match(/^a plane is written as JSON/);
			W.parseLiteral('curve', '{"degree":3,"knots":[0,1],"points":[[0,0,0]]}').ok.should.equal(false);
			W.parseLiteral('curve', '[1,2,3]').reason.should.equal(lib.Wires.check('curve', [1, 2, 3]));
			W.parseLiteral('surface', '{"degreeU":1}').reason.should.equal(lib.Wires.check('surface', { degreeU : 1 }));
		});

		it('refuses a type that is wired and never written: a solid, a mesh, a number and a text', function () {
			['solid', 'mesh', 'number', 'text'].forEach(function (t) { W.parseLiteral(t, '1').ok.should.equal(false, t); });
		});

		it('parses a plane with a "__proto__" key as an unknown key and leaves Object.prototype as it was', function () {
			var before = Object.getOwnPropertyNames(Object.prototype).sort();
			var r = W.parseLiteral('plane', '{"origin":[0,0,0],"x":[1,0,0],"y":[0,1,0],"__proto__":{"polluted":true}}');
			r.ok.should.equal(false);
			r.reason.should.match(/"__proto__" is not a key of a plane/);
			should(({}).polluted).equal(undefined);
			Object.getOwnPropertyNames(Object.prototype).sort().should.eql(before);
			// a value that is accepted is the parsed object itself, with only its own keys
			var ok = W.parseLiteral('plane', '{"origin":[0,0,0],"x":[1,0,0],"y":[0,1,0]}').value;
			Object.keys(ok).should.eql(['origin', 'x', 'y']);
		});

		it('writes a value into a node as a copy', function () {
			var node = { type : 'plane', in : { other : 1 } }, v = { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0] };
			W.writeLiteral(node, 'value', v);
			node.in.should.eql({ other : 1, value : v });
			node.in.value.should.not.equal(v);
			node.in.value.origin.should.not.equal(v.origin);
		});
	});

	describe('the controls in the node view', function () {
		var main = fs.readFileSync(path.join(root, 'editor', 'main.tsx'), 'utf8');

		it('gives each literal-capable port its control, built on the parsing of editor/wires.ts, one edit being one changed()', function () {
			['parseLiteral', 'literalText', 'writeLiteral', 'ToggleField'].forEach(function (w) { main.should.containEql(w); });
			main.should.containEql('function LiteralInput');
			main.should.containEql('function BooleanInput');
			main.should.containEql('function IntegerInput');
			main.should.containEql('function ColourInput');
		});
	});
});

describe('the literal controls look (#175)', function () {
	it('marks a field bad in the bad colour, with a ring, so colour is not the only signal (the field also names the reason in its title and name)', function () {
		var html = fs.readFileSync(path.join(root, 'editor', 'index.html'), 'utf8');
		html.should.containEql('.row input.lit.bad{border-color:var(--bad);color:var(--bad);box-shadow:0 0 0 1px var(--bad) inset}');
		var main = fs.readFileSync(path.join(root, 'editor', 'main.tsx'), 'utf8');
		main.should.containEql('aria-invalid={bad != null}');
		main.should.containEql('title={bad ?? literalHint( type )}');
	});
});

describe('conversions, types and failures on the wire, and the Port types legend (#175)', function () {
	this.timeout(budget(120000));

	var read = function (f) { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); };
	var registryTypes = function (d) { return function (id) { return Graph.REGISTRY[d.nodes[id].type] || null; }; };
	var html = fs.readFileSync(path.join(root, 'editor', 'index.html'), 'utf8');
	var style = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
	var main = fs.readFileSync(path.join(root, 'editor', 'main.tsx'), 'utf8');
	var esc = function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
	var rule = function (selector) {
		var m = new RegExp('(?:^|[}\\s])' + esc(selector) + '\\s*\\{([^}]*)\\}', 'm').exec(style);
		return m == null ? null : m[1].trim();
	};
	var data = function (o) { return Object.assign({ src : null, dst : null, verdict : 'exact', port : 'x', failed : false }, o); };

	describe('the chip, the label and the words of a wire', function () {
		it('says a converted wire "point → vector", with the dot and border of the type it becomes', function () {
			W.chipText(data({ src : 'point', dst : 'vector', verdict : 'converted' })).should.equal('point → vector');
			var c = W.chipOf(data({ src : 'point', dst : 'vector', verdict : 'converted' }));
			c.should.eql({ text : 'point → vector', token : '--w-placement', failed : false });
			W.chipOf(data({ src : 'number', dst : 'domain', verdict : 'converted' })).should.eql({ text : 'number → domain', token : '--num', failed : false });
			W.chipOf(data({ src : 'integer', dst : 'number', verdict : 'converted' })).text.should.equal('integer → number');
			W.chipAlways(data({ src : 'point', dst : 'vector', verdict : 'converted' })).should.equal(true);
		});

		it('names the type of any other wire, with its kind when the kind is known', function () {
			W.chipText(data({ src : 'curve', dst : 'curve' })).should.equal('curve');
			W.chipText(data({ src : 'curve', dst : 'curve', kind : 'arc' })).should.equal('curve · arc');
			W.chipOf(data({ src : 'curve', dst : 'curve' })).token.should.equal('--w-curve');
			W.chipText(data({ src : 'point', dst : 'point' })).should.equal('point');
			W.chipText(data({ src : 'mesh', dst : 'geometry' })).should.equal('mesh');
			W.chipAlways(data({ src : 'curve', dst : 'curve' })).should.equal(false);
		});

		it('shows no chip on a number wire or a solid wire, which look as they always did', function () {
			should(W.chipText(data({ src : 'number', dst : 'number' }))).equal(null);
			should(W.chipText(data({ src : 'solid', dst : 'solid' }))).equal(null);
			should(W.chipText(data({ src : null, dst : 'solid' }))).equal(null);
		});

		it('says a failed wire "× point → curve" in the bad colour, whatever its type', function () {
			W.chipText(data({ src : 'point', dst : 'curve', verdict : 'refused', failed : true })).should.equal('× point → curve');
			W.chipOf(data({ src : 'point', dst : 'solid', verdict : 'refused', failed : true })).should.eql({ text : '× point → solid', token : null, failed : true });
			// even a number wire shows it, and one whose source is not known
			W.chipText(data({ src : 'number', dst : 'solid', verdict : 'refused', failed : true })).should.equal('× number → solid');
			W.chipText(data({ src : null, dst : 'solid', failed : true })).should.equal('× nothing → solid');
			W.chipAlways(data({ failed : true })).should.equal(true);
		});

		it('labels an edge for a screen reader, ending ", converted" for a converted wire and ", failed" for a failed one', function () {
			W.edgeAria('Rail (rail)', 'curve', 'curve', 'Pipe (tube)', 'path', 'curve').should.equal('Rail (rail) curve (curve) to Pipe (tube) path (curve)');
			W.edgeAria('Origin (p)', 'value', 'point', 'Vector (v)', 'value', 'vector', 'converted').should.equal('Origin (p) value (point) to Vector (v) value (vector), converted');
			W.edgeAria('Point (p)', 'value', 'point', 'Union (u)', 'a', 'solid', 'failed').should.equal('Point (p) value (point) to Union (u) a (solid), failed');
		});

		it('gives every edge of a document its label, from the nodes and ports it joins', function () {
			var d = read('test/fixtures/wires/types.graph.json'), by = {};
			W.edgesOf(d, registryTypes(d)).forEach(function (e) { by[e.id] = e; });
			by['vp.value'].ariaLabel.should.equal('Point (p) value (point) to Vector (vp) value (vector), converted');
			by['dn.value'].ariaLabel.should.equal('Number (n) value (number) to Domain (dn) value (domain), converted');
			by['box.width'].ariaLabel.should.equal('Integer (i) value (integer) to Box (box) width (number), converted');
			var s = read('test/fixtures/wires/curve-shared.graph.json'), t = {};
			W.edgesOf(s, registryTypes(s)).forEach(function (e) { t[e.id] = e; });
			t['tube.path'].ariaLabel.should.equal('Curve from functions (rail) curve (curve) to Pipe (tube) path (curve)');
			Object.keys(by).forEach(function (id) { by[id].type.should.equal('wire'); });
		});

		it('reads the row of a failed wire "× {node} gives a {type}"', function () {
			var d = read('test/fixtures/wires/refused.graph.json'), e = W.edgesOf(d, registryTypes(d)).filter(function (x) { return x.id == 'u.a'; })[0];
			W.failedText(d, registryTypes(d), e).should.equal('× Point (p) gives a point');
			var i = { version : 2, nodes : { n : { type : 'integer', label : 'Count' }, u : { type : 'boolean/union', in : { a : '@n' } } }, outputs : {} };
			W.failedText(i, registryTypes(i), W.edgesOf(i, registryTypes(i))[0]).should.equal('× Count (n) gives an integer');
		});

		it('takes the note of a conversion from the library\'s table', function () {
			W.conversionNote('point', 'vector').should.equal(lib.Wires.CONVERSIONS.entries[0].note);
			W.conversionNote('integer', 'number').should.equal('the same value, as a number');
			should(W.conversionNote('curve', 'solid')).equal(null);
		});
	});

	describe('edgesOf draws a failed wire failed, and keeps it', function () {
		it('marks the point wired into a Union (a document written by hand) failed, class e-failed, and keeps it in the list', function () {
			var d = read('test/fixtures/wires/refused.graph.json'), before = JSON.stringify(d);
			var edges = W.edgesOf(d, registryTypes(d)), by = {};
			edges.forEach(function (e) { by[e.id] = e; });
			Object.keys(by).sort().should.eql(['u.a', 'u.b']);
			by['u.a'].className.should.equal('e-failed');
			// the valid wire beside it is drawn as it was
			by['u.b'].className.should.equal('e-solid'); by['u.b'].data.failed.should.equal(false);
			by['u.a'].data.should.eql({ src : 'point', dst : 'solid', verdict : 'refused', port : 'a', failed : true });
			// nothing is dropped from the document
			JSON.stringify(d).should.equal(before);
			d.nodes.u.in.a.should.equal('@p');
		});

		it('draws the valid wires of the same document as they were', function () {
			var d = read('test/fixtures/wires/refused.graph.json'); d.nodes.u.in.a = '@box';
			d.nodes.b2 = { type : 'primitive/box' }; d.nodes.u.in.b = '@b2';
			W.edgesOf(d, registryTypes(d)).forEach(function (e) { e.className.should.equal('e-solid'); e.data.failed.should.equal(false); });
		});

		it('marks the wire into the port an evaluation failed at', function () {
			var d = read('test/fixtures/wires/refused.graph.json'); d.nodes.u.in.a = '@box';
			var edges = W.edgesOf(d, registryTypes(d), {}, { stage : 'node', node : 'u', port : 'a' });
			edges.filter(function (e) { return e.data.failed; }).map(function (e) { return e.id; }).should.eql(['u.a']);
			edges.filter(function (e) { return e.id == 'u.a'; })[0].className.should.equal('e-failed');
			edges.filter(function (e) { return e.id == 'u.b'; })[0].data.failed.should.equal(false);
		});

		it('marks nothing for a failure that names a node or a port that does not exist, or no port', function () {
			var d = read('test/fixtures/wires/curve-shared.graph.json');
			[{ stage : 'node', node : 'nothing', port : 'path' }, { stage : 'node', node : 'tube', port : 'nothing' }, { stage : 'node', node : 'tube' },
				{ stage : 'document' }, { stage : 'node', node : 'rail', port : 'path' }, { stage : 'build', node : 'tube', port : 'radius' }].forEach(function (f) {
				W.edgesOf(d, registryTypes(d), {}, f).filter(function (e) { return e.data.failed; }).should.eql([], JSON.stringify(f));
			});
			W.edgesOf(d, registryTypes(d), {}, { stage : 'node', node : 'tube', port : 'path' }).filter(function (e) { return e.data.failed; }).map(function (e) { return e.id; }).should.eql(['tube.path']);
		});

		it('marks a failure at a transform\'s "geometry" on the edge held by that port', function () {
			var d = read('test/fixtures/wires/geometry.graph.json');
			var e = W.edgesOf(d, registryTypes(d), {}, { stage : 'node', node : 'm', port : 'geometry' }).filter(function (x) { return x.data.failed; });
			e.map(function (x) { return x.id; }).should.eql(['m.geometry']);
			e[0].targetHandle.should.equal('of');
		});

		it('draws no wire failed in a document that holds none, nor the editor\'s samples and fixtures of the baseline', function () {
			['test/fixtures/wires/types.graph.json', 'test/fixtures/wires/geometry.graph.json', 'test/fixtures/wires/curve-shared.graph.json', 'test/fixtures/wires/curve-kinds.graph.json'].forEach(function (f) {
				var d = read(f);
				W.edgesOf(d, registryTypes(d)).filter(function (e) { return e.data.failed; }).map(function (e) { return e.id; }).should.eql([], f);
			});
			var found = 0;
			['test/fixtures/507', 'test/fixtures/formats', 'test/fixtures/export-open', 'test/fixtures/samples', 'test/fixtures/samples/ceramics'].forEach(function (dir) {
				fs.readdirSync(path.join(root, dir)).filter(function (f) { return f.endsWith('.graph.json'); }).forEach(function (f) {
					var d = read(dir + '/' + f), t = function (id) { var n = d.nodes[id]; return n == null ? null : Graph.REGISTRY[n.type] || null; };
					var bad = W.edgesOf(d, t).filter(function (e) { return e.data.failed; }).map(function (e) { return e.id; });
					bad.should.eql([], dir + '/' + f); found++;
				});
			});
			found.should.be.above(15);
		});

		it('is a document the engine refuses with a message naming the node, the port and both types', function () {
			var d = read('test/fixtures/wires/refused.graph.json');
			(function () { Graph.compile(d); }).should.throw(/"u\.a" takes a solid, but "p\.value" is a point/);
		});

		it('has one union and one solid output, beside a valid box', function () {
			var d = read('test/fixtures/wires/refused.graph.json');
			Object.keys(d.outputs).should.eql(['union']);
			Object.keys(d.nodes).filter(function (id) { return d.nodes[id].type == 'boolean/union'; }).should.eql(['u']);
			d.nodes.u.in.a.should.equal('@p'); d.nodes.u.in.b.should.equal('@box');
			// the valid part builds: the box alone
			var ok = JSON.parse(JSON.stringify(d)); ok.nodes.u.in.a = '@box'; ok.nodes.u.in.b = '@box2'; ok.nodes.box2 = { type : 'primitive/box', in : { width : 5, depth : 5, height : 5 } };
			Graph.compile(ok);
		});
	});

	describe('the Port types legend is a table', function () {
		var ORDER = ['point', 'vector', 'plane', 'domain', 'curve', 'sketch', 'region', 'surface', 'solid', 'mesh', 'number', 'integer', 'boolean', 'text', 'colour', 'geometry'];

		it('has the 15 types and geometry, in the spec\'s order (sketch and region after curve, #323), each with its family', function () {
			W.LEGEND.map(function (r) { return r.type; }).should.eql(ORDER);
			W.LEGEND.forEach(function (r) { r.family.should.equal(W.FAMILIES[r.type].family); r.family.length.should.be.above(0); });
			W.LEGEND.map(function (r) { return r.family; }).should.eql(['placement', 'placement', 'placement', 'numbers', 'curves', 'curves', 'curves', 'surfaces and solids', 'surfaces and solids', 'surfaces and solids',
				'numbers', 'numbers', 'numbers', 'text and colour', 'text and colour', 'geometry']);
		});

		it('says "from point", "from number" and "from integer" on vector, domain and number, from the lossless entries of the table, and nothing on the rest', function () {
			var from = {};
			W.LEGEND.forEach(function (r) { if (r.from != null) from[r.type] = r.from; });
			from.should.eql({ vector : 'from point', domain : 'from number', number : 'from integer' });
			// derived from the table: every lossless entry, no lossy one
			lib.Wires.CONVERSIONS.entries.forEach(function (c) {
				var row = W.LEGEND.filter(function (r) { return r.type == c.to; })[0];
				if (c.lossless) row.from.should.containEql(c.from); else should(row.from).equal(null);
			});
		});

		it('is frozen and writes none of these words in the editor', function () {
			Object.isFrozen(W.LEGEND).should.equal(true);
			Object.isFrozen(W.LEGEND[0]).should.equal(true);
			fs.readFileSync(path.join(root, 'editor', 'wires.ts'), 'utf8').should.not.containEql('"from point"');
		});
	});

	describe('the look, read from editor/index.html', function () {
		it('draws the chip 16px high, 8px radius, padding 0 8px, 4px between dot and text, mono 11.5px 500, never interactive', function () {
			var r = rule('.wire-chip');
			should(r).not.equal(null);
			r.should.containEql('height:16px'); r.should.containEql('padding:0 8px'); r.should.containEql('gap:4px'); r.should.containEql('border-radius:8px');
			r.should.containEql('background:var(--panel)'); r.should.containEql('color:var(--ink)'); r.should.containEql('border:1px solid');
			r.should.containEql('font:500 11.5px var(--mono)'); r.should.containEql('pointer-events:none');
		});

		it('draws the chip\'s dot 8px, the failed chip in the bad colour, the failed row in the bad colour', function () {
			rule('.wire-chip i').should.containEql('width:8px');
			rule('.wire-chip i').should.containEql('height:8px');
			rule('.wire-chip.failed').should.containEql('border-color:var(--bad)');
			rule('.wire-chip.failed').should.containEql('color:var(--bad)');
			rule('.wired.bad').should.containEql('color:var(--bad)');
			rule('.react-flow__edge.e-failed path').should.equal('stroke:var(--bad);stroke-width:3');
		});

		it('draws the legend 280px wide with rows of 24px, a 14px dot, the name in 12px mono, and the family in the muted colour', function () {
			var p = rule('.legend');
			p.should.containEql('width:280px');
			rule('.legend li').should.containEql('height:24px');
			rule('.legend i').should.containEql('width:14px'); rule('.legend i').should.containEql('height:14px');
			rule('.legend b').should.containEql('font:500 12px var(--mono)');
			rule('.legend .fam').should.containEql('color:var(--muted)');
			rule('.legend li').should.containEql('white-space:nowrap');
		});

		it('uses no dash and no double line for a chip, a ring or a wire (D-06)', function () {
			(style.match(/stroke-dasharray/g) || []).length.should.equal(0);
			['.wire-chip', '.wire-chip.failed', '.wire-chip i', '.legend', '.legend li', '.legend i'].forEach(function (s) {
				rule(s).should.not.match(/dashed|dotted|double|dasharray/);
			});
		});
	});

	describe('the editor draws them', function () {
		it('draws the chip with a custom edge in EdgeLabelRenderer, at the midpoint, with ariaLabel and the table\'s note', function () {
			['EdgeLabelRenderer', 'BaseEdge', 'getBezierPath', 'edgeTypes', 'chipOf', 'chipAlways', 'conversionNote', 'failedText'].forEach(function (w) { main.should.containEql(w); });
			main.should.containEql('wire-chip');
			main.should.containEql('<title>');
		});

		it('shows a type chip on hover, focus and selection only, and a converted or failed chip always', function () {
			main.should.containEql('onEdgeMouseEnter');
			main.should.containEql('focusin');
			main.should.match(/chipAlways\( d \) \|\| p\.selected/);
		});

		it('adds the failure of the evaluation to Result, marks the pill of a failed wire\'s node bad, and reads the row text through failedText', function () {
			main.should.containEql('failure? : Failure');
			main.should.match(/status\[[^\]]+\] = "bad"|"bad"/);
			main.should.containEql('wired bad');
		});

		it('has a Port types button with aria-expanded that opens a legend closed by Escape and a click outside', function () {
			main.should.containEql('Port types');
			main.should.containEql('aria-expanded');
			main.should.containEql('LEGEND');
			main.should.containEql('"Escape"');
			main.should.containEql('pointerdown');
			main.should.containEql('className="legend"');
		});

		it('draws no marker of its own: no dash, no double line, nothing interactive in the chip', function () {
			main.should.not.match(/strokeDasharray|stroke-dasharray/);
		});
	});
});
