var should = require('should');
var path = require('path');
var url = require('url');
var zlib = require('zlib');

// The pictures of the apps (#194, D-02, D-03): scripts/check-page/png.mjs decodes the PNG files headless Chrome writes
// and counts differing pixels with no tolerance. Proven here on PNG files built by hand, byte by byte, one per filter
// type of the PNG specification (W3C, 2003, section 9.2), so that the decoder is checked against the format and not
// against its own encoder.

var root = path.join(__dirname, '..');
var mod = function (f) { return import(url.pathToFileURL(path.join(root, 'scripts/check-page', f)).href); };

// a PNG chunk with its CRC-32 over the type and the body, written here from the specification (section 5.3)
var chunk = function (type, body) {
	var out = Buffer.alloc(12 + body.length);
	out.writeUInt32BE(body.length, 0);
	out.write(type, 4, 'latin1');
	body.copy(out, 8);
	out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
	return out;
};
var SIGNATURE = Buffer.from([ 137, 80, 78, 71, 13, 10, 26, 10 ]);
var png = function (width, height, colour, raw) {
	var h = Buffer.alloc(13);
	h.writeUInt32BE(width, 0); h.writeUInt32BE(height, 4); h[8] = 8; h[9] = colour;
	return Buffer.concat([ SIGNATURE, chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)) ]);
};

// a small picture whose bytes vary in both directions, so that every filter's prediction matters
var W = 5, H = 4;
var pixels = function (bpp) {
	var out = [];
	for (var y = 0; y < H; y++) {
		var row = [];
		for (var x = 0; x < W; x++) for (var k = 0; k < bpp; k++) row.push((x * 53 + y * 97 + k * 31 + x * y * 7) % 256);
		out.push(row);
	}
	return out;
};
var paeth = function (a, b, c) {
	var p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
	return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};
// the scanlines filtered with one filter type, as an encoder following the specification writes them (section 9.2)
var filtered = function (rows, bpp, type) {
	var parts = [];
	rows.forEach(function (row, y) {
		var up = y > 0 ? rows[y - 1] : null;
		var line = [ type ];
		for (var i = 0; i < row.length; i++) {
			var a = i >= bpp ? row[i - bpp] : 0, b = up ? up[i] : 0, c = up && i >= bpp ? up[i - bpp] : 0;
			var pred = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? Math.floor((a + b) / 2) : paeth(a, b, c);
			line.push((row[i] - pred + 256) % 256);
		}
		parts.push(Buffer.from(line));
	});
	return Buffer.concat(parts);
};
var rgbaOf = function (rows, bpp) {
	var out = [];
	rows.forEach(function (row) { for (var i = 0; i < row.length; i += bpp) out.push(row[i], row[i + 1], row[i + 2], bpp === 4 ? row[i + 3] : 255); });
	return Array.from(out);
};

describe('the pictures of the apps: PNG decoding and the pixel count (#194)', function () {
	var P;
	before(async function () { P = await mod('png.mjs'); });

	[ 0, 1, 2, 3, 4 ].forEach(function (type) {
		it('decodes an RGBA and an RGB file whose every scanline uses filter type ' + type + ' to the pixels written', function () {
			[ 4, 3 ].forEach(function (bpp) {
				var rows = pixels(bpp);
				var image = P.decode(png(W, H, bpp === 4 ? 6 : 2, filtered(rows, bpp, type)));
				image.width.should.equal(W);
				image.height.should.equal(H);
				Array.from(image.rgba).should.eql(rgbaOf(rows, bpp));
			});
		});
	});

	it('decodes a file whose scanlines mix the five filter types, split over two IDAT chunks', function () {
		var rows = pixels(4), lines = [];
		rows.forEach(function (row, y) { lines.push(filtered(rows, 4, y % 5).subarray(y * (W * 4 + 1), (y + 1) * (W * 4 + 1))); });
		var z = zlib.deflateSync(Buffer.concat(lines)), h = Buffer.alloc(13);
		h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
		var file = Buffer.concat([ SIGNATURE, chunk('IHDR', h), chunk('IDAT', z.subarray(0, 7)), chunk('IDAT', z.subarray(7)), chunk('IEND', Buffer.alloc(0)) ]);
		Array.from(P.decode(file).rgba).should.eql(rgbaOf(rows, 4));
	});

	it('encodes pixels that decode back to the same bytes', function () {
		var w = 17, h = 9, rgba = new Uint8Array(w * h * 4);
		for (var i = 0; i < rgba.length; i++) rgba[i] = (i * 131 + (i >> 5)) % 256;
		var back = P.decode(P.encode({ width: w, height: h, rgba: rgba }));
		back.width.should.equal(w);
		back.height.should.equal(h);
		Buffer.from(back.rgba).equals(Buffer.from(rgba)).should.be.true();
	});

	it('counts 37 differing pixels between two pictures that differ in exactly 37 known pixels, each in one channel, and 0 between equal ones', function () {
		var w = 40, h = 30, a = new Uint8Array(w * h * 4);
		for (var i = 0; i < a.length; i++) a[i] = (i * 7) % 256;
		var b = new Uint8Array(a), changed = [];
		for (var k = 0; k < 37; k++) {
			var p = (k * 31 + 5) % (w * h);
			changed.push(p);
			b[p * 4 + (k % 4)] ^= 1; // one bit of one channel
		}
		new Set(changed).size.should.equal(37);
		var d = P.diff({ width: w, height: h, rgba: a }, { width: w, height: h, rgba: b });
		d.count.should.equal(37);
		// the difference picture marks exactly those pixels in red
		var red = [];
		for (var q = 0; q < w * h; q++) if (d.image.rgba[q * 4] === 220 && d.image.rgba[q * 4 + 1] === 0 && d.image.rgba[q * 4 + 2] === 0) red.push(q);
		red.should.eql(changed.slice().sort(function (x, y) { return x - y; }));
		P.diff({ width: w, height: h, rgba: a }, { width: w, height: h, rgba: new Uint8Array(a) }).count.should.equal(0);
		// through files, as screens.mjs compares them
		P.diff(P.decode(P.encode({ width: w, height: h, rgba: a })), P.decode(P.encode({ width: w, height: h, rgba: b }))).count.should.equal(37);
	});

	it('refuses pictures of different sizes, a bad CRC, a 16-bit or palette file and an interlaced one, each with a message', function () {
		var one = { width: 2, height: 2, rgba: new Uint8Array(16) };
		(function () { P.diff(one, { width: 2, height: 1, rgba: new Uint8Array(8) }); }).should.throw(/differ in size: 2 by 2 and 2 by 1/);
		var file = Buffer.from(P.encode(one));
		file[file.length - 20] ^= 0xff; // a byte inside the IDAT body
		(function () { P.decode(file); }).should.throw(/bad CRC/);
		var kind = function (depth, colour, interlace) {
			var h = Buffer.alloc(13);
			h.writeUInt32BE(1, 0); h.writeUInt32BE(1, 4); h[8] = depth; h[9] = colour; h[12] = interlace;
			return Buffer.concat([ SIGNATURE, chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(Buffer.alloc(9))), chunk('IEND', Buffer.alloc(0)) ]);
		};
		(function () { P.decode(kind(16, 6, 0)); }).should.throw(/bit depth 16, colour type 6/);
		(function () { P.decode(kind(8, 3, 0)); }).should.throw(/colour type 3/);
		(function () { P.decode(kind(8, 6, 1)); }).should.throw(/interlaced/);
		(function () { P.decode(Buffer.from('not a png')); }).should.throw(/signature/);
	});
});

describe('the pictures of the apps: when a page has finished (#194)', function () {
	var S;
	before(async function () { S = await mod('screens.mjs'); });

	it("waits for the editor's done, not superseded, on every evaluate request, one of them for the link's document", function () {
		var ask = function (seq, nodes) { return { kind: 'evaluate', view: 'editor', seq: seq, nodes: nodes }; };
		var st = { posted: [ ask(1, 'a,b') ], replies: [ { kind: 'result', view: 'editor', seq: 1 } ], errors: [] };
		S.editorReady(st, 'a,b,c').ready.should.be.false(); // the link's document not asked yet
		st.posted.push(ask(2, 'a,b,c'));
		st.replies.push({ kind: 'done', view: 'editor', seq: 1, superseded: true });
		S.editorReady(st, 'a,b,c').ready.should.be.false(); // the latest request has no done yet
		st.replies.push({ kind: 'result', view: 'editor', seq: 2 }, { kind: 'refine', view: 'editor', seq: 2 });
		S.editorReady(st, 'a,b,c').ready.should.be.false();
		st.replies.push({ kind: 'done', view: 'editor', seq: 2, superseded: false });
		S.editorReady(st, 'a,b,c').ready.should.be.true();
		st.posted.push(ask(3, 'a,b,c'));
		S.editorReady(st, 'a,b,c').ready.should.be.false(); // a newer request is open
		st.replies.push({ kind: 'refused', view: 'editor', seq: 3, error: 'no such output' });
		S.editorReady(st, 'a,b,c').error.should.match(/refused the request: no such output/);
	});

	it("waits for the viewer's answer to the example asked, and reports one it could not show", function () {
		var st = { posted: [ { id: 1, example: 'torus' } ], replies: [], errors: [] };
		S.viewerReady(st, 'torus').ready.should.be.false();
		st.replies.push({ id: 1, ok: true });
		S.viewerReady(st, 'torus').ready.should.be.true();
		S.viewerReady(st, 'circle').error.should.match(/asked for torus, not circle/);
		st.posted.push({ id: 2, example: 'torus' });
		S.viewerReady(st, 'torus').ready.should.be.false();
		st.replies.push({ id: 2, ok: false, message: 'boom' });
		S.viewerReady(st, 'torus').error.should.match(/could not show it: boom/);
	});

	it("hides what lies over the 3D view from outside it (the editor's toolbar in the large view), and keeps the view, its ancestors and its own labels", function () {
		var vm = require('vm');
		// a page laid out by hand: the graph's section beside the side panel, its toolbar overflowing onto the 3D view
		var node = function (tag, cls, box, kids) {
			var e = { tagName: tag.toUpperCase(), classList: cls ? cls.split(' ') : [], children: kids || [], style: { props: {}, setProperty: function (k, v) { this.props[k] = v; } }, box: box };
			e.getBoundingClientRect = function () { return { left: box[0], top: box[1], right: box[0] + box[2], bottom: box[1] + box[3], width: box[2], height: box[3] }; };
			e.contains = function (x) { return x === e || e.children.some(function (c) { return c.contains(x); }); };
			return e;
		};
		var label = node('div', 'shelf-label', [ 420, 60, 80, 14 ]);
		var view = node('div', 'view3d', [ 395, 8, 621, 384 ], [ node('canvas', '', [ 395, 8, 621, 384 ]), label ]);
		var readout = node('div', 'readout', [ 395, 392, 621, 40 ]);
		var side = node('aside', 'side', [ 395, 0, 629, 768 ], [ view, readout ]);
		var toolbar = node('div', 'toolbar', [ 208, 18, 358, 120 ], [ node('select', '', [ 208, 49, 358, 27 ]) ]);
		var flow = node('div', 'react-flow', [ 197, 0, 198, 768 ]);
		var canvas = node('section', 'canvas', [ 197, 0, 198, 768 ], [ toolbar, flow ]);
		var body = node('body', '', [ 0, 0, 1024, 768 ], [ node('nav', 'palette', [ 0, 0, 190, 768 ]), canvas, side ]);
		var hidden = vm.runInNewContext(S.hideOverlaps('.view3d'), {
			document: { body: body, querySelector: function (q) { q.should.equal('.view3d'); return view; } },
			getComputedStyle: function (e) { return { visibility: e.style.props.visibility || 'visible' }; },
		});
		Array.from(hidden).should.eql([ 'div.toolbar' ]);
		toolbar.style.props.should.eql({ visibility: 'hidden' });
		[ body, canvas, flow, side, view, label, readout, toolbar.children[0] ].forEach(function (e) { e.style.props.should.eql({}); });
	});

	it('takes a sample by title, by id, or the first, and refuses a name that matches none', function () {
		var list = [ { id: 'a-vase', title: 'A vase' }, { id: 'b', title: 'Bee' } ];
		S.pick(list, null).should.have.length(2);
		S.pick(list, 'first').should.eql([ list[0] ]);
		S.pick(list, 'a vase').should.eql([ list[0] ]);
		S.pick(list, 'B').should.eql([ list[1] ]);
		(function () { S.pick(list, 'cup'); }).should.throw(/no sample "cup": the samples are "A vase" \(a-vase\), "Bee" \(b\)/);
	});
});

describe('the pictures of the apps: the DevTools connection needs Node\'s own WebSocket (#353)', function () {
	it('refuses, naming Node\'s version, where there is no built-in WebSocket, and opens nothing', async function () {
		var S = await mod('screens.mjs'), had = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
		delete globalThis.WebSocket;
		try {
			await S.Cdp.open('ws://127.0.0.1:9/devtools').should.be.rejectedWith(new RegExp('Node ' + process.version.replace(/\./g, '\\.') + ' has no built-in WebSocket.*Node 22 or later'));
		} finally {
			if (had) Object.defineProperty(globalThis, 'WebSocket', had);
		}
	});
});

