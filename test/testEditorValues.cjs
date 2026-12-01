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
