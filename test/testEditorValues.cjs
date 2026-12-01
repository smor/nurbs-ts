var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var budget = require('./support/budget.cjs');

// What the editor shows of a value on its node (editor/values.ts, #175): the readouts of the types that have no place in
// space (D-10), the Preview toggles of the types that have, and the document's view.preview they are kept in. Bundled here as
// test/testEditorMeshes.cjs does for editor/meshes.ts. The words are the UI spec's (04-UI-SPEC.md, "Port rows", "Preview
// toggle", "Types that have no 3D drawing, and why").

var root = path.join(__dirname, '..');
var V;
before(function () {
	var out = esbuild.buildSync({ entryPoints : [path.join(root, 'editor', 'values.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	V = m.exports;
});

var value = function (type, v) { return { node : 'n', port : 'value', type : type, name : 'n', value : v }; };

describe("the editor's value readouts (#175, D-10)", function () {
	this.timeout(budget(60000));

	describe('the five types that have no place in space', function () {
		it('reads a domain "0 → 12.5" with the title "domain from 0 to 12.5"', function () {
			var r = V.readout(value('domain', [0, 12.5]));
			r.text.should.equal('0 → 12.5');
			r.title.should.equal('domain from 0 to 12.5');
		});

		it('reads zero as a value: an integer 0 is "0", a domain with equal ends "5 → 5", a boolean false is the off pill "false"', function () {
			V.readout(value('integer', 0)).text.should.equal('0');
			V.readout(value('domain', [5, 5])).text.should.equal('5 → 5');
			var f = V.readout(value('boolean', false));
			f.text.should.equal('false');
			f.pill.should.equal('off');
		});

		it('reads an integer by its digits, a negative one with its sign', function () {
			V.readout(value('integer', 12)).text.should.equal('12');
			V.readout(value('integer', -7)).text.should.equal('-7');
			V.readout(value('integer', 1234567890123)).text.should.equal('1234567890123');
		});

		it('reads a true boolean as the on pill "true"', function () {
			var t = V.readout(value('boolean', true));
			t.text.should.equal('true');
			t.pill.should.equal('on');
		});

		it('reads a colour as its hex with a swatch of the same colour', function () {
			var c = V.readout(value('colour', '#b5653a'));
			c.text.should.equal('#b5653a');
			c.title.should.equal('#b5653a');
			c.swatch.should.equal('#b5653a');
		});

		it('reads a text of at most 24 code points whole, with the whole text as its title', function () {
			var exactly = 'abcdefghijklmnopqrstuvwx';
			exactly.length.should.equal(24);
			var r = V.readout(value('text', exactly));
			r.text.should.equal(exactly);
			r.title.should.equal(exactly);
		});

		it('cuts a text of 30 characters at 24 code points and "…", the whole text in the title', function () {
			var long = 'abcdefghijklmnopqrstuvwxyz0123';
			long.length.should.equal(30);
			var r = V.readout(value('text', long));
			r.text.should.equal(long.slice(0, 24) + '…');
			r.title.should.equal(long);
		});

		it('never cuts a text inside a surrogate pair: 30 emoji give 24 whole emoji and "…"', function () {
			var emoji = '\u{1F600}'.repeat(30);
			emoji.length.should.equal(60);
			var r = V.readout(value('text', emoji));
			Array.from(r.text).length.should.equal(25);
			r.text.should.equal('\u{1F600}'.repeat(24) + '…');
			// no lone surrogate anywhere in what is shown
			/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(r.text).should.equal(false);
			r.title.should.equal(emoji);
		});

		it('keeps a cut that falls between two halves of a pair out of the text: 23 letters then an emoji, cut at 24, is whole', function () {
			var s = 'a'.repeat(23) + '\u{1F600}' + 'bcd';
			var r = V.readout(value('text', s));
			r.text.should.equal('a'.repeat(23) + '\u{1F600}' + '…');
		});

		it('reads an empty text as an empty readout, without quotes', function () {
			var r = V.readout(value('text', ''));
			should.exist(r);
			r.text.should.equal('');
		});
	});

	describe('a value the library changed says so on its row (the owner, 2026-12-01 on #175)', function () {
		it('shows "adjusted" with the whole reason as its title, and nothing for a value without a warning or with an error', function () {
			var w = 'the plane was made square: its x axis was 2 long and was made 1 long';
			V.warningOf({ node : 'p', port : 'plane', type : 'plane', name : 'p', value : {}, warning : w }).should.eql({ text : 'adjusted', title : w });
			should(V.warningOf(value('plane', {}))).equal(null);
			should(V.warningOf({ node : 'p', port : 'plane', type : 'plane', name : 'p', error : 'x', warning : w })).equal(null);
			should(V.warningOf(undefined)).equal(null);
		});
	});

	describe('what has no readout', function () {
		it('is null for a value with an error, whatever else it holds', function () {
			should(V.readout({ node : 'n', port : 'value', type : 'integer', name : 'n', error : 'takes an integer, but it is 2.5' })).equal(null);
			should(V.readout({ node : 'n', port : 'value', type : 'integer', name : 'n', value : 2.5, error : 'x' })).equal(null);
			// even a value that would read well is not shown beside an error
			should(V.readout({ node : 'n', port : 'value', type : 'integer', name : 'n', value : 3, error : 'x' })).equal(null);
		});

		it('is null before the first evaluation, for a missing value and for none at all', function () {
			should(V.readout(undefined)).equal(null);
			should(V.readout(null)).equal(null);
			should(V.readout({ node : 'n', port : 'value', type : 'domain', name : 'n' })).equal(null);
		});

		it('is null for a value of the wrong shape for its type, never a made-up text', function () {
			should(V.readout(value('domain', [1]))).equal(null);
			should(V.readout(value('domain', [1, 'x']))).equal(null);
			should(V.readout(value('integer', 2.5))).equal(null);
			should(V.readout(value('integer', '3'))).equal(null);
			should(V.readout(value('boolean', 1))).equal(null);
			should(V.readout(value('text', 5))).equal(null);
			should(V.readout(value('colour', 5))).equal(null);
		});

		it('is null for the types that are drawn or that have their own control: number, solid, point, curve, mesh', function () {
			['number', 'solid', 'point', 'vector', 'plane', 'curve', 'surface', 'mesh'].forEach(function (t) {
				should(V.readout(value(t, t == 'number' ? 3 : [1, 2, 3]))).equal(null);
			});
		});
	});

	describe('the text and the colour are text, never markup or a style (T-04-11)', function () {
		it('gives a text "<img src=x onerror=1>" as itself, to be rendered as text', function () {
			var r = V.readout(value('text', '<img src=x onerror=1>'));
			r.text.should.equal('<img src=x onerror=1>');
			r.title.should.equal('<img src=x onerror=1>');
			should.not.exist(r.swatch);
		});

		it('gives a colour "red;background:url(x)" as text only, with no swatch to use as a CSS colour', function () {
			var r = V.readout(value('colour', 'red;background:url(x)'));
			r.text.should.equal('red;background:url(x)');
			should.not.exist(r.swatch);
		});

		it('uses a swatch only for #rrggbb: not #rgb, not a name, not a hex with trailing style', function () {
			['#fff', 'red', '#b5653a;x', ' #b5653a', '#b5653a\n', '#b5653g', 'b5653a', '#b5653a80'].forEach(function (c) {
				should.not.exist(V.readout(value('colour', c)).swatch, c);
			});
			['#000000', '#FFFFFF', '#b5653a', '#B5653a'].forEach(function (c) {
				V.readout(value('colour', c)).swatch.should.equal(c);
			});
		});

		it('cuts a colour that is not a hex at 24 code points like a text', function () {
			var r = V.readout(value('colour', 'x'.repeat(40)));
			r.text.should.equal('x'.repeat(24) + '…');
			r.title.should.equal('x'.repeat(40));
		});
	});
});

describe('the Preview toggles and where they are kept (#175, D-07)', function () {
	this.timeout(budget(60000));

	describe('which types have one', function () {
		it('holds exactly point, vector, plane, curve, surface and mesh', function () {
			V.PREVIEWABLE.slice().sort().should.eql(['curve', 'mesh', 'plane', 'point', 'surface', 'vector']);
			V.PREVIEWABLE.length.should.equal(6);
		});

		it('has none for number, solid and the five types that read out, and none for the generic geometry', function () {
			['number', 'solid', 'domain', 'integer', 'boolean', 'text', 'colour', 'geometry'].forEach(function (t) {
				V.isPreviewable(t).should.equal(false, t);
			});
			V.PREVIEWABLE.forEach(function (t) { V.isPreviewable(t).should.equal(true, t); });
		});

		it('has no type in common with the readouts: what is drawn is not read out and the other way round', function () {
			var sample = { point : [1, 2, 3], vector : [1, 2, 3], plane : {}, curve : {}, surface : {}, mesh : { triangles : 1 } };
			V.PREVIEWABLE.forEach(function (t) { should(V.readout(value(t, sample[t]))).equal(null, t); });
			[['domain', [0, 1]], ['integer', 1], ['boolean', true], ['text', 'x'], ['colour', '#000000']].forEach(function (c) {
				V.isPreviewable(c[0]).should.equal(false, c[0]);
				should.exist(V.readout(value(c[0], c[1])));
			});
		});
	});

	describe('the toggle\'s words', function () {
		it('reads "Preview" with aria-pressed false when off, and says what it draws', function () {
			var t = V.previewToggle('curve', 'curve', false);
			t.text.should.equal('Preview');
			t.pressed.should.equal(false);
			t.label.should.equal('Preview curve (curve)');
			t.title.should.equal('Draw this curve in the 3D view, with the shown solid');
			t.disabled.should.equal(false);
		});

		it('reads "Previewing" with aria-pressed true when on: "Previewing curve (curve)"', function () {
			var t = V.previewToggle('curve', 'curve', true);
			t.text.should.equal('Previewing');
			t.pressed.should.equal(true);
			t.label.should.equal('Previewing curve (curve)');
			t.title.should.equal('Draw this curve in the 3D view, with the shown solid');
		});

		it('names the type in the title and the port label and the type in the label, for each previewable type', function () {
			V.PREVIEWABLE.forEach(function (type) {
				var t = V.previewToggle('out', type, false);
				t.title.should.equal('Draw this ' + type + ' in the 3D view, with the shown solid');
				t.label.should.equal('Preview out (' + type + ')');
			});
		});

		it('keeps the visible text to one word and the whole of a long port label in the aria-label', function () {
			var label = 'the rail of the very long and winding path that the pipe follows from its start to its end';
			var t = V.previewToggle(label, 'curve', true);
			t.text.should.equal('Previewing');
			t.text.should.not.containEql(' ');
			t.label.should.equal('Previewing ' + label + ' (curve)');
		});

		it('is disabled on the shelf, with the title "Previews are not drawn on the shelf", whatever its state', function () {
			[false, true].forEach(function (on) {
				var t = V.previewToggle('curve', 'curve', on, true);
				t.disabled.should.equal(true);
				t.title.should.equal('Previews are not drawn on the shelf');
				t.pressed.should.equal(on);
				t.text.should.equal(on ? 'Previewing' : 'Preview');
			});
		});
	});

	describe('togglePreview keeps the state in view.preview and changes nothing else', function () {
		var doc = function () {
			return { version : 2, nodes : { a : { type : 'point', in : { x : 1 } }, b : { type : 'curve/line' }, c : { type : 'mesh/from-solid' } },
				outputs : { out : '@a' }, view : { nodes : { a : { x : 1, y : 2 } }, show : 'a', params : { k : { min : 0 } } } };
		};
		var without = function (d) { var c = JSON.parse(JSON.stringify(d)); if (c.view) delete c.view.preview; return c; };

		it('creates view and preview when the document has neither', function () {
			var d = { version : 2, nodes : { a : { type : 'point' } }, outputs : {} };
			V.togglePreview(d, 'a').should.equal(true);
			d.view.preview.should.eql(['a']);
		});

		it('creates preview in a view that has none, keeping every other key of the view', function () {
			var d = doc(), before = JSON.parse(JSON.stringify(d));
			V.togglePreview(d, 'b').should.equal(true);
			d.view.preview.should.eql(['b']);
			without(d).should.eql(before);
		});

		it('turns a preview on and off again: the document is the same after two toggles, apart from an empty list', function () {
			var d = doc(), before = JSON.parse(JSON.stringify(d));
			V.togglePreview(d, 'b').should.equal(true);
			V.togglePreview(d, 'b').should.equal(false);
			d.view.preview.should.eql([]);
			without(d).should.eql(before);
		});

		it('holds each id once, in the order they were turned on, for zero, one and many', function () {
			var d = doc();
			V.previewing(d, 'a').should.equal(false);
			V.togglePreview(d, 'c'); V.togglePreview(d, 'a'); V.togglePreview(d, 'b');
			d.view.preview.should.eql(['c', 'a', 'b']);
			V.togglePreview(d, 'a');
			d.view.preview.should.eql(['c', 'b']);
			V.previewing(d, 'a').should.equal(false);
			V.previewing(d, 'b').should.equal(true);
		});

		it('turning one on changes no other toggle (partial): the others keep their state', function () {
			var d = doc();
			V.togglePreview(d, 'a');
			var a = V.previewing(d, 'a'), b = V.previewing(d, 'b'), c = V.previewing(d, 'c');
			V.togglePreview(d, 'b');
			V.previewing(d, 'a').should.equal(a);
			V.previewing(d, 'c').should.equal(c);
			b.should.equal(false);
			V.previewing(d, 'b').should.equal(true);
		});

		it('never duplicates an id, even when a hand-written list already holds it twice', function () {
			var d = doc();
			d.view.preview = ['a', 'a', 'b'];
			V.togglePreview(d, 'a').should.equal(false);
			d.view.preview.should.eql(['b']);
			V.togglePreview(d, 'a');
			V.togglePreview(d, 'a');
			d.view.preview.filter(function (x) { return x == 'a'; }).length.should.equal(0);
		});

		it('reads a preview that is not a list as empty, and a document without view.preview as previewing nothing', function () {
			var d = doc();
			V.previewing(d, 'a').should.equal(false);
			d.view.preview = 'a';
			V.previewing(d, 'a').should.equal(false);
			V.togglePreview(d, 'a').should.equal(true);
			d.view.preview.should.eql(['a']);
		});

		it('does not change what the graph builds: the nodes, inputs and outputs are the same, and the library reads the same values', function () {
			var lib = require('../dist/index.js');
			var d = { version : 2, nodes : { p : { type : 'point', in : { x : 1, y : 2, z : 3 } } }, outputs : {} };
			var g = new lib.Graph();
			var noPreview = JSON.stringify(g.values(d).values.map(function (v) { return [v.node, v.port, v.type, v.name, v.value]; }));
			var before = JSON.stringify(d.nodes) + JSON.stringify(d.outputs);
			V.togglePreview(d, 'p');
			(JSON.stringify(d.nodes) + JSON.stringify(d.outputs)).should.equal(before);
			// the library asked for the previews of the document draws the point's value in either state, and only a curve, a surface or a mesh gets drawing data
			JSON.stringify(g.values(d).values.map(function (v) { return [v.node, v.port, v.type, v.name, v.value]; })).should.equal(noPreview);
		});
	});

	describe('the card of a drawn value (D-10, "3D preview per type")', function () {
		it('says "point" and its name, "curve" and its name', function () {
			var p = V.hoverCard({ type : 'point', name : 'tip' });
			p.kind.should.equal('point'); p.name.should.equal('tip'); p.text.should.equal('point tip');
			var c = V.hoverCard({ type : 'curve', name : 'rail' });
			c.kind.should.equal('curve'); c.name.should.equal('rail'); c.text.should.equal('curve rail');
		});

		it('says only the kind word without a name: "point", "curve", "surface", "plane"', function () {
			['point', 'curve', 'surface', 'plane'].forEach(function (t) {
				var c = V.hoverCard({ type : t });
				c.text.should.equal(t);
				should.not.exist(c.name);
			});
			V.hoverCard({ type : 'curve', name : '' }).text.should.equal('curve');
		});

		it('says "mesh · 12 triangles" and "mesh · 1 triangle"', function () {
			V.hoverCard({ type : 'mesh', name : 'm', value : { triangles : 12 } }).text.should.equal('mesh \u00b7 12 triangles');
			V.hoverCard({ type : 'mesh', value : { triangles : 12 } }).text.should.equal('mesh \u00b7 12 triangles');
			V.hoverCard({ type : 'mesh', value : { triangles : 1 } }).text.should.equal('mesh \u00b7 1 triangle');
			V.hoverCard({ type : 'mesh', value : { triangles : 0 } }).text.should.equal('mesh \u00b7 0 triangles');
			V.hoverCard({ type : 'mesh', value : { triangles : 12 } }).detail.should.equal('12 triangles');
		});

		it('says only "mesh" when the count is not known', function () {
			V.hoverCard({ type : 'mesh' }).text.should.equal('mesh');
			V.hoverCard({ type : 'mesh', value : { triangles : 'x' } }).text.should.equal('mesh');
		});

		it('says "vector" with its components', function () {
			var c = V.hoverCard({ type : 'vector', name : 'v', value : [1, -2.5, 0] });
			c.kind.should.equal('vector');
			c.detail.should.equal('1, -2.5, 0');
			c.text.should.equal('vector 1, -2.5, 0');
			V.hoverCard({ type : 'vector' }).text.should.equal('vector');
			V.hoverCard({ type : 'vector', value : [1, 2] }).text.should.equal('vector');
		});
	});
});