describe('the pictures of the apps: a closed browser lets the tool exit (#194)', function () {
	// Chrome starts helpers that inherit its standard error and outlive it (chrome_crashpad_handler, GoogleUpdater, seen
	// 2026-12-12): while they keep the pipe open, a process that still reads it cannot exit, and screens.mjs stayed alive
	// for minutes after printing its result. A stand-in "Chrome" here leaves such a helper (a sleep holding its standard
	// error) and exits at once, so launch() refuses it and closes it; the tool's process must then end within seconds.
	it('ends while a helper Chrome left still holds its standard error open', function () {
		this.timeout(30000);
		var fs = require('fs'), os = require('os'), cp = require('child_process');
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-linger-'));
		var fake = path.join(dir, 'chrome'), pidFile = path.join(dir, 'helper.pid');
		fs.writeFileSync(fake, '#!/bin/sh\nsleep 20 >/dev/null 2>&2 &\necho $! > ' + JSON.stringify(pidFile) + '\nexit 3\n', { mode: 0o755 });
		var script = 'import(' + JSON.stringify(url.pathToFileURL(path.join(root, 'scripts/check-page/screens.mjs')).href) + ').then(m => m.launch(' + JSON.stringify(fake) + ')).then(() => process.exit(9), e => console.log(e.message))';
		var t0 = Date.now(), r = cp.spawnSync(process.execPath, [ '-e', script ], { timeout: 10000, encoding: 'utf8' });
		var took = Date.now() - t0;
		try { process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch (e) { /* the helper is gone */ }
		fs.rmSync(dir, { recursive: true, force: true });
		r.stdout.should.containEql('Chrome exited (code 3) before opening its debugging port');
		should(r.error).be.undefined();
		took.should.be.below(8000);
	});
});

describe('the time of an edit in the browser, and its band (#194, D-07)', function () {
	var S, B, Sp, dir;
	var fs = require('fs'), os = require('os'), vm = require('vm');
	before(async function () { S = await mod('screens.mjs'); B = await mod('build.mjs'); Sp = await mod('speed.mjs'); });
	beforeEach(function () { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-times-')); });
	afterEach(function () { fs.rmSync(dir, { recursive: true, force: true }); });

	it('refuses fewer than 8 timed runs, an odd count, and a timing with no build before or no scene times, before starting any browser', async function () {
		var base = [ '--app', 'editor', '--root', root, '--out', dir ];
		await S.run(base.concat([ '--before', root, '--time', '6', '--scene-times', 'x.json' ])).should.be.rejectedWith(/--time 6 timed runs per build; at least 8 are needed, an even count/);
		await S.run(base.concat([ '--before', root, '--time', 'eight', '--scene-times', 'x.json' ])).should.be.rejectedWith(/--time eight timed runs per build; at least 8/);
		// each build must run first in as many runs as the other (the owner's decision of 2026-12-12 on #194)
		await S.run(base.concat([ '--before', root, '--time', '21', '--scene-times', 'x.json' ])).should.be.rejectedWith(/--time 21 timed runs per build; an odd count: each build must run first in as many runs as the other/);
		await S.run(base.concat([ '--time', '8', '--scene-times', 'x.json' ])).should.be.rejectedWith(/give --before <root>/);
		await S.run(base.concat([ '--before', root, '--time', '8' ])).should.be.rejectedWith(/give --scene-times <speed.json>/);
	});

	it("computes the share from a speed.json row's scene time and the browser's runs, and the added time from the paired runs", function () {
		// a row of speed.mjs written before it kept the scene's time: each run's share is scene / (ms - scene), so its
		// scene time is share * ms / (1 + share): 20, 40, 60 and 100 ms here; runs 0 and 2 began with the before build
		// (20 and 60, median 40), runs 1 and 3 with the after build (40 and 100, median 70): balanced, 55
		var row = { title: 'Box', edit: { path: 'nodes.h.in.value' }, after: { all: [ 100, 200, 300, 500 ] }, share: { all: [ 0.25, 0.25, 0.25, 0.25 ] } };
		var speed = { samples: [ row ], viewer: { examples: [ { id: 'torus', sceneMs: { median: 1.5 } } ] } };
		Sp.sceneMsOf(row).all.should.eql([ 20, 40, 60, 100 ]);
		Sp.sceneMsOf(row).balanced.should.equal(55);
		S.nodeSceneTime(speed, 'editor', { title: 'Box' }).should.equal(55);
		// a row of an odd count of runs has no balanced scene time
		(function () { Sp.sceneMsOf({ sceneMs: { all: [ 1, 2, 3 ] } }); }).should.throw(/3 runs: an even count is needed/);
		S.nodeSceneTime(speed, 'viewer', { id: 'torus' }).should.equal(1.5);
		(S.nodeSceneTime(speed, 'viewer', { id: 'circle' }) === null).should.be.true();
		var eight = function (x) { return [ x, x, x, x, x, x, x, x ]; };
		// 840 ms after against 800 before: 40 / 800 added, and the scene's 40 ms over the other 800: both exactly 5%, a tick
		var r = S.timeRow({ before: eight(800), after: eight(840), sceneMs: 40 });
		r.runs.should.equal(8);
		r.added.should.equal(0.05);
		r.share.should.equal(0.05);
		r.ok.should.be.true();
		r.why.should.eql([]);
		// 848 after: 6% added, a cross with its reason; the share, 40 / 808, stays within
		var over = S.timeRow({ before: eight(800), after: eight(848), sceneMs: 40 });
		over.ok.should.be.false();
		over.why.should.eql([ 'adds 6.00% to the edit, over 5%' ]);
		over.share.should.equal(40 / 808);
		// pairs are taken run by run: a drift on both builds cancels in the paired differences
		var drift = S.timeRow({ before: [ 700, 750, 800, 850, 900, 950, 1000, 1050 ], after: [ 710, 760, 810, 860, 910, 960, 1010, 1060 ], sceneMs: null });
		drift.pairDiff.median.should.equal(10);
		drift.added.should.equal(10 / 875);
		drift.why.should.eql([ 'no scene time measured in Node for this edit' ]);
		(function () { S.timeRow({ before: [ 1, 2 ], after: [ 1 ], sceneMs: 0 }); }).should.throw(/must pair/);
		(function () { S.timeRow({ before: [ 1, 2, 3 ], after: [ 1, 2, 3 ], sceneMs: 0 }); }).should.throw(/3 runs, an odd count/);
		// a scene time as long as the browser's edit, or longer, leaves no share to read: a cross, never a negative share that
		// passes (#353)
		[ 840, 900 ].forEach(function (scene) {
			var long = S.timeRow({ before: eight(800), after: eight(840), sceneMs: scene });
			(long.share === null).should.be.true(String(long.share));
			long.ok.should.be.false();
			long.why[0].should.match(/is not less than the browser's 840.0 ms: no share can be read/);
		});
		// a sample timed on opening reloads the page, no edit: Node's edit time is not its scene time (#353)
		(S.nodeSceneTime(speed, 'editor', { title: 'Box' }, 'open') === null).should.be.true();
		(S.nodeSceneTime(speed, 'viewer', { id: 'torus' }, 'open') === null).should.be.true();
		S.nodeSceneTime(speed, 'editor', { title: 'Box' }, 'field').should.equal(55);
	});

	it('takes turns in the Thue-Morse order: for 22 runs each build first in 11, and no run of every 2nd or 3rd edit all in one order (#194, issuecomment-7670186422)', function () {
		var o = Sp.thueMorse(22), first = o.map(function (p) { return p[0]; });
		first.join(' ').should.equal('before after after before after before before after after before before after before after after before after before before after before after');
		// each pair is the two builds once
		o.forEach(function (p) { p.slice().sort().should.eql([ 'after', 'before' ]); });
		// each build first in exactly half of every even count, with no padding (runs 2k and 2k + 1 differ)
		for (var n = 2; n <= 64; n += 2) Sp.thueMorse(n).filter(function (p) { return p[0] === 'before'; }).length.should.equal(n / 2);
		first.filter(function (b) { return b === 'before'; }).length.should.equal(11);
		// the runs of one build's every 2nd or 3rd edit, from any start, fall in both orders
		var split = function (order, period, from) {
			var sub = order.filter(function (_, j) { return j % period === from; }).map(function (p) { return p[0]; });
			return [ sub.filter(function (b) { return b === 'before'; }).length, sub.filter(function (b) { return b === 'after'; }).length ];
		};
		[ 2, 3 ].forEach(function (period) {
			for (var from = 0; from < period; from++) split(o, period, from).forEach(function (k) { k.should.be.above(0); });
		});
		// every 2nd edit splits within one of half (t(2k) = t(k)); every 3rd less evenly, 7 and 1, 1 and 6, 3 and 4
		split(o, 2, 0).should.eql([ 6, 5 ]);
		split(o, 2, 1).should.eql([ 5, 6 ]);
		[ 0, 1, 2 ].map(function (from) { return split(o, 3, from); }).should.eql([ [ 7, 1 ], [ 1, 6 ], [ 3, 4 ] ]);
		// the alternating order (the Node table's) puts every 2nd edit of a build in one order alone
		split(Sp.order(22), 2, 0).should.eql([ 11, 0 ]);
		split(Sp.order(22), 2, 1).should.eql([ 0, 11 ]);
		// the browser's verdict reads its runs in this order; a record names its order, and an unknown one is refused
		S.BROWSER_ORDER.should.equal('thue-morse');
		Sp.orderOf('thue-morse').should.equal(Sp.thueMorse);
		Sp.orderOf('alternating').should.equal(Sp.order);
		(function () { Sp.orderOf('random'); }).should.throw(/no run order "random"/);
		(function () { S.timeRow({ before: [ 1, 2, 3 ], after: [ 1, 2, 3 ], sceneMs: 0 }); }).should.throw(/3 runs, an odd count/);
	});

	it('reads two workers slow on every 2nd and every 3rd edit (run 16\'s pattern) within 0.5% in both orders, where the alternating order read +50% in one; one worker alone slow on every 2nd edit is read in one order in both (#194)', function () {
		// the after build timed against itself; the second browser's worker collects every 2nd edit (+500 ms on its runs
		// 2, 4, 6, ...), the first's every 3rd (+500 ms on its runs 3, 6, 9, ...), whatever the order: run 16's pattern
		var a = [], b = [];
		for (var j = 0; j < 22; j++) {
			a.push(1000 + ((j + 1) % 3 === 0 ? 500 : 0) + j % 2);
			b.push(1000 + ((j + 1) % 2 === 0 ? 500 : 0) + j % 3);
		}
		var alt = Sp.balanced(a, b, Sp.order), tm = Sp.balanced(a, b, Sp.thueMorse);
		// alternating: every slow edit of the second browser lands in the after-first runs, so two thirds of their paired
		// differences are +500 ms and their median moves by half the edit; the before-first runs read 0
		alt.afterFirst.added.should.be.above(0.4);
		Math.abs(alt.beforeFirst.added).should.be.below(0.01);
		Sp.selfTestVerdict(alt).ok.should.be.false();
		// Thue-Morse: 5 or 6 of each order's 11 runs have the second browser slow, about a third of them +500 ms once the
		// first browser's slow runs are counted, so each order's median difference stays at the 0 to 2 ms of the base
		Math.abs(tm.beforeFirst.added).should.be.below(0.005);
		Math.abs(tm.afterFirst.added).should.be.below(0.005);
		Sp.selfTestVerdict(tm).ok.should.be.true();
		// the limit (docs/check-pages.md): one browser alone slow on every 2nd edit leaves 6 of one order's 11 runs slow, and
		// that order's median reads it in the Thue-Morse order as in the alternating one
		var c = [], d = [];
		for (var k = 0; k < 22; k++) { c.push(1000 + k % 2); d.push(1000 + ((k + 1) % 2 === 0 ? 500 : 0) + k % 3); }
		[ Sp.thueMorse, Sp.order ].forEach(function (ord) {
			var r = Sp.balanced(c, d, ord);
			Math.max(r.beforeFirst.added, r.afterFirst.added).should.be.above(0.4);
			Sp.selfTestVerdict(r).ok.should.be.false();
		});
		// timeRow uses the browser's order; given 'alternating' it reads an old record as it was made
		S.timeRow({ before: a, after: b, sceneMs: 1 }).added.should.equal(tm.added);
		S.timeRow({ before: a, after: b, sceneMs: 1, order: 'alternating' }).added.should.equal(alt.added);
	});

	it('balances the browser verdict and the share over the order the builds ran in, and keeps both orders\' medians (#194)', function () {
		// 8 runs, in the browser's order (Thue-Morse). The after build adds 10 ms; the build that runs second in a pair is
		// 20 ms quicker (helped by the first). Before-first runs (0, 3, 5, 6): before 800, after 790, a difference of -10,
		// except run 6, a stray +10. After-first runs (1, 2, 4, 7): after 810, before 780, +30.
		var before = [], after = [];
		Sp.thueMorse(8).map(function (p) { return p[0]; }).should.eql([ 'before', 'after', 'after', 'before', 'after', 'before', 'before', 'after' ]);
		for (var j = 0; j < 8; j++) {
			var beforeFirst = Sp.thueMorse(8)[j][0] === 'before';
			before.push(beforeFirst ? 800 : 780);
			after.push(j == 6 ? 810 : beforeFirst ? 790 : 810);
		}
		var r = S.timeRow({ before: before, after: after, sceneMs: 40 });
		// each order's medians: -10 and +30; the balanced estimate is their mean, 10 ms, over the before median 790
		r.orders.beforeFirst.should.eql({ runs: 4, before: 800, after: 790, pairDiff: { median: -10, p25: -10, p75: -5 }, added: -10 / 790 });
		r.orders.afterFirst.should.eql({ runs: 4, before: 780, after: 810, pairDiff: { median: 30, p25: 30, p75: 30 }, added: 30 / 790 });
		r.added.should.equal(10 / 790);
		// the median of all eight differences lands on the inner edge of a cluster, (10 + 30) / 2 = 20 ms: twice the cost
		r.pairDiff.median.should.equal(20);
		// the share divides by the balanced after time, the mean of the two orders' after medians (790 and 810), less the scene
		r.afterBalanced.should.equal(800);
		r.share.should.equal(40 / 760);
	});

	it('leaves out the wait for the animation frame a picture is drawn in, and only that wait', function () {
		// drawn in a frame that began 8 ms after the page's listeners of the reply returned: 8 ms left out
		var t = S.timeOf({ start: 100, reply: 150, handled: 152, frame: 160, drawn: 161, end: 170 });
		t.should.eql({ ms: 62, raw: 70, wait: 8, reply: 50, page: 12 });
		// drawn outside any frame (the editor draws when React has run its effects): nothing left out
		S.timeOf({ start: 100, reply: 150, handled: 152, frame: null, drawn: 161, end: 170 }).ms.should.equal(70);
	});

	it("edits the number or text the speed table edits, or else the first number node's value", function () {
		var doc = { nodes: { a: { type: 'box', in: { width: 4, outer: '17 0; 23 4' } }, h: { type: 'number', in: { value: 24 } } } };
		S.editorEdit(doc, { edit: { path: 'nodes.a.in.outer', given: true } }).should.eql({ path: [ 'nodes', 'a', 'in', 'outer' ], node: 'a', key: 'outer', given: true });
		S.editorEdit(doc, null).should.eql({ path: [ 'nodes', 'h', 'in', 'value' ], node: 'h', key: 'value', given: false });
		(S.editorEdit({ nodes: { a: { type: 'box', in: { width: 4 } } } }, null) === null).should.be.true();
	});

	// a times.json of two rows, the second adding 6% to its edit
	var write = function () {
		var eight = function (x) { return [ x, x, x, x, x, x, x, x ]; };
		var row = function (app, id, title, after, edit) {
			var r = S.timeRow({ before: eight(800), after: eight(after), sceneMs: 40 });
			var sp = { median: 1, p25: 1, p75: 1 };
			return Object.assign({ app: app, id: id, title: title, edit: edit }, r, { reply: { before: sp, after: sp }, page: { before: { median: 30, p25: 30, p75: 30 }, after: { median: 5, p25: 5, p75: 5 } }, raw: { before: r.before, after: r.after }, wait: { before: sp, after: sp } });
		};
		var record = { chrome: 'Chrome/159.0.8154.58', flags: [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ], window: { width: 1024, height: 768 }, machine: { cpu: 'Apple M5', cores: 10 },
			runs: 8, warmups: 2, limit: 0.05, before: { commit: { short: '8f7c34a' } }, after: { commit: { short: 'abc1234' } }, sceneTimes: { file: 'speed.json', commit: { short: '9bc9c65' }, viewer: { short: 'abc1234' } }, asleep: true,
			rows: [ row('editor', 'vase', 'Vase <b>bold</b>', 840, { how: 'field', path: 'nodes.h.in.value', given: false }), row('viewer', 'torus', 'Torus', 848, { how: 'example', control: '#example', path: null, given: false }) ] };
		record.rows[0].notes = [ 'before: jar: failed', 'after: jar: failed' ];
		// the self-test: the after build against itself, 8 runs, 1 ms either way in each order
		var self = { before: [ 300, 300, 300, 300, 300, 300, 300, 300 ], after: [ 301, 299, 301, 299, 301, 299, 301, 299 ] }, sb = Sp.balanced(self.before, self.after), so = { beforeFirst: sb.beforeFirst, afterFirst: sb.afterFirst };
		record.selfTest = Sp.selfTestSummary([ Object.assign({ app: 'editor', id: 'box', title: 'Box', runs: 8, before: { all: self.before }, after: { all: self.after }, orders: so, added: sb.added }, Sp.selfTestVerdict(so)) ]);
		var file = path.join(dir, 'times.json');
		fs.writeFileSync(file, JSON.stringify(record));
		return file;
	};

	it('shows each row with its tick, a row over 5% with a cross and its reason, and keeps a tag in a name as text', function () {
		var times = B.timesData(write());
		var html = B.page({ commit: { sha: 'abc1234', short: 'abc1234', branch: 'b', date: '2026-12-11' }, before: null, sameCommit: false, gate: null, docs: [], times: times }, { title: 'x' });
		html.should.containEql('id="times-band"');
		html.should.not.containEql('<!--times-->');
		html.should.not.containEql('<b>bold');
		B.page({ commit: { sha: 'a', short: 'a', branch: 'b', date: '2026-12-11' }, before: null, docs: [] }, { title: 'x' }).should.not.containEql('times-band');
		var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
		var band = html.match(/<script>[\s\S]*?<\/script>/g).filter(function (s) { return s.indexOf('D.times') >= 0; });
		band.should.have.length(1);
		var doc = fakeDocument(json);
		vm.runInNewContext(band[0].slice(8, -9), { document: doc });
		var rows = walk(doc.byId['times-table'], []).filter(function (n) { return n && n.tagName === 'TR'; }).slice(1);
		rows.should.have.length(2);
		var texts = function (n) { return walk(n, []).map(function (x) { return typeof x === 'string' ? x : x.textContent; }); };
		var first = texts(rows[0]), second = texts(rows[1]);
		first.should.containEql('The editor: Vase <b>bold</b>');
		first.should.containEql('types into the field of nodes.h.in.value');
		first.should.containEql('+5.00% ');
		// both orders' medians, under the verdict
		first.should.containEql('before first (4 runs): 800.0 \u2192 840.0 ms, +5.00%');
		first.should.containEql('after first (4 runs): 800.0 \u2192 840.0 ms, +5.00%');
		first.should.containEql('\u2713');
		first.should.not.containEql('\u2717');
		first.should.containEql('30.0 \u2192 5.00');
		first.should.containEql('Note: on both builds: jar: failed'); // a shelf whose some outputs failed, noted once
		second.should.containEql('The viewer: Torus');
		second.should.containEql('+6.00% ');
		second.should.containEql('\u2717');
		second.should.containEql('over 5.00%');
		doc.byId['times-lead'].textContent.should.containEql('1 of 2 rows are not within 5.00%: Torus (adds 6.00% to the edit, over 5%)');
		doc.byId['times-lead'].textContent.should.containEql('speed.json: the editor\'s at 9bc9c65, the viewer\'s at abc1234');
		// the self-test, with both its orders, before the rows
		doc.byId['times-lead'].textContent.should.containEql('the self-test timed the after build against itself, two browsers of it, as two builds are timed, on "Box", 8 runs: it read +0.33% in the runs where the first browser ran first and -0.33% in the others, within 3.00% of 0% in both orders');
	});

	it('gives no verdict on a row whose before build drew other parts than the after build, naming them (#467)', function () {
		var file = write(), r = JSON.parse(fs.readFileSync(file, 'utf8'));
		r.rows[1].beforeDraws = Sp.sameParts([ { before: [ 'A' ], after: [ 'A', 'B' ] } ]);
		r.rows[0].beforeDraws = Sp.sameParts([ { before: [ 'A', 'B' ], after: [ 'A', 'B' ] } ]);
		fs.writeFileSync(file, JSON.stringify(r));
		var html = B.page({ commit: { sha: 'abc1234', short: 'abc1234', branch: 'b', date: '2026-12-11' }, before: null, sameCommit: false, gate: null, docs: [], times: B.timesData(file) }, { title: 'x' });
		var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
		var band = html.match(/<script>[\s\S]*?<\/script>/g).filter(function (x) { return x.indexOf('D.times') >= 0; });
		var doc = fakeDocument(json);
		vm.runInNewContext(band[0].slice(8, -9), { document: doc });
		var rows = walk(doc.byId['times-table'], []).filter(function (n) { return n && n.tagName === 'TR'; }).slice(1);
		var texts = function (n) { return walk(n, []).map(function (x) { return typeof x === 'string' ? x : x.textContent; }); };
		var why = 'no verdict: the before build 8f7c34a does not draw this sample (at edit 1 of 1, it does not draw "B", which the after build draws)';
		// the torus's +6% is not read as a slowdown: no cross, no percentage, the reason instead
		var second = texts(rows[1]);
		second.should.containEql(why);
		second.should.not.containEql('+6.00% ');
		second.should.not.containEql('\u2717');
		texts(rows[0]).should.containEql('\u2713');
		var lead = doc.byId['times-lead'].textContent;
		lead.should.not.containEql('rows are not within');
		lead.should.containEql('Not timed: Torus (' + why + ')');
	});

	it('the page reads which parts each reply drew, from the engine\'s real replies (#467)', async function () {
		this.timeout(60000);
		var lib = require('../dist/index.js');
		// the watcher, run on a page whose Worker is the engine on a MessageChannel: what it records of each reply
		var window = { requestAnimationFrame: function () { return 0; }, addEventListener: function () {} };
		class Channel {
			constructor() {
				var ch = this.ch = new MessageChannel(), listeners = this.listeners = [];
				lib.Engine.serve(ch.port1);
				ch.port2.onmessage = function (e) { listeners.slice().forEach(function (l) { l(e); }); };
			}
			postMessage(m) { this.ch.port2.postMessage(m); }
			addEventListener(k, l) { if (k === 'message') this.listeners.push(l); }
			close() { this.ch.port1.close(); this.ch.port2.close(); }
		}
		var ctx = { window: window, Worker: Channel, performance: performance, localStorage: { setItem: function () {} }, queueMicrotask: queueMicrotask, addEventListener: function () {}, JSON: JSON, Object: Object, String: String, Event: function () {} };
		window.Worker = Channel;
		vm.runInNewContext(S.watcher(), Object.assign(ctx, { window: window }));
		var w = new window.Worker();
		var doc = { version: 2, nodes: { a: { type: 'primitive/box', in: { width: 30, depth: 20, height: 10 } }, b: { type: 'primitive/cylinder', in: { radius: 12, height: 25 } } }, outputs: { A: '@a', B: '@b' } };
		var done = function (seq) { return new Promise(function (resolve, reject) { var n = 0, t = setInterval(function () { if (window.__shots.replies.some(function (b) { return b.seq === seq && b.kind === 'done'; })) { clearInterval(t); resolve(); } else if (++n > 3000) { clearInterval(t); reject(new Error('no done reply to ' + seq + ': ' + JSON.stringify(window.__shots))); } }, 10); }); };
		w.postMessage({ kind: 'evaluate', view: 'v', seq: 1, doc: doc, shelf: true });
		await done(1);
		var drew = function (seq) { return JSON.parse(JSON.stringify(window.__shots.replies.filter(function (b) { return b.seq === seq && b.drew !== undefined; }).map(function (b) { return b.drew; }).sort())); };
		// both parts, once each: the refined view meshes that follow are not first answers
		drew(1).should.eql([ 'A', 'B' ]);
		// a shelf where B fails (a cylinder of no radius): A alone is drawn
		var bad = JSON.parse(JSON.stringify(doc));
		bad.nodes.b.in.radius = -1;
		w.postMessage({ kind: 'evaluate', view: 'v', seq: 2, doc: bad, shelf: true });
		await done(2);
		drew(2).should.eql([ 'A' ]);
		// one output: its result is drawn, named ""
		w.postMessage({ kind: 'evaluate', view: 'w', seq: 3, doc: doc, output: 'A' });
		await done(3);
		drew(3).should.eql([ '' ]);
		w.close();
	});

	it('refuses a times.json with no self-test or a failing one, and runs the self-test on the sample whose edit is the quickest in Node (#194)', function () {
		var file = write(), r = JSON.parse(fs.readFileSync(file, 'utf8'));
		var t = r.selfTest.rows[0];
		delete r.selfTest;
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/times.json has no self-test/);
		// a 30 ms cost on whichever browser edits first
		var before = [ 330, 300, 330, 300, 330, 300, 330, 300 ], after = [ 300, 330, 300, 330, 300, 330, 300, 330 ], b = Sp.balanced(before, after), o = { beforeFirst: b.beforeFirst, afterFirst: b.afterFirst };
		r.selfTest = Sp.selfTestSummary([ Object.assign({}, t, { before: { all: before }, after: { all: after }, orders: o, added: b.added }, Sp.selfTestVerdict(o)) ]);
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/times.json's self-test failed: "Box": the build timed against itself reads -9.52% before first and \+9.52% after first/);
		// the quickest edit by the Node table's before median, or the viewer worker's
		var speed = { samples: [ { title: 'Slow one', edit: {}, before: { median: 900 } }, { title: 'Quick one', edit: {}, before: { median: 60 } }, { title: 'Not timed', edit: null } ],
			viewer: { examples: [ { id: 'a', workerMs: { median: 9 } }, { id: 'b', workerMs: { median: 3 } } ] } };
		var samples = [ { title: 'Slow one' }, { title: 'Quick one' }, { title: 'Not timed' } ];
		S.quickest('editor', [ { id: 'slow-one' }, { id: 'quick-one' }, { id: 'not-timed' } ], speed, samples).id.should.equal('quick-one');
		S.quickest('editor', [ { id: 'not-timed' }, { id: 'slow-one' } ], speed, samples).id.should.equal('slow-one');
		S.quickest('viewer', [ { id: 'a' }, { id: 'b' } ], speed, samples).id.should.equal('b');
		S.quickest('editor', [ { id: 'not-timed' } ], speed, samples).id.should.equal('not-timed');
		(function () { S.quickest('editor', [], speed, samples); }).should.throw(/no editor sample to run the self-test on/);
	});

	it('refuses a times.json with no row, and a failed self-test even when every row was refused (#353)', function () {
		var file = write(), r = JSON.parse(fs.readFileSync(file, 'utf8')), good = r.selfTest;
		// every row refused, the self-test good: read, the rows listed as not timed
		r.rows.forEach(function (x) { x.refused = 'no edit'; });
		fs.writeFileSync(file, JSON.stringify(r));
		B.timesData(file).rows.should.have.length(2);
		// the same with a failed self-test: refused, though no row would show a verdict
		var t = good.rows[0], before = [ 330, 300, 330, 300, 330, 300, 330, 300 ], after = [ 300, 330, 300, 330, 300, 330, 300, 330 ], b = Sp.balanced(before, after), o = { beforeFirst: b.beforeFirst, afterFirst: b.afterFirst };
		r.selfTest = Sp.selfTestSummary([ Object.assign({}, t, { before: { all: before }, after: { all: after }, orders: o, added: b.added }, Sp.selfTestVerdict(o)) ]);
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/times.json's self-test failed/);
		// a failed self-test leaves no row (screens.mjs stops there): its reason is the one given
		r.rows = [];
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/times.json's self-test failed/);
		// no row at all: refused, never "All 0 rows are within"
		r.selfTest = good; r.rows = [];
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/times.json has no row/);
	});

	it('draws the Node speed band of a record of the viewer alone, with no build before and no editor row (#353)', function () {
		var speed = { machine: { cpu: 'Apple M5', cores: 10, node: 'v24.0.0' }, runs: 8, warmups: 2, limit: 0.05, pause: 150, gc: 'predictable', processes: 21, settle: true, selfTest: null,
			commit: { short: 'abc1234' }, before: null, samples: [], viewer: { runs: 8, warmups: 2, commit: { short: 'abc1234' }, examples: [ { id: 'torus', sceneMs: { median: 1.5 } } ] } };
		var html = B.page({ commit: { sha: 'abc1234', short: 'abc1234', branch: 'b', date: '2026-12-17' }, before: null, sameCommit: false, gate: null, docs: [], speed: speed }, { title: 'x' });
		var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
		var band = html.match(/<script>[\s\S]*?<\/script>/g).filter(function (x) { return x.indexOf('D.speed') >= 0; });
		band.should.have.length(1);
		var doc = fakeDocument(json);
		vm.runInNewContext(band[0].slice(8, -9), { document: doc });
		var lead = doc.byId['speed-lead'].textContent;
		lead.should.containEql('the viewer\'s examples alone, with no build before');
		lead.should.not.containEql('All 0');
		doc.byId['speed-split'].textContent.should.containEql('The viewer\'s examples have no row here');
	});

	it('refuses a times.json whose verdict or medians disagree with its runs', function () {
		var file = write(), r = JSON.parse(fs.readFileSync(file, 'utf8'));
		r.rows[1].ok = true;
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/gives ok true for viewer "Torus", but its runs give false/);
		r.rows[1].ok = false;
		r.rows[0].after.median = 830;
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/the after median 830 for editor "Vase <b>bold<\/b>", but its runs give 840/);
		r.rows[0].after.median = 840;
		r.rows[0].orders.afterFirst.after = 830;
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.timesData(file); }).should.throw(/gives orders .* for editor "Vase <b>bold<\/b>", but its runs give/);
	});
});

