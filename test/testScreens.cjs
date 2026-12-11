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

	it('takes a sample by title, by id, or the first, and refuses a name that matches none', function () {
		var list = [ { id: 'a-vase', title: 'A vase' }, { id: 'b', title: 'Bee' } ];
		S.pick(list, null).should.have.length(2);
		S.pick(list, 'first').should.eql([ list[0] ]);
		S.pick(list, 'a vase').should.eql([ list[0] ]);
		S.pick(list, 'B').should.eql([ list[1] ]);
		(function () { S.pick(list, 'cup'); }).should.throw(/no sample "cup": the samples are "A vase" \(a-vase\), "Bee" \(b\)/);
	});
});
