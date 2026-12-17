var should = require('should');
var fs = require('fs');
var path = require('path');
var url = require('url');
var os = require('os');
var lib = require('../dist/index.js');

// Opening a sample end to end (#541, scripts/speed/opening.mjs): the four moments read from the engine's own replies, the
// runs on two builds, the night's line, and the check page's opening band.

var root = path.join(__dirname, '..');
var mod = function (f) { return import(url.pathToFileURL(path.join(root, 'scripts', f)).href); };

// a small shelf: three outputs, each a part the kernel proves (two boxes and a cylinder)
var SHELF = { version : 2, nodes : {
	a : { type : 'primitive/box', in : { width : 40, depth : 30, height : 5 } },
	b : { type : 'primitive/box', in : { width : 10, depth : 10, height : 20 } },
	c : { type : 'primitive/cylinder', in : { radius : 4, height : 10 } } },
	outputs : { plate : '@a', post : '@b', peg : '@c' } };

describe('opening a sample end to end (#541)', function () {
	var O;
	before(async function () { O = await mod('speed/opening.mjs'); });

	it('reads the four moments from Engine.handle\'s replies on a small shelf, positive and in the engine\'s order', async function () {
		var one = await O.openOnce(lib, SHELF);
		one.outputs.should.equal(3);
		one.failed.should.eql([]);
		var m = one.moments;
		should.not.exist(m.refused);
		O.MOMENTS.should.eql([ 'first', 'built', 'firstSharp', 'sharp' ]);
		O.MOMENTS.forEach(function (k, i) {
			m[k].should.be.a.Number().and.above(0);
			if (i > 0) m[k].should.be.aboveOrEqual(m[O.MOMENTS[i - 1]]);
		});
	});

	it('reads each moment at the reply that makes it, with a clock that ticks once a reply', async function () {
		// the clock gives 0 at the request, then 1, 2, 3… at each reply: the moments are the replies' ranks
		var t = -1, kinds = [];
		var one = await O.openOnce({ Engine : function () {
			var e = new lib.Engine();
			return { handle : function (q, send) { return e.handle(q, function (r) { kinds.push(r.kind + (r.refine ? '+' : '')); send(r); }); } };
		} }, SHELF, function () { return ++t; });
		// three analysis parts, the summary, three view parts, done
		kinds.should.eql([ 'part', 'part', 'part', 'shelf', 'part+', 'part+', 'part+', 'done' ]);
		one.moments.should.eql({ first : 1, built : 4, firstSharp : 5, sharp : 8 });
	});

	it('refuses an opening that was refused, ended with an error, was superseded, or lacks a moment, naming why', function () {
		O.momentsOf([ { kind : 'refused', error : 'evaluate request: doc is not an object', at : 1 } ]).refused.should.match(/^the request was refused: evaluate request: doc is not an object$/);
		O.momentsOf([ { kind : 'part', at : 1 } ]).refused.should.equal('no done reply');
		O.momentsOf([ { kind : 'part', at : 1 }, { kind : 'done', error : 'out of memory', at : 2 } ]).refused.should.equal('it ended with an error: out of memory');
		O.momentsOf([ { kind : 'part', at : 1 }, { kind : 'done', superseded : true, at : 2 } ]).refused.should.equal('it was superseded');
		O.momentsOf([ { kind : 'part', at : 1 }, { kind : 'shelf', at : 2 }, { kind : 'done', at : 3 } ]).refused.should.equal('no first piece sharp in the replies');
		O.momentsOf([ { kind : 'done', at : 3 } ]).refused.should.equal('no first piece, no all built, no first piece sharp in the replies');
	});

	it('opens on both builds, the order alternating from run to run, and takes each side\'s medians', function () {
		var calls = [], n = 0;
		var open = function (r, title) {
			calls.push(r);
			n++;
			var base = r === 'B' ? 100 : 200;
			return { outputs : 2, failed : [], moments : { first : base + n, built : base + 10 + n, firstSharp : base + 20 + n, sharp : base + 30 + n } };
		};
		var row = O.timeOpening({ root : 'A', before : 'B', title : 'x', runs : 3, open : open });
		calls.should.eql([ 'B', 'A', 'A', 'B', 'B', 'A' ]);
		row.title.should.equal('x');
		row.before.runs.map(function (m) { return m.first; }).should.eql([ 101, 104, 105 ]);
		row.after.runs.map(function (m) { return m.first; }).should.eql([ 202, 203, 206 ]);
		row.before.median.should.eql({ first : 104, built : 114, firstSharp : 124, sharp : 134 });
		row.after.median.should.eql({ first : 203, built : 213, firstSharp : 223, sharp : 233 });
		// one build only: no before side
		should(O.timeOpening({ root : 'A', title : 'x', runs : 1, open : open }).before).equal(null);
		// a refused run stops the sample, naming the build
		O.timeOpening({ root : 'A', before : 'B', title : 'x', runs : 2, open : function (r) { return r === 'A' ? { refused : 'no done reply' } : open(r); } })
			.should.eql({ title : 'x', refused : 'the after build: no done reply' });
	});

	it('stops an opening that takes too long, and refuses one whose process writes no record', function () {
		var t = Date.now();
		// a root with no build: the child fails at once, naming why, on its last line of stderr
		O.openFresh(os.tmpdir(), 'x').refused.should.be.a.String().and.not.be.empty();
		// a timeout of 1 ms stops the process before it can open anything
		O.openFresh(root, O.OPENING_SAMPLES[1].title, process.env, 1).should.eql({ refused : 'it did not finish in 0 minutes' });
		(Date.now() - t).should.be.below(30000);
	});

	it('writes the night\'s line with the last night\'s reading beside each moment', function () {
		var row = function (k) { return { title : 'Shelf', after : { outputs : 73, failed : [], runs : [ {} ], median : { first : 4310 * k, built : 103000 * k, firstSharp : 104000 * k, sharp : 205300 * k } }, before : null }; };
		O.openingLine(row(1)).should.equal('opening Shelf (73 outputs, 1 run): first piece 4.31 s, all built 103.0 s, first piece sharp 104.0 s, all sharp 205.3 s');
		O.openingLine(row(1), row(2)).should.equal('opening Shelf (73 outputs, 1 run): first piece 4.31 s (was 8.62 s), all built 103.0 s (was 206.0 s), first piece sharp 104.0 s (was 208.0 s), all sharp 205.3 s (was 410.6 s)');
		O.openingLine({ title : 'Shelf', refused : 'it was superseded' }, row(1)).should.equal('opening Shelf: no reading: it was superseded');
		// a refused last night is not shown as a reading
		O.openingLine(row(1), { title : 'Shelf', refused : 'busy' }).should.not.match(/was/);
	});

	it('opens the pottery shelf and one other sample with several outputs every night', async function () {
		var S = await mod('check-page/speed.mjs');
		var samples = await S.loadSamples(root);
		O.OPENING_SAMPLES.length.should.equal(2);
		O.OPENING_SAMPLES.forEach(function (c) {
			var s = samples.find(function (x) { return x.title === c.title; });
			should.exist(s, c.title);
			Object.keys(s.doc.outputs).length.should.be.above(1);
			c.runs.should.be.aboveOrEqual(1);
		});
		Object.keys(samples.find(function (x) { return x.title === O.OPENING_SAMPLES[0].title; }).doc.outputs).length.should.equal(73);
	});

	describe('the check page\'s opening band (--opening)', function () {
		var B, dir, made = 0;
		before(async function () { B = await mod('check-page/build.mjs'); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opening-')); });
		after(function () { fs.rmSync(dir, { recursive : true, force : true }); });

		var side = function (runs) {
			var med = {};
			O.MOMENTS.forEach(function (k) { var v = runs.map(function (r) { return r[k]; }).sort(function (a, b) { return a - b; }); med[k] = v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; });
			return { outputs : 73, failed : [], runs : runs, median : med };
		};
		var record = function (rows) {
			var f = path.join(dir, 'opening-' + (++made) + '.json');
			fs.writeFileSync(f, JSON.stringify({ made : '2026-12-17T05:00:00Z', after : { sha : 'a'.repeat(40), short : 'aaaaaaa' }, before : { sha : 'b'.repeat(40), short : 'bbbbbbb' }, rows : rows }));
			return f;
		};
		var run = function (k) { return { first : 4000 * k, built : 100000 * k, firstSharp : 101000 * k, sharp : 200000 * k }; };

		it('reads the record, its medians again from its runs, and puts the band on the page', function () {
			var f = record([ { title : 'Pottery', after : side([ run(1) ]), before : side([ run(2) ]) }, { title : 'Six windows', refused : 'the after build: no done reply' } ]);
			var d = B.openingData(f);
			d.before.short.should.equal('bbbbbbb');
			d.rows[0].after.median.should.eql(run(1));
			d.rows[0].before.median.should.eql(run(2));
			d.rows[1].should.eql({ title : 'Six windows', refused : 'the after build: no done reply' });
			var html = B.page({ commit : { short : 'aaaaaaa', branch : 'b', date : '2026-12-17T00:00:00Z' }, before : null, docs : [], opening : d }, { title : 'Opening' });
			html.should.containEql('id="opening-band"');
			html.should.containEql('data-toc="Opening"');
			// the numbers travel as data, read by the band's script
			html.should.containEql('"firstSharp":101000');
			// a page without --opening has no band
			B.page({ commit : { short : 'aaaaaaa', branch : 'b', date : '2026-12-17T00:00:00Z' }, before : null, docs : [] }, { title : 'none' }).should.not.containEql('opening-band');
		});

		it('refuses a record whose medians are not its runs\', whose moments are out of order, or not positive', function () {
			var s = side([ run(1), run(3) ]);
			s.median.sharp += 1;
			(function () { B.openingData(record([ { title : 'Pottery', after : s, before : null } ])); }).should.throw(/refused: .* gives sharp 400001 for "Pottery" \(after\), but its runs give 400000/);
			var bad = run(1);
			bad.firstSharp = bad.built - 1;
			(function () { B.openingData(record([ { title : 'Pottery', after : side([ bad ]), before : null } ])); }).should.throw(/moments out of the engine's order for "Pottery" \(after\): first <= built <= firstSharp <= sharp/);
			var zero = run(1);
			zero.first = 0;
			(function () { B.openingData(record([ { title : 'Pottery', after : side([ zero ]), before : null } ])); }).should.throw(/a moment that is not a positive time for "Pottery"/);
		});
	});
});