// a document with just what the check page's scripts use, so that a band's script runs in Node: elements by id, new
// elements, append and the properties Object.assign sets; nothing parses markup, so a text can only ever be text
function fakeDocument(dataJson) {
	var byId = {};
	var make = function (tag) {
		var e = { tagName: tag.toUpperCase(), children: [], textContent: '', dataset: {}, append: function () { for (var i = 0; i < arguments.length; i++) e.children.push(arguments[i]); } };
		// (a table's head and body, as the speed band finds them: one element per selector, kept)
		var found = {};
		e.querySelector = function (sel) { return found[sel] || (found[sel] = make('div')); };
		return e;
	};
	return {
		byId: byId,
		getElementById: function (id) {
			if (id === 'data') return { textContent: dataJson };
			return byId[id] || (byId[id] = make('div'));
		},
		createElement: make,
	};
}
// every element and text of a tree, depth first
function walk(node, out) {
	out.push(node);
	if (node && node.children) node.children.forEach(function (k) { walk(k, out); });
	return out;
}

describe('the pictures of the apps: the band of the check page (#194)', function () {
	var B, P, dir;
	var fs = require('fs'), os = require('os'), vm = require('vm');
	before(async function () { B = await mod('build.mjs'); P = await mod('png.mjs'); });
	beforeEach(function () { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-page-')); });
	afterEach(function () { fs.rmSync(dir, { recursive: true, force: true }); });

	// two synthetic pairs: one equal, one whose after differs in 4 pixels; a title holding a tag
	var write = function (differing) {
		var w = 6, h = 4, a = new Uint8Array(w * h * 4);
		for (var i = 0; i < a.length; i++) a[i] = (i * 13) % 256;
		var b = new Uint8Array(a);
		[ 0, 5, 11, 23 ].forEach(function (p) { b[p * 4 + 1] ^= 0x10; });
		fs.mkdirSync(path.join(dir, 'editor'));
		var files = { 'editor/v.before.png': a, 'editor/v.after.png': a, 'editor/x.before.png': a, 'editor/x.after.png': b };
		Object.keys(files).forEach(function (f) { fs.writeFileSync(path.join(dir, f), P.encode({ width: w, height: h, rgba: files[f] })); });
		var record = { chrome: 'Chrome/159.0.8154.58', flags: [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ], window: { width: 1024, height: 768 }, made: '2026-12-11T00:00:00Z',
			before: { commit: { sha: '8f7c34a9955a8782f56c1cc8916ec6a1ef46b2f5', short: '8f7c34a' } }, after: { commit: { sha: 'c464fa5d9cd9264b8e3624aabd6d8b8f5d0af5c1', short: 'c464fa5' } },
			apps: [ { app: 'editor', samples: [
				{ id: 'v', title: 'Vase <b>bold</b>', before: 'editor/v.before.png', after: 'editor/v.after.png', width: w, height: h, differing: 0, sizes: null, diff: null },
				{ id: 'x', title: 'Box', before: 'editor/x.before.png', after: 'editor/x.after.png', width: w, height: h, differing: differing, sizes: null, diff: null } ] } ] };
		// the rule's counts as screens.mjs writes them since #195, computed on the same pictures
		var counts = function (r) { return { differing: r.differing, over: r.over, offEdge: r.offEdge, wide: r.wide, faint: r.faint, pass: r.pass, failing: r.failing }; };
		record.apps[0].samples[0].rule = counts(P.compareRule({ width: w, height: h, rgba: a }, { width: w, height: h, rgba: a }));
		record.apps[0].samples[1].rule = counts(P.compareRule({ width: w, height: h, rgba: a }, { width: w, height: h, rgba: b }));
		var file = path.join(dir, 'screens.json');
		fs.writeFileSync(file, JSON.stringify(record));
		return file;
	};
	var data = function (screens) { return { commit: { sha: 'c464fa5', short: 'c464fa5', branch: 'b', date: '2026-12-11' }, before: null, sameCommit: false, gate: null, docs: [], screens: screens }; };

	it('shows each pair side by side with "0 pixels differ" and "4 pixels differ", embeds the exact bytes, and keeps a tag in a name as text', function () {
		var screens = B.screensData(write(4));
		var html = B.page(data(screens), { title: 'x' });
		html.should.containEql('id="screens-band"');
		html.should.not.containEql('<!--screens-->');
		html.should.not.containEql('<b>bold'); // the name is in the data, its "<" escaped
		B.page(data(undefined), { title: 'x' }).should.not.containEql('screens-band');
		// run the band's script against the page's own data
		var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
		var band = html.match(/<script>[\s\S]*?<\/script>/g).filter(function (s) { return s.indexOf('D.screens') >= 0; });
		band.should.have.length(1);
		var doc = fakeDocument(json);
		vm.runInNewContext(band[0].slice(8, -9), { document: doc });
		var nodes = walk(doc.byId['screens-apps'], []);
		var texts = nodes.map(function (n) { return typeof n === 'string' ? n : n.textContent; });
		texts.should.containEql('0 pixels differ');
		texts.should.containEql('4 pixels differ');
		texts.should.containEql('Vase <b>bold</b>'); // as text, never parsed
		texts.should.containEql('before (main 8f7c34a)');
		texts.should.containEql('after');
		// the pictures are the files' exact bytes, two per pair, and the differing pair has its difference picture
		var srcs = nodes.filter(function (n) { return n && n.tagName === 'IMG'; }).map(function (n) { return n.src; });
		var b64 = function (f) { return 'data:image/png;base64,' + fs.readFileSync(path.join(dir, f)).toString('base64'); };
		srcs.slice(0, 4).should.eql([ b64('editor/v.before.png'), b64('editor/v.after.png'), b64('editor/x.before.png'), b64('editor/x.after.png') ]);
		srcs.should.have.length(6); // and, since #195, the rule's picture of the differing pair after it
		var marked = P.decode(Buffer.from(srcs[4].split(',')[1], 'base64')), red = [];
		for (var q = 0; q < 24; q++) if (marked.rgba[q * 4] === 220 && marked.rgba[q * 4 + 1] === 0 && marked.rgba[q * 4 + 2] === 0) red.push(q);
		red.should.eql([ 0, 5, 11, 23 ]); // the 4 differing pixels in red, and only they
		// the changed count is marked as a change, the equal one is not
		var counts = nodes.filter(function (n) { return n && n.tagName === 'P' && /pixels? differ/.test(n.textContent); });
		counts.map(function (n) { return n.className; }).should.eql([ 'count', 'count changed' ]);
		doc.byId['screens-lead'].textContent.should.match(/^2 pairs of pictures, 1 of them not identical/);
		doc.byId['screens-lead'].textContent.should.containEql('Each build was shot once for this page');
		// a record of a run that shot each build three times says so
		screens.repeat = 3;
		var again = B.page(data(screens), { title: 'x' }), doc3 = fakeDocument(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(again)[1]);
		vm.runInNewContext(band[0].slice(8, -9), { document: doc3 });
		doc3.byId['screens-lead'].textContent.should.containEql('Each build was shot 3 times, each time in a new browser, and its 3 shots were identical');
	});

	it('names both browsers, on the lead and over each picture, for a record whose before side ran in another browser (#317)', function () {
		var file = write(4), r = JSON.parse(fs.readFileSync(file, 'utf8'));
		r.chrome = 'HeadlessChrome/159.0.8154.59 (Chrome Headless Shell)';
		r.beforeChrome = 'Chrome/159.0.8154.58 (the Google Chrome app)';
		fs.writeFileSync(file, JSON.stringify(r));
		var screens = B.screensData(file);
		screens.beforeChrome.should.equal(r.beforeChrome);
		var html = B.page(data(screens), { title: 'x' });
		var doc = fakeDocument(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1]);
		vm.runInNewContext(html.match(/<script>[\s\S]*?<\/script>/g).filter(function (s) { return s.indexOf('D.screens') >= 0; })[0].slice(8, -9), { document: doc });
		doc.byId['screens-lead'].textContent.should.containEql('Before is the build 8f7c34a shot in Chrome/159.0.8154.58 (the Google Chrome app), after is the build c464fa5 shot in HeadlessChrome/159.0.8154.59 (Chrome Headless Shell). Each picture');
		var texts = walk(doc.byId['screens-apps'], []).map(function (n) { return typeof n === 'string' ? n : n.textContent; });
		texts.should.containEql('before (Chrome/159.0.8154.58 (the Google Chrome app))');
		texts.should.containEql('after (HeadlessChrome/159.0.8154.59 (Chrome Headless Shell))');
		// two commits in two browsers are not "the same pages"
		doc.byId['screens-lead'].textContent.should.not.containEql('the same pages');
		// one build in two browsers is: and the same-twice table refuses it, since it is not one build in one browser
		r.before.commit = r.after.commit;
		fs.writeFileSync(file, JSON.stringify(r));
		var one = B.page(data(B.screensData(file)), { title: 'x' }), doc1 = fakeDocument(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(one)[1]);
		vm.runInNewContext(one.match(/<script>[\s\S]*?<\/script>/g).filter(function (s) { return s.indexOf('D.screens') >= 0; })[0].slice(8, -9), { document: doc1 });
		doc1.byId['screens-lead'].textContent.should.containEql('shot in HeadlessChrome/159.0.8154.59 (Chrome Headless Shell): the same pages in two browsers.');
		(function () { B.sameTwiceData(file); }).should.throw(/pictures its before side in Chrome\/159.0.8154.58 \(the Google Chrome app\) and its after side in HeadlessChrome\/159.0.8154.59 \(Chrome Headless Shell\): it is not one build in one browser/);
	});

	it('refuses a screens.json whose count disagrees with its pictures, and one that names a file outside its folder', function () {
		(function () { B.screensData(write(0)); }).should.throw(/says 0 pixels differ for editor "Box", but its pictures differ in 4/);
		var file = path.join(dir, 'screens.json'), r = JSON.parse(fs.readFileSync(file, 'utf8'));
		r.apps[0].samples[1].differing = 4;
		r.apps[0].samples[0].before = '../elsewhere.png';
		fs.writeFileSync(file, JSON.stringify(r));
		(function () { B.screensData(file); }).should.throw(/outside its own folder/);
	});
});

// The owner's rule (a) on #195 (issuecomment-7679926338): "at most 4 levels out of 255, and only on 1-pixel edges". Every
// expected number below is written from the rule's words and from how each picture is built (a grey square at level 128,
// pixels 8 to 23, on white), never read back from the code's constants.
describe('the pixel rule (a): no pixel past 4 levels, and a differing pixel only on a 1-pixel edge (#195)', function () {
	var P, demo;
	before(async function () { P = await mod('png.mjs'); demo = {}; P.ruleDemo().forEach(function (d) { demo[d.id] = d; }); });
	var flat = function (w, h, v) { return { width: w, height: h, rgba: new Uint8Array(w * h * 4).fill(v) }; };
	var set = function (pic, x, y, v) { var i = (y * pic.width + x) * 4; pic.rgba[i] = pic.rgba[i + 1] = pic.rgba[i + 2] = v; };

	it('gives 0 everywhere and passes for two equal pictures', function () {
		var r = P.compareRule(demo.edge.before, demo.edge.before);
		[ r.differing, r.over, r.offEdge, r.wide, r.faint, r.failing ].should.eql([ 0, 0, 0, 0, 0, 0 ]);
		r.pass.should.be.true();
		r.pixels.should.eql([]);
	});

	it('passes a 2-level change of the square\'s right silhouette, every one of its 16 pixels faint on an edge and listed', function () {
		var r = P.compareRule(demo.edge.before, demo.edge.after);
		r.differing.should.equal(16); // column 23, rows 8 to 23
		r.faint.should.equal(16);
		[ r.over, r.offEdge, r.wide, r.failing ].should.eql([ 0, 0, 0, 0 ]);
		r.pass.should.be.true();
		r.pixels.map(function (p) { return [ p.x, p.y, p.d, p.edge, p.wide ]; }).should.eql(Array.from({ length: 16 }, function (_, i) { return [ 23, 8 + i, 2, true, false ]; }));
	});

	it('fails a band 2 pixels wide inside the face: its 24 pixels are off the edge and in 2 by 2 squares', function () {
		var r = P.compareRule(demo.band.before, demo.band.after);
		r.differing.should.equal(24); // columns 14 and 15, rows 10 to 21
		[ r.over, r.offEdge, r.wide, r.faint, r.failing ].should.eql([ 0, 24, 24, 0, 24 ]);
		r.pass.should.be.false();
	});

	it('fails one pixel 5 levels off, with over 1 at (16, 16)', function () {
		var r = P.compareRule(demo.over.before, demo.over.after);
		[ r.differing, r.over, r.failing ].should.eql([ 1, 1, 1 ]);
		r.pixels.should.eql([ { x: 16, y: 16, d: 5, edge: false, wide: false } ]);
		r.pass.should.be.false();
	});

	it('fails a 4 by 4 patch of 1-level differences inside the face with 16 off-edge pixels', function () {
		var r = P.compareRule(demo.patch.before, demo.patch.after);
		[ r.differing, r.offEdge, r.wide, r.over, r.failing ].should.eql([ 16, 16, 16, 0, 16 ]);
		r.pass.should.be.false();
	});

	it('counts a pixel 4 levels off as not over, and one 5 levels off as over, on an edge', function () {
		// a 3 by 3 picture: a black column at x 0 makes x 1 an edge pixel (a step of 200 levels)
		var a = flat(3, 3, 200); for (var y = 0; y < 3; y++) set(a, 0, y, 0);
		var four = { width: 3, height: 3, rgba: new Uint8Array(a.rgba) }, five = { width: 3, height: 3, rgba: new Uint8Array(a.rgba) };
		set(four, 1, 1, 196); set(five, 1, 1, 195);
		var r4 = P.compareRule(a, four), r5 = P.compareRule(a, five);
		[ r4.over, r4.faint, r4.pass ].should.eql([ 0, 1, true ]);
		[ r5.over, r5.faint, r5.pass ].should.eql([ 1, 0, false ]);
	});

	it('does not count a single-pixel-wide diagonal or a stepped line of differing edge pixels as wide', function () {
		// a checkerboard of 0 and 255 makes every pixel an edge pixel; the lines change by 1 level
		var base = { width: 8, height: 8, rgba: new Uint8Array(8 * 8 * 4) };
		for (var y = 0; y < 8; y++) for (var x = 0; x < 8; x++) { set(base, x, y, (x + y) % 2 ? 255 : 0); base.rgba[(y * 8 + x) * 4 + 3] = 255; }
		var diag = { width: 8, height: 8, rgba: new Uint8Array(base.rgba) }, stepped = { width: 8, height: 8, rgba: new Uint8Array(base.rgba) };
		for (var i = 0; i < 8; i++) set(diag, i, i, 1); // the diagonal's pixels are the board's black ones
		// a stepped line: two pixels along, one down, two along, ...
		[ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 2, 1 ], [ 3, 1 ], [ 3, 2 ], [ 4, 2 ], [ 5, 2 ], [ 5, 3 ] ].forEach(function (c) { var v = (c[0] + c[1]) % 2 ? 254 : 1; set(stepped, c[0], c[1], v); });
		var rd = P.compareRule(base, diag), rs = P.compareRule(base, stepped);
		[ rd.differing, rd.wide, rd.offEdge, rd.pass ].should.eql([ 8, 0, 0, true ]);
		[ rs.differing, rs.wide, rs.offEdge, rs.pass ].should.eql([ 9, 0, 0, true ]);
		// one more pixel closes a 2 by 2 square: its four pixels become wide
		set(stepped, 0, 1, 254);
		P.compareRule(base, stepped).wide.should.equal(4);
	});

	it('refuses pictures of different sizes with a message', function () {
		(function () { P.compareRule(flat(2, 2, 0), flat(3, 2, 0)); }).should.throw(/differ in size: 2 by 2 and 3 by 2/);
	});

	it('circles the failing pixel of the 5-level case in red, at 6 pixels, and leaves the far corner faded', function () {
		var img = P.compareRule(demo.over.before, demo.over.after).image;
		var at = function (x, y) { var i = (y * 32 + x) * 4; return [ img.rgba[i], img.rgba[i + 1], img.rgba[i + 2] ]; };
		at(16, 16).should.eql([ 220, 0, 0 ]);
		at(22, 16).should.eql([ 220, 0, 0 ]); // 6 pixels to the right
		at(16, 10).should.eql([ 220, 0, 0 ]); // 6 pixels up
		at(19, 16).should.not.eql([ 220, 0, 0 ]); // inside the ring
		at(31, 31).should.eql([ 191 + (255 >> 2), 191 + (255 >> 2), 191 + (255 >> 2) ]); // white, faded as diff fades it
	});
});

describe('the 0-pixel target: every differing pair is explained (#195, D-31)', function () {
	var B, P, S, dir;
	var fs = require('fs'), os = require('os'), vm = require('vm');
	before(async function () { B = await mod('build.mjs'); P = await mod('png.mjs'); S = await mod('screens.mjs'); });
	beforeEach(function () { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-rule-')); });
	afterEach(function () { fs.rmSync(dir, { recursive: true, force: true }); });

	// a screens.json of the demo pairs 'edge' (differs, passes) and 'band' (differs, fails), and an equal pair 'same',
	// with each pair's rule counts as screens.mjs writes them (computed with compareRule on the files)
	var write = function (alter) {
		var demo = {}; P.ruleDemo().forEach(function (d) { demo[d.id] = d; });
		fs.mkdirSync(path.join(dir, 'editor'), { recursive: true });
		var pairs = { same: [ demo.edge.before, demo.edge.before ], edge: [ demo.edge.before, demo.edge.after ], band: [ demo.band.before, demo.band.after ] };
		var samples = Object.keys(pairs).map(function (id) {
			fs.writeFileSync(path.join(dir, 'editor', id + '.before.png'), P.encode(pairs[id][0]));
			fs.writeFileSync(path.join(dir, 'editor', id + '.after.png'), P.encode(pairs[id][1]));
			var r = P.compareRule(pairs[id][0], pairs[id][1]);
			return { id: id, title: id, before: 'editor/' + id + '.before.png', after: 'editor/' + id + '.after.png', width: 32, height: 32, differing: r.differing, sizes: null, diff: null, rule: S.ruleCounts(r) };
		});
		if (alter) alter(samples);
		var record = { chrome: 'Chrome/159', flags: [], window: { width: 1024, height: 768 }, made: '2026-12-14T00:00:00Z', before: { commit: { sha: 'a', short: 'a' } }, after: { commit: { sha: 'b', short: 'b' } }, apps: [ { app: 'editor', samples: samples } ] };
		fs.writeFileSync(path.join(dir, 'screens.json'), JSON.stringify(record));
		return path.join(dir, 'screens.json');
	};

	it('refuses a screens.json whose rule counts were altered for one pair', function () {
		(function () { B.screensData(write(function (s) { s[1].rule.faint = 15; })); }).should.throw(/rule's counts .* for editor "edge", but its pictures give/);
		(function () { B.screensData(write(function (s) { s[2].rule.pass = true; })); }).should.throw(/editor "band"/);
	});

	it('names a differing pair with no explanation, accepts it once it has a cause and a trace, and refuses a stale entry', function () {
		var band = B.screensData(write());
		B.applyExplanations([ band ], {}, 'explain.json').should.eql([ 'editor:edge differs by 16 pixels and has no explanation in explain.json', 'editor:band differs by 24 pixels and has no explanation in explain.json' ]);
		var ok = { 'editor:edge': { cause: 'the silhouette is drawn by a new line shader', trace: 'commit abc1234, packages/draw-three/src/lines.ts:40' }, 'editor:band': { cause: 'c', trace: 't' } };
		B.applyExplanations([ B.screensData(write()) ], ok, 'explain.json').should.eql([]);
		B.applyExplanations([ B.screensData(write()) ], Object.assign({ 'editor:same': { cause: 'c', trace: 't' } }, ok), 'explain.json').should.eql([ 'explain.json explains editor:same, which does not differ' ]);
		B.applyExplanations([ B.screensData(write()) ], { 'editor:edge': { cause: 'c', trace: '' }, 'editor:band': ok['editor:band'] }, 'explain.json').should.eql([ 'explain.json explains editor:edge without both a cause and a trace' ]);
	});

	it('shows a failing cross for the 2-pixel band with its counts, the passing edge pair, and the explanation as text', function () {
		var band = B.screensData(write());
		B.applyExplanations([ band ], { 'editor:edge': { cause: 'a <b>cause</b>', trace: 'a trace' }, 'editor:band': { cause: 'c', trace: 't' } }, 'explain.json');
		var html = B.page({ commit: { sha: 'b', short: 'b', branch: 'x', date: '2026-12-14' }, before: null, sameCommit: false, gate: null, docs: [], screens: band, explained: { file: 'explain.json', required: true }, ruleDemo: B.ruleDemoData() }, { title: 'x' });
		var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
		var scripts = html.match(/<script>[\s\S]*?<\/script>/g);
		var run = function (key, root) {
			var doc = fakeDocument(json);
			vm.runInNewContext(scripts.filter(function (s) { return s.indexOf(key) >= 0; })[0].slice(8, -9), { document: doc });
			return walk(doc.byId[root], []).map(function (n) { return typeof n === 'string' ? n : n.textContent; });
		};
		var texts = run('D.screens', 'screens-apps');
		texts.should.containEql('Rule (a): passes: 0 over 4 levels, 0 off an edge, 0 in a patch wider than 1 pixel, 16 faint on a 1-pixel edge; 0 failing.');
		texts.should.containEql('Rule (a): fails: 0 over 4 levels, 24 off an edge, 24 in a patch wider than 1 pixel, 0 faint on a 1-pixel edge; 24 failing.');
		texts.should.containEql('Rule (a): passes; the pictures are identical.');
		texts.should.containEql('Why it differs: a <b>cause</b> Shown by: a trace');
		var demo = run('D.ruleDemo', 'rule-pairs');
		demo.should.containEql('✗ fails: 24 differ; 0 over 4 levels, 24 off an edge, 24 wider than 1 pixel, 0 faint on an edge');
		demo.should.containEql('✓ passes: 16 differ; 0 over 4 levels, 0 off an edge, 0 wider than 1 pixel, 16 faint on an edge');
	});

	it('asks a written reason for a pair missing from one build, and counts a pair that could not be shot as failing rule (a)', function () {
		var band = B.screensData(write(function (s) { s.push({ id: 'gone', title: 'gone', missing: 'before' }, { id: 'broke', title: 'broke', refused: 'after: the page reported an error' }); }));
		var ok = { 'editor:edge': { cause: 'c', trace: 't' }, 'editor:band': { cause: 'c', trace: 't' } };
		B.applyExplanations([ band ], ok, 'explain.json').should.eql([ 'editor:gone is not in the before build, so nothing was compared, and has no explanation in explain.json' ]);
		B.applyExplanations([ band ], Object.assign({ 'editor:gone': { cause: 'a new sample', trace: 'commit abc1234' } }, ok), 'explain.json').should.eql([]);
		B.ruleFailures([ band ]).should.eql([
			'editor:band fails rule (a): 24 failing pixels (0 over 4 levels, 24 off an edge, 24 wider than 1 pixel)',
			'editor:broke could not be shot, so rule (a) was not computed: after: the page reported an error' ]);
	});

	it('fails rule (a) on pictures of different sizes, and on a failing pair even when it is explained', function () {
		var demo = P.ruleDemo()[0];
		var small = { width: 16, height: 16, rgba: new Uint8Array(16 * 16 * 4).fill(255) };
		fs.mkdirSync(path.join(dir, 'editor'), { recursive: true });
		var band = B.screensData(write(function (s) {
			fs.writeFileSync(path.join(dir, 'editor', 'sized.before.png'), P.encode(small));
			fs.writeFileSync(path.join(dir, 'editor', 'sized.after.png'), P.encode(demo.before));
			s.push({ id: 'sized', title: 'sized', before: 'editor/sized.before.png', after: 'editor/sized.after.png', width: 32, height: 32, differing: 32 * 32, sizes: '16 by 16 before, 32 by 32 after', diff: null, rule: null });
		}));
		B.applyExplanations([ band ], { 'editor:edge': { cause: 'c', trace: 't' }, 'editor:band': { cause: 'c', trace: 't' }, 'editor:sized': { cause: 'c', trace: 't' } }, 'explain.json').should.eql([]);
		B.ruleFailures([ band ]).should.eql([
			'editor:band fails rule (a): 24 failing pixels (0 over 4 levels, 24 off an edge, 24 wider than 1 pixel)',
			'editor:sized fails rule (a): the pictures differ in size (16 by 16 before, 32 by 32 after)' ]);
	});

	it('puts the verdict of rule (a) at the top of the pictures band: it fails the page on one failing pair, and passes when none fails', function () {
		var verdict = function (band) {
			var html = B.page({ commit: { sha: 'b', short: 'b', branch: 'x', date: '2026-12-14' }, before: null, sameCommit: false, gate: null, docs: [], screens: band }, { title: 'x' });
			var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
			var doc = fakeDocument(json);
			vm.runInNewContext(html.match(/<script>[\s\S]*?<\/script>/g).filter(function (x) { return x.indexOf('D.screens') >= 0; })[0].slice(8, -9), { document: doc });
			return doc.byId['screens-verdict'];
		};
		var bad = verdict(B.screensData(write()));
		bad.textContent.should.equal('\u2717 Rule (a) fails the page: 1 of 3 pairs fail (band).');
		bad.className.should.equal('verdict fails');
		var good = verdict(B.screensData(write(function (s) { s.splice(2, 1); })));
		good.textContent.should.equal('\u2713 Rule (a) passes on every pair compared.');
	});

	it('refuses to build the page with --require-explained while a pair fails rule (a), even with its cause and trace written', function () {
		this.timeout(20000);
		var cp = require('child_process');
		var head = cp.execFileSync('git', [ 'rev-parse', 'HEAD' ], { cwd: root, encoding: 'utf8' }).trim();
		var screens = write();
		var put = function (name, v) { fs.writeFileSync(path.join(dir, name), JSON.stringify(v)); return path.join(dir, name); };
		var data = put('data.json', { commit: { sha: head, short: head.slice(0, 7), branch: 'x', date: '2026-12-14' }, before: null, sameCommit: false, gate: null, docs: [] });
		var texts = put('texts.json', { title: 'x' });
		var explained = put('explain.json', { 'editor:edge': { cause: 'c', trace: 't' }, 'editor:band': { cause: 'c', trace: 't' } });
		var build = function (extra) {
			return cp.spawnSync(process.execPath, [ 'scripts/check-page/build.mjs', '--texts', texts, '--out', path.join(dir, 'page.html'), '--data', data, '--screens', screens ].concat(extra), { cwd: root, encoding: 'utf8' });
		};
		var refused = build([ '--explain', explained, '--require-explained' ]);
		refused.status.should.equal(1);
		refused.stderr.should.match(/refused \(--require-explained\):\neditor:band fails rule \(a\): 24 failing pixels/);
		fs.existsSync(path.join(dir, 'page.html')).should.be.false();
		var needs = build([ '--require-explained' ]);
		needs.status.should.equal(1);
		needs.stderr.should.match(/--require-explained needs --explain/);
		var warned = build([ '--explain', explained ]);
		warned.status.should.equal(0);
		warned.stderr.should.match(/warning: editor:band fails rule \(a\)/);
	});
});

describe('an approved difference passes as expected only inside its mask (#413)', function () {
	var B, P, S, dir;
	var fs = require('fs'), os = require('os'), vm = require('vm'), cp = require('child_process');
	before(async function () { B = await mod('build.mjs'); P = await mod('png.mjs'); S = await mod('screens.mjs'); });
	beforeEach(function () { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-mask-')); });
	afterEach(function () { fs.rmSync(dir, { recursive: true, force: true }); });

	// a screens.json of png.mjs maskDemo()'s pairs 'inside' and 'outside', each with its lines-alone pictures and its mask
	// count as screens.mjs --mask lines writes them; `extra` adds pairs as [ id, before, after, linesBefore, linesAfter ]
	var write = function (alter, extra) {
		var demo = P.maskDemo().map(function (d) { return [ d.id, d.before, d.after, d.linesBefore, d.linesAfter ]; }).concat(extra || []);
		fs.mkdirSync(path.join(dir, 'viewer'), { recursive: true });
		var samples = demo.map(function (d) {
			var id = d[0], put = function (name, pic) { fs.writeFileSync(path.join(dir, 'viewer', id + '.' + name + '.png'), P.encode(pic)); return 'viewer/' + id + '.' + name + '.png'; };
			var r = P.compareRule(d[1], d[2]);
			var row = { id: id, title: id, before: put('before', d[1]), after: put('after', d[2]), width: 32, height: 32, differing: r.differing, sizes: null, diff: null, rule: S.ruleCounts(r) };
			if (d[3]) row.mask = { kind: 'lines', before: put('before.lines', d[3]), after: put('after.lines', d[4]), pixels: P.maskOf(d[3], d[4]).pixels };
			return row;
		});
		if (alter) alter(samples);
		var record = { chrome: 'Chrome/159', flags: [], window: { width: 1024, height: 768 }, made: '2026-12-14T00:00:00Z', before: { commit: { sha: 'a', short: 'a' } }, after: { commit: { sha: 'b', short: 'b' } }, apps: [ { app: 'viewer', samples: samples } ] };
		fs.writeFileSync(path.join(dir, 'screens.json'), JSON.stringify(record));
		return path.join(dir, 'screens.json');
	};
	var CHECK = 'Its 4 differing pictures now read "expected, 0 pixels outside the mask"';
	var expect = function (keys) {
		var out = {};
		keys.forEach(function (k) { out[k] = { cause: 'the change draws a new line', trace: 'commit abc1234', expected: { check: CHECK, mask: 'lines' } }; });
		return out;
	};
	var at = function (band, id) { return band.apps[0].samples.filter(function (s) { return s.id === id; })[0]; };

	it('computes the mask from the lines pictures alone: the added diagonal\'s 16 pixels, all 16 differing pixels inside it, and the one extra pixel outside it', function () {
		var band = B.screensData(write());
		var inside = at(band, 'inside').mask, outside = at(band, 'outside').mask;
		[ inside.pixels, inside.inside, inside.outside ].should.eql([ 16, 16, 0 ]);
		[ outside.pixels, outside.inside, outside.outside ].should.eql([ 16, 16, 1 ]);
		outside.outsidePixels.should.eql([ { x: 4, y: 27, d: 1 } ]);
		// the mask's picture: the line in orange on white, the pixel outside in red
		var pic = P.decode(Buffer.from(outside.png, 'base64')), px = function (x, y) { return Array.from(pic.rgba.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 3)); };
		px(8, 23).should.eql(P.MASK_RGB); px(23, 8).should.eql(P.MASK_RGB); px(15, 16).should.eql(P.MASK_RGB);
		px(4, 27).should.eql([ 220, 0, 0 ]);
		px(30, 1).should.eql([ 255, 255, 255 ]);
	});

	it('passes the pair whose every difference lies inside its mask as expected, and fails the same pair with one extra pixel outside, naming that pixel', function () {
		var band = B.screensData(write());
		B.applyExplanations([ band ], expect([ 'viewer:inside', 'viewer:outside' ]), 'explain.json').should.eql([]);
		at(band, 'inside').expected.should.eql({ check: CHECK, mask: 'lines', pass: true, inside: 16, outside: 0, outsidePixels: [], why: null });
		at(band, 'outside').expected.pass.should.be.false();
		B.ruleFailures([ band ]).should.eql([ 'viewer:outside was declared expected, but 1 differing pixel lies outside its mask: (4, 27)' ]);
	});

	it('keeps rule (a) as strict as before for a pair not declared expected, mask or not, and for one explained but not declared', function () {
		var band = B.screensData(write());
		// the added line is 98 levels dark: rule (a) fails both pairs, and a cause and a trace change nothing
		B.applyExplanations([ band ], { 'viewer:inside': { cause: 'c', trace: 't' }, 'viewer:outside': { cause: 'c', trace: 't' } }, 'explain.json').should.eql([]);
		B.ruleFailures([ band ]).should.eql([
			'viewer:inside fails rule (a): 16 failing pixels (16 over 4 levels, 0 off an edge, 0 wider than 1 pixel)',
			'viewer:outside fails rule (a): 17 failing pixels (16 over 4 levels, 1 off an edge, 0 wider than 1 pixel)' ]);
		// with no explanations file at all, the same
		B.ruleFailures([ B.screensData(write()) ]).length.should.equal(2);
	});

	it('fails a pixel outside the mask that rule (a) alone would pass as faint on an edge, and a declared pair whose mask was not shot', function () {
		// the square's right silhouette (column 23) 2 levels lighter at row 12, beside the added line: a faint edge pixel
		var d = P.maskDemo()[0], after = { width: 32, height: 32, rgba: new Uint8Array(d.after.rgba) };
		after.rgba.fill(130, (12 * 32 + 23) * 4, (12 * 32 + 23) * 4 + 3);
		P.compareRule(d.before, { width: 32, height: 32, rgba: (function () { var a = new Uint8Array(d.before.rgba); a.fill(130, (12 * 32 + 23) * 4, (12 * 32 + 23) * 4 + 3); return a; })() }).pass.should.be.true();
		var band = B.screensData(write(function (s) { delete s[1].mask; }, [ [ 'faint', d.before, after, d.linesBefore, d.linesAfter ] ]));
		B.applyExplanations([ band ], expect([ 'viewer:inside', 'viewer:outside', 'viewer:faint' ]), 'explain.json').should.eql([]);
		B.ruleFailures([ band ]).should.eql([
			'viewer:outside was declared expected, but its mask was not shot (screens.mjs --mask lines)',
			'viewer:faint was declared expected, but 1 differing pixel lies outside its mask: (23, 12)' ]);
	});

	it('names a declaration with no approved check, another mask, or on a pair that does not differ, and refuses a record whose mask count disagrees with its lines pictures', function () {
		var same = P.maskDemo()[0];
		var band = B.screensData(write(null, [ [ 'same', same.before, same.before ] ]));
		var bad = expect([ 'viewer:inside', 'viewer:outside', 'viewer:same' ]);
		bad['viewer:inside'].expected = { check: ' ', mask: 'lines' };
		bad['viewer:outside'].expected = { check: CHECK, mask: 'drawn by hand' };
		B.applyExplanations([ band ], bad, 'explain.json').should.eql([
			'explain.json expects viewer:inside to differ without quoting the owner\'s approved check that names it ("check")',
			'explain.json expects viewer:outside to differ inside the mask "drawn by hand"; the only mask is "lines"',
			'explain.json explains viewer:same, which does not differ' ]);
		// an invalid declaration leaves rule (a) to judge, and the pair that does not differ passes it
		B.ruleFailures([ band ]).should.eql([
			'viewer:inside fails rule (a): 16 failing pixels (16 over 4 levels, 0 off an edge, 0 wider than 1 pixel)',
			'viewer:outside fails rule (a): 17 failing pixels (16 over 4 levels, 1 off an edge, 0 wider than 1 pixel)' ]);
		(function () { B.screensData(write(function (s) { s[0].mask.pixels = 400; })); }).should.throw(/the mask of viewer "inside" holds 400 pixels, but its lines pictures differ in 16/);
	});

	it('refuses a mask made of the pair\'s own pictures, or read from another name, so that a mask cannot be supplied by hand', function () {
		// the pair's own pictures as its lines pictures would make the mask the differing pixels themselves
		(function () { B.screensData(write(function (s) { s[1].mask.before = s[1].before; s[1].mask.after = s[1].after; s[1].mask.pixels = s[1].differing; })); })
			.should.throw(/names "viewer\/outside.before.png" as the before lines picture of viewer "outside", not viewer\/outside.before.lines.png/);
		(function () { B.screensData(write(function (s) {
			fs.copyFileSync(path.join(dir, s[1].before), path.join(dir, s[1].mask.before)); fs.copyFileSync(path.join(dir, s[1].after), path.join(dir, s[1].mask.after)); s[1].mask.pixels = s[1].differing;
		})); }).should.throw(/a lines picture of viewer "outside" is its own picture, not its lines alone/);
	});

	it('names a declaration on a pair missing from one build, which nothing can judge', function () {
		var band = B.screensData(write(function (s) { s.push({ id: 'gone', title: 'gone', missing: 'before' }); }));
		var all = expect([ 'viewer:inside', 'viewer:gone' ]);
		B.applyExplanations([ band ], Object.assign(all, { 'viewer:outside': { cause: 'c', trace: 't' } }), 'explain.json').should.eql([ 'explain.json expects viewer:gone to differ, but it is not in the before build, so nothing was compared' ]);
	});

	var page = function (band, extra) {
		var html = B.page(Object.assign({ commit: { sha: 'b', short: 'b', branch: 'x', date: '2026-12-14' }, before: null, sameCommit: false, gate: null, docs: [], screens: band, explained: { file: 'explain.json', required: true } }, extra || {}), { title: 'x' });
		var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
		var scripts = html.match(/<script>[\s\S]*?<\/script>/g);
		return function (key, rootId) {
			var doc = fakeDocument(json);
			vm.runInNewContext(scripts.filter(function (x) { return x.indexOf(key) >= 0; })[0].slice(8, -9), { document: doc });
			return { doc: doc, texts: walk(doc.byId[rootId], []).map(function (n) { return typeof n === 'string' ? n : n.textContent; }) };
		};
	};

	it('shows "Expected, 0 pixels outside the mask" with the mask\'s picture and the approved check, and the failing pair naming its pixel', function () {
		var band = B.screensData(write());
		B.applyExplanations([ band ], expect([ 'viewer:inside', 'viewer:outside' ]), 'explain.json');
		var run = page(band), r = run('D.screens', 'screens-apps');
		r.texts.should.containEql('✓ Expected, 0 pixels outside the mask.');
		r.texts.should.containEql('✗ Declared expected, but 1 differing pixel lies outside its mask: (4, 27).');
		r.texts.should.containEql('Mask: 16 of the differing pixels inside it, 0 outside.');
		r.texts.should.containEql('The approved check that names it: ' + CHECK);
		r.texts.should.containEql('its mask: the lines added or removed, drawn alone, in orange (16 pixels)');
		run('D.screens', 'screens-verdict').doc.byId['screens-verdict'].textContent.should.equal('✗ Rule (a) fails the page: 1 of 2 pairs fail (outside).');
		var good = B.screensData(write(function (s) { s.splice(1, 1); }, [ [ 'same', P.maskDemo()[0].before, P.maskDemo()[0].before ] ]));
		B.applyExplanations([ good ], expect([ 'viewer:inside' ]), 'explain.json').should.eql([]);
		page(good)('D.screens', 'screens-verdict').doc.byId['screens-verdict'].textContent.should.equal('✓ Every pair compared passes: 1 differs as expected, with 0 pixels outside its mask, and rule (a) passes on the 1 others compared.');
	});

	it('shows the hand-made pair inside its mask passing and the one with an extra pixel failing, in the band --mask-demo adds', function () {
		var run = page(B.screensData(write()), { maskDemo: B.maskDemoData() });
		var texts = run('D.maskDemo', 'mask-pairs').texts;
		texts.should.containEql('✓ expected: 16 differ, 16 inside the mask of 16, 0 outside.');
		texts.should.containEql('✗ fails: 17 differ, 16 inside the mask of 16, 1 outside: (4, 27).');
		run('D.maskDemo', 'mask-words').doc.byId['mask-words'].textContent.should.match(/never drawn by hand/);
	});

	it('builds the page with --require-explained when every difference lies inside its mask, and refuses it, naming the pixel, with one outside', function () {
		this.timeout(20000);
		var head = cp.execFileSync('git', [ 'rev-parse', 'HEAD' ], { cwd: root, encoding: 'utf8' }).trim();
		var put = function (name, v) { fs.writeFileSync(path.join(dir, name), JSON.stringify(v)); return path.join(dir, name); };
		var data = put('data.json', { commit: { sha: head, short: head.slice(0, 7), branch: 'x', date: '2026-12-14' }, before: null, sameCommit: false, gate: null, docs: [] });
		var texts = put('texts.json', { title: 'x' });
		var build = function (screens, explain) {
			return cp.spawnSync(process.execPath, [ 'scripts/check-page/build.mjs', '--texts', texts, '--out', path.join(dir, 'page.html'), '--data', data, '--screens', screens, '--explain', put('explain.json', explain), '--require-explained', '--mask-demo' ], { cwd: root, encoding: 'utf8' });
		};
		var refused = build(write(), expect([ 'viewer:inside', 'viewer:outside' ]));
		refused.status.should.equal(1);
		refused.stderr.should.match(/refused \(--require-explained\):\nviewer:outside was declared expected, but 1 differing pixel lies outside its mask: \(4, 27\)/);
		fs.existsSync(path.join(dir, 'page.html')).should.be.false();
		var built = build(write(function (s) { s.splice(1, 1); }), expect([ 'viewer:inside' ]));
		built.stderr.should.not.match(/warning/);
		built.status.should.equal(0);
		fs.readFileSync(path.join(dir, 'page.html'), 'utf8').should.match(/An approved difference, inside its mask/);
	});

	// the real pictures of PR #409 (#302: the lines into a cone's tip and a sphere's poles), shot with their masks on
	// 2026-12-14 and cropped around their differences (test/fixtures/masks/409/screens.json says how)
	it("passes #409's four differing viewer pictures (the mug, the cup and the two bosses) as expected, every differing pixel inside its line mask", function () {
		var band = B.screensData(path.join(root, 'test/fixtures/masks/409/screens.json'));
		band.apps[0].samples.map(function (s) { return [ s.id, s.differing, s.mask.pixels, s.mask.inside, s.mask.outside ]; })
			.should.eql([ [ 'mug', 2, 2, 2, 0 ], [ 'boss1', 84, 84, 84, 0 ], [ 'boss2', 84, 84, 84, 0 ], [ 'cup', 1, 1, 1, 0 ] ]);
		// rule (a) alone fails all four (each added line is far more than 4 levels from the face under it)
		B.ruleFailures([ band ]).map(function (l) { return l.split(' ')[0]; }).should.eql([ 'viewer:mug', 'viewer:boss1', 'viewer:boss2', 'viewer:cup' ]);
		var all = {}; band.apps[0].samples.forEach(function (s) { all['viewer:' + s.id] = { cause: 'the seam into the pole is drawn', trace: 'PR #409', expected: { check: 'a line into a pole', mask: 'lines' } }; });
		B.applyExplanations([ band ], all, 'explain.json').should.eql([]);
		B.ruleFailures([ band ]).should.eql([]);
		band.apps[0].samples.every(function (s) { return s.expected.pass; }).should.be.true();
	});

	// the real pictures of PR #426 (#303: edge lines refined to the tolerance), its G2 boss: 1135 pixels differ, 1134 of them
	// inside the line mask, and one, 9 levels off, beside a line on the face; cropped to the 41-pixel square around it
	it("fails #426's G2 boss even when declared expected: one differing pixel, 9 levels off, lies outside its line mask, and is named", function () {
		var band = B.screensData(path.join(root, 'test/fixtures/masks/426/screens.json'));
		var s = band.apps[0].samples[0];
		[ s.id, s.differing, s.mask.pixels, s.mask.inside, s.mask.outside ].should.eql([ 'boss2', 29, 28, 28, 1 ]);
		s.mask.outsidePixels.should.eql([ { x: 20, y: 20, d: 9 } ]);
		B.applyExplanations([ band ], { 'viewer:boss2': { cause: 'the edge lines follow the edge', trace: 'PR #426', expected: { check: 'an edge line refined', mask: 'lines' } } }, 'explain.json').should.eql([]);
		B.ruleFailures([ band ]).should.eql([ 'viewer:boss2 was declared expected, but 1 differing pixel lies outside its mask: (20, 20)' ]);
	});

	it('links the pages published beside the check page, and shows any other link (another site, a script) as its text alone', function () {
		var html = B.page({ commit: { sha: 'b', short: 'b', branch: 'x', date: '2026-12-14' }, before: null, sameCommit: false, gate: null, docs: [] },
			{ title: 'x', links: [ { text: '#409 rebuilt', href: '409.html' }, { text: 'the masks', href: '426.html#screens-band' }, { text: 'away', href: 'https://example.com/a.html' }, { text: 'run', href: 'javascript:alert(1)//.html' } ] });
		var json = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
		var doc = fakeDocument(json);
		var main = html.match(/<script>[\s\S]*?<\/script>/g).filter(function (x) { return x.indexOf("$('finding')") >= 0; })[0].slice(8, -9);
		try { vm.runInNewContext(main, { document: doc, URL: URL, Blob: function () {}, setTimeout: setTimeout, console: console }); } catch (e) { /* the rest of the main script needs a real page; the links come first */ }
		var items = doc.byId.links.children.map(function (li) { return li.children[0]; });
		items.map(function (a) { return [ a.tagName, a.href || null, a.textContent ]; }).should.eql([ [ 'A', '409.html', '#409 rebuilt' ], [ 'A', '426.html#screens-band', 'the masks' ], [ 'SPAN', null, 'away' ], [ 'SPAN', null, 'run' ] ]);
		doc.byId.links.hidden.should.be.false();
	});

	it('refuses --mask with another kind, without --before, with --before-chrome, or for the editor, before starting any browser', async function () {
		var base = [ '--app', 'viewer', '--chrome', process.execPath, '--out', dir ];
		await S.run(base.concat([ '--before', root, '--mask', 'hand' ])).should.be.rejectedWith(/--mask hand: the masks are lines/);
		await S.run(base.concat([ '--mask', 'lines' ])).should.be.rejectedWith(/--mask shoots the masks of the pairs that differ: give it with --before/);
		await S.run(base.concat([ '--before', root, '--before-chrome', process.execPath, '--mask', 'lines' ])).should.be.rejectedWith(/without --time, --diagnose or --before-chrome/);
		await S.run([ '--app', 'editor,viewer', '--chrome', process.execPath, '--out', dir, '--before', root, '--mask', 'lines' ]).should.be.rejectedWith(/--mask lines works on the viewer only.*the editor draws lines as triangles/);
	});

	// the real browser: a page that draws with WebGL a red triangle in front (z = -0.5 in clip space), a green line across
	// it and beyond, and a blue line in front of the triangle; with its lines alone the triangle is not seen but still
	// hides the green line behind it, and both lines are drawn where nothing hides them
	it('draws the lines alone in Chrome: no triangle is seen, the triangle still hides the line behind it, and the lines in front and beside it are drawn @slow', async function () {
		this.timeout(60000);
		var html = '<!doctype html><body style="margin:0;background:#fff"><canvas id="c" width="64" height="64"></canvas><script>' +
			'const gl = document.getElementById("c").getContext("webgl", { antialias: false, preserveDrawingBuffer: true });' +
			'const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };' +
			'const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec3 p; void main(){ gl_Position = vec4(p, 1.0); }")); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, "precision mediump float; uniform vec3 c; void main(){ gl_FragColor = vec4(c, 1.0); }")); gl.linkProgram(pr); gl.useProgram(pr);' +
			'const loc = gl.getAttribLocation(pr, "p"), col = gl.getUniformLocation(pr, "c"); gl.enableVertexAttribArray(loc); gl.enable(gl.DEPTH_TEST);' +
			'gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);' +
			'const draw = (mode, pts, c) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0); gl.uniform3fv(col, c); gl.drawArrays(mode, 0, pts.length / 3); };' +
			'draw(gl.TRIANGLES, [ -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5 ], [ 1, 0, 0 ]);' +
			'draw(gl.LINES, [ -0.9, 0.01, 0.5, 0.9, 0.01, 0.5 ], [ 0, 1, 0 ]);' +
			'draw(gl.LINES, [ 0.01, -0.9, -0.9, 0.01, 0.9, -0.9 ], [ 0, 0, 1 ]);' +
			'document.title = "drawn";</script></body>';
		var file = path.join(dir, 'gl.html');
		fs.writeFileSync(file, html);
		var shotOf = async function (linesAlone) {
			var b = await S.launch(S.findChrome({ env: {} }).chrome);
			try {
				var targets = (await b.cdp.send('Target.getTargets')).targetInfos;
				var sessionId = (await b.cdp.send('Target.attachToTarget', { targetId: targets.filter(function (t) { return t.type === 'page'; })[0].targetId, flatten: true })).sessionId;
				var send = function (m, p) { return b.cdp.send(m, p, sessionId); };
				await send('Page.enable');
				await send('Page.addScriptToEvaluateOnNewDocument', { source: S.watcher({}, { linesAlone: linesAlone }) });
				await send('Page.navigate', { url: url.pathToFileURL(file).href });
				for (var k = 0; k < 100; k++) {
					var t = (await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true })).result.value;
					if (t === 'drawn') break;
					await new Promise(function (r) { setTimeout(r, 50); });
				}
				var shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 64, height: 64, scale: 1 } });
				return P.decode(Buffer.from(shot.data, 'base64'));
			} finally { await b.close(); }
		};
		var count = function (pic) {
			var n = { red: 0, green: 0, blue: 0, greenInside: 0 };
			for (var y = 0; y < 64; y++) for (var x = 0; x < 64; x++) {
				var i = (y * 64 + x) * 4, r = pic.rgba[i], g = pic.rgba[i + 1], bl = pic.rgba[i + 2];
				if (r > 200 && g < 60 && bl < 60) n.red++;
				if (g > 200 && r < 60 && bl < 60) { n.green++; if (x > 17 && x < 47) n.greenInside++; }
				if (bl > 200 && r < 60 && g < 60) n.blue++;
			}
			return n;
		};
		var full = count(await shotOf(false)), alone = count(await shotOf(true));
		// as drawn: the triangle's 32 by 32 square, the green line beside it only, the blue line all across
		full.red.should.be.above(900);
		full.greenInside.should.equal(0);
		full.green.should.be.above(20);
		full.blue.should.be.above(50);
		// lines alone: no red at all, the green line still hidden where the triangle is, both lines drawn as before
		alone.red.should.equal(0);
		alone.greenInside.should.equal(0);
		alone.green.should.equal(full.green);
		alone.blue.should.equal(full.blue);
	});
});

describe('the playground\'s pictures (#195)', function () {
	var S;
	before(async function () { S = await mod('screens.mjs'); });
	var st = function (posted, replies) { return { posted: posted, replies: replies, errors: [] }; };

	it('is ready only on the final build of the model asked, and says why a final build failed', function () {
		S.playgroundReady(st([], []), 'knot').ready.should.be.false();
		var coarse = st([ { id: 1, model: 'knot', fine: false } ], [ { type: 'catalog' }, { id: 1, model: 'knot', fine: false, ok: true } ]);
		S.playgroundReady(coarse, 'knot').ready.should.be.false(); // the preview is followed by the final build
		var fine = st([ { id: 1, model: 'knot', fine: false }, { id: 2, model: 'knot', fine: true } ], [ { id: 1, model: 'knot', fine: false, ok: true }, { id: 2, model: 'knot', fine: true, ok: true } ]);
		S.playgroundReady(fine, 'knot').should.eql({ ready: true });
		S.playgroundReady(fine, 'ring').error.should.equal('the playground asked for knot, not ring');
		var bad = st([ { id: 3, model: 'mug', fine: true } ], [ { id: 3, model: 'mug', fine: true, ok: false, message: 'no solid' } ]);
		S.playgroundReady(bad, 'mug').error.should.equal('the playground could not build it: no solid');
		// a STEP request carries a type and an id of its own: it is not a build
		S.playgroundReady(st([ { id: 2, model: 'knot', fine: true }, { type: 'step', id: 3 } ], [ { id: 2, model: 'knot', fine: true, ok: true } ]), 'knot').ready.should.be.true();
	});

	it('lists each model in the free mode, then the vessel made on each machine, from a hand-made source', function () {
		var src = 'const MODELS : Record<ModelId, X> = {\n    vessel : {\n        name : "Vessel",\n        sliders : [ { key : "h" } ]\n    },\n    knot : {\n        name : "Knot pipe",\n    }\n};\n' +
			'const MACHINES : [string, string][] = [\n    ["fdm", "FDM printer"], ["cnc", "3-axis CNC"]];\n';
		S.playgroundSamples(src).should.eql([
			{ id: 'vessel', title: 'Vessel', model: 'vessel', machine: null },
			{ id: 'knot', title: 'Knot pipe', model: 'knot', machine: null },
			{ id: 'vessel-fdm', title: 'Vessel, made: FDM printer', model: 'vessel', machine: 'fdm' },
			{ id: 'vessel-cnc', title: 'Vessel, made: 3-axis CNC', model: 'vessel', machine: 'cnc' } ]);
		(function () { S.playgroundSamples('const X = 1;'); }).should.throw(/MODELS or MACHINES list was not found/);
	});
});

describe('one build pictured against itself must give the same pixels (#169)', function () {
	var S;
	before(async function () { S = await mod('screens.mjs'); });
	var rec = function (before, after, samples) { return { before: { commit: { sha: before } }, after: { commit: { sha: after } }, apps: [ { app: 'viewer', samples: samples } ] }; };

	it('names every pair of one build that differs, is missing on one side or differs in size, and says nothing of two builds', function () {
		var samples = [ { id: 'a', title: 'A', differing: 0 }, { id: 'b', title: 'B', differing: 3 }, { id: 'c', title: 'C', missing: 'before' }, { id: 'd', title: 'D', differing: 4096, sizes: '64 by 64 before, 32 by 32 after' }, { id: 'e', title: 'E', refused: 'after: timed out' } ];
		S.sameBuildDiffers(rec('x', 'x', samples)).should.eql([ 'viewer "B": 3 pixels differ', 'viewer "C": not in the before side', 'viewer "D": 64 by 64 before, 32 by 32 after' ]);
		S.sameBuildDiffers(rec('x', 'y', samples)).should.eql([]);
		S.sameBuildDiffers(rec('x', 'x', [ samples[0] ])).should.eql([]);
	});
});

describe('the pixel rule (a): its known limit, stated as it stands (#195)', function () {
	var P;
	before(async function () { P = await mod('png.mjs'); });

	it('passes a scattered 4-level difference over a face of 1-pixel stripes, since every pixel there is an edge and no 2 by 2 square differs fully', function () {
		var n = 64, a = new Uint8Array(n * n * 4), b;
		for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) { var v = x % 2 === 0 ? 100 : 140, q = (y * n + x) * 4; a[q] = a[q + 1] = a[q + 2] = v; a[q + 3] = 255; }
		b = Uint8Array.from(a);
		for (y = 0; y < n; y++) for (x = 0; x < n; x++) if ((x + y) % 2 === 0) { q = (y * n + x) * 4; b[q] += 4; b[q + 1] += 4; b[q + 2] += 4; }
		var r = P.compareRule({ width: n, height: n, rgba: a }, { width: n, height: n, rgba: b });
		[ r.differing, r.over, r.offEdge, r.wide, r.pass ].should.eql([ 2048, 0, 0, 0, true ]);
	});
});

describe('the browser of the pictures: Chrome Headless Shell, never the Chrome app unless named (#317)', function () {
	var S, P, dir;
	var fs = require('fs'), os = require('os'), cp = require('child_process');
	before(async function () { S = await mod('screens.mjs'); P = await mod('png.mjs'); });
	beforeEach(function () { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-shell-')); });
	afterEach(function () { fs.rmSync(dir, { recursive: true, force: true }); });

	// a stand-in shell at `<folder>/<inner>/<name>`, as Puppeteer and Playwright unpack it
	var shell = function (folder, inner, name) {
		var p = path.join(folder, inner || 'chrome-headless-shell-mac-arm64');
		fs.mkdirSync(p, { recursive: true });
		p = path.join(p, name || 'chrome-headless-shell');
		fs.writeFileSync(p, '#!/bin/sh\n', { mode: 0o755 });
		return p;
	};
	var mac = { env: {}, platform: 'darwin', arch: 'arm64' };
	var at = function (home, extra) { return S.findChrome(Object.assign({ home: home }, mac, extra || {})); };

	it('chooses the newest shell of this platform in a fake Puppeteer cache, by version number, skipping a folder with no executable', function () {
		var pup = path.join(dir, '.cache', 'puppeteer', 'chrome-headless-shell');
		shell(path.join(pup, 'mac_arm-131.0.6778.204'));
		shell(path.join(pup, 'mac_arm-159.0.8154.59'));
		var newest = shell(path.join(pup, 'mac_arm-159.0.8154.100'));
		fs.mkdirSync(path.join(pup, 'mac_arm-160.0.0.0', 'chrome-headless-shell-mac-arm64'), { recursive: true });
		shell(path.join(pup, 'mac-200.0.0.0'), 'chrome-headless-shell-mac-x64');
		shell(path.join(pup, 'linux-300.0.0.0'), 'chrome-headless-shell-linux64');
		at(dir).should.eql({ chrome: newest, from: 'puppeteer' });
		// an Intel Mac takes the `mac-` folder, a Linux machine the `linux-` one
		at(dir, { arch: 'x64' }).chrome.should.equal(path.join(pup, 'mac-200.0.0.0', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'));
		at(dir, { platform: 'linux', arch: 'x64' }).chrome.should.equal(path.join(pup, 'linux-300.0.0.0', 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
	});

	it('resolves in order: CHROME first, then Puppeteer\'s cache, then Playwright\'s newest build', function () {
		var pw = path.join(dir, 'Library', 'Caches', 'ms-playwright');
		shell(path.join(pw, 'chromium_headless_shell-999'));
		var pwNewest = shell(path.join(pw, 'chromium_headless_shell-1248'));
		shell(path.join(pw, 'chromium-1300'), 'chrome-mac-arm64', 'chrome-headless-shell');
		at(dir).should.eql({ chrome: pwNewest, from: 'playwright' });
		var pup = shell(path.join(dir, '.cache', 'puppeteer', 'chrome-headless-shell', 'mac_arm-159.0.8154.59'));
		at(dir).should.eql({ chrome: pup, from: 'puppeteer' });
		at(dir, { env: { CHROME: '/some/browser' } }).should.eql({ chrome: '/some/browser', from: 'CHROME' });
	});

	it('refuses with none found, naming both caches and the install command, and never falls back to the Chrome app', function () {
		var e = null;
		try { at(dir); } catch (x) { e = x; }
		should(e).not.be.null();
		e.message.should.containEql('no Chrome Headless Shell found');
		e.message.should.containEql(path.join(dir, '.cache', 'puppeteer', 'chrome-headless-shell'));
		e.message.should.containEql(path.join(dir, 'Library', 'Caches', 'ms-playwright'));
		e.message.should.containEql('`npx @puppeteer/browsers install chrome-headless-shell@stable --path ~/.cache/puppeteer`');
		e.message.should.containEql('--chrome <path> or CHROME');
		should(S.DEFAULT_CHROME).be.undefined();
	});

	it('refuses the command itself, before starting any browser, on a machine with no shell and no CHROME', function () {
		this.timeout(30000);
		var env = Object.assign({}, process.env, { HOME: dir });
		delete env.CHROME;
		var r = cp.spawnSync(process.execPath, [ path.join(root, 'scripts/check-page/screens.mjs'), '--app', 'viewer', '--root', root, '--out', path.join(dir, 'out') ], { env: env, encoding: 'utf8', timeout: 20000 });
		r.status.should.equal(1);
		r.stderr.should.containEql('refused: no Chrome Headless Shell found');
		r.stderr.should.containEql('npx @puppeteer/browsers install chrome-headless-shell@stable --path ~/.cache/puppeteer');
		fs.existsSync(path.join(dir, 'out')).should.be.false();
	});

	it('names the executable beside the version a record keeps, so a page tells the shell from the app', function () {
		S.browserLabel('HeadlessChrome/159.0.8154.59', '/x/chrome-headless-shell-mac-arm64/chrome-headless-shell').should.equal('HeadlessChrome/159.0.8154.59 (Chrome Headless Shell)');
		S.browserLabel('Chrome/159.0.8154.58', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome').should.equal('Chrome/159.0.8154.58 (the Google Chrome app)');
		S.browserLabel('HeadlessChrome/150.0.1.2', '/opt/chromium/headless_shell').should.equal('HeadlessChrome/150.0.1.2 (Chrome Headless Shell)');
	});

	it('lets --chrome win over CHROME and the caches, and names a missing --chrome or --before-chrome path', async function () {
		var env = Object.assign({}, process.env, { HOME: dir, CHROME: path.join(dir, 'from-variable') });
		var r = cp.spawnSync(process.execPath, [ path.join(root, 'scripts/check-page/screens.mjs'), '--app', 'viewer', '--root', root, '--chrome', path.join(dir, 'from-option'), '--out', path.join(dir, 'out') ], { env: env, encoding: 'utf8', timeout: 20000 });
		r.status.should.equal(1);
		r.stderr.should.containEql('no browser at ' + path.join(dir, 'from-option') + ': give --chrome <path> or set CHROME');
		var real = shell(path.join(dir, 'b'));
		await S.run([ '--app', 'viewer', '--root', root, '--chrome', real, '--before', root, '--before-chrome', path.join(dir, 'gone'), '--out', path.join(dir, 'out') ]).should.be.rejectedWith('no browser at ' + path.join(dir, 'gone') + ': give --before-chrome <path> an existing browser');
	});

	it('takes --before-chrome only with --before, and not with --time', async function () {
		var base = [ '--app', 'viewer', '--root', root, '--out', dir, '--before-chrome', '/x/chrome' ];
		await S.run(base).should.be.rejectedWith(/--before-chrome shoots the before side of the pictures in another browser: give it with --before <root>/);
		await S.run(base.concat([ '--before', root, '--time', '8', '--scene-times', 'x.json' ])).should.be.rejectedWith(/without --time or --diagnose/);
	});

	// the viewer's labels are set in "Inter, sans-serif" and the web font is blocked: the shell's own sans-serif is Arial,
	// the Chrome app's on macOS Helvetica, which made every viewer picture differ by hundreds of pixels (#317)
	it('draws the viewer\'s labels in the font the Chrome app uses for sans-serif on macOS (Helvetica), with the shell found @slow', async function () {
		this.timeout(120000);
		if (S.staleApp('viewer', root) !== null) cp.execFileSync(process.execPath, [ path.join(root, 'viewer', 'build.mjs') ], { cwd: root, stdio: 'ignore' });
		var shot = (await S.shotsOf('viewer', root))[0];
		var o = await S.openApp('viewer', shot, { chrome: S.findChrome({ env: {} }).chrome });
		try {
			// two animation frames first, as a shot waits (`shoot`): the app's last status is written as its reply arrives,
			// and a label not yet laid out has no platform font, so under load the font read empty (#465)
			await o.value('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
			(await o.value('document.querySelector("#status").innerText')).should.not.match(/^\s*$|Building|Loading/);
			await o.send('DOM.enable'); await o.send('CSS.enable');
			var doc = await o.send('DOM.getDocument');
			var fonts = {};
			for (var sel of [ '#status', '#stage button' ]) {
				var n = await o.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: sel });
				fonts[sel] = (await o.send('CSS.getPlatformFontsForNode', { nodeId: n.nodeId })).fonts.map(function (f) { return f.familyName; });
			}
			o.product.should.match(/\(Chrome Headless Shell\)$/);
			if (process.platform === 'darwin') fonts.should.eql({ '#status': [ 'Helvetica' ], '#stage button': [ 'Helvetica' ] });
			else fonts['#status'].length.should.be.above(0);
		} finally { await o.b.close(); }
	});

	// the real browser: one editor sample and one viewer example, shot by the command with no CHROME, through the shell
	// found in this machine's cache (installed with SHELL_INSTALL); the apps are built first when older than their sources
	it('shoots one editor sample and one viewer example with the shell found, each a picture with a drawn shape, not a blank view @slow', function () {
		this.timeout(240000);
		[ 'editor', 'viewer' ].forEach(function (app) {
			if (S.staleApp(app, root) !== null) cp.execFileSync(process.execPath, [ path.join(root, app, 'build.mjs') ], { cwd: root, stdio: 'ignore' });
		});
		var env = Object.assign({}, process.env);
		delete env.CHROME;
		var r = cp.spawnSync(process.execPath, [ path.join(root, 'scripts/check-page/screens.mjs'), '--app', 'editor,viewer', '--root', root, '--only', 'first', '--out', dir ], { env: env, encoding: 'utf8', timeout: 220000 });
		if (r.status !== 0) throw new Error('screens.mjs failed: ' + r.stderr);
		var out = JSON.parse(r.stdout);
		out.chrome.should.equal(S.findChrome({ env: {} }).chrome);
		out.results.map(function (x) { return x.app; }).should.eql([ 'editor', 'viewer' ]);
		out.results.forEach(function (x) {
			x.chrome.should.match(/^HeadlessChrome\/\d+\.\d+\.\d+\.\d+ \(Chrome Headless Shell\)$/);
			var pic = P.decode(fs.readFileSync(path.join(dir, x.app, x.id + '.png')));
			[ pic.width, pic.height ].should.eql([ x.width, x.height ]);
			pic.width.should.be.above(100);
			// the background, the grid and the labels are grey; what WebGL draws of the model is coloured (the editor's blue
			// vase, the viewer's orange control polygon and blue points). A drawn shape: at least 0.2% of the pixels coloured
			// (channels more than 24 apart; the vase has 17%, the exact circle 0.42%), and many colours, not a flat view
			var colours = new Set(), coloured = 0, c = pic.rgba;
			for (var i = 0; i < c.length; i += 4) {
				colours.add((c[i] << 16) | (c[i + 1] << 8) | c[i + 2]);
				if (Math.max(c[i], c[i + 1], c[i + 2]) - Math.min(c[i], c[i + 1], c[i + 2]) > 24) coloured++;
			}
			colours.size.should.be.above(50);
			(coloured / (pic.width * pic.height)).should.be.above(0.002);
		});
	});
});
