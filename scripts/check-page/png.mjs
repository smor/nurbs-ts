// PNG decoding, encoding and an exact pixel difference, with no package (#194, D-02 and D-03): the pictures of the apps
// that screens.mjs takes are compared here, pixel by pixel, with no tolerance.
//
// The format is the W3C's: "Portable Network Graphics (PNG) Specification (Second Edition)", W3C Recommendation, 2003
// (ISO/IEC 15948:2003), https://www.w3.org/TR/PNG/. Only what headless Chrome writes is read: 8-bit truecolour (colour
// type 2, RGB) and truecolour with alpha (colour type 6, RGBA), not interlaced, with any of the five filter types of
// section 9.2 on any scanline. Any other kind is refused with a message naming what it is.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([ 137, 80, 78, 71, 13, 10, 26, 10 ]);

/** The Paeth predictor (PNG specification, section 9.4). */
function paeth(a, b, c) {
	const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
	return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * A PNG file's pixels: `{ width, height, rgba }`, `rgba` four bytes per pixel, rows top to bottom (an RGB file gets alpha
 * 255). Refuses a file that is not a PNG, a bad chunk CRC, a kind other than 8-bit RGB or RGBA, interlacing, an unknown
 * filter type and image data of the wrong length, each with a message.
 * @param bytes the file's bytes (a Buffer or a Uint8Array)
 */
export function decode(bytes) {
	const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG file: the signature is missing');
	let at = 8, header = null;
	const data = [];
	for (;;) {
		if (at + 12 > buf.length) throw new Error('the PNG file ends before its IEND chunk');
		const length = buf.readUInt32BE(at), type = buf.toString('latin1', at + 4, at + 8);
		if (at + 12 + length > buf.length) throw new Error(`the PNG chunk ${type} runs past the end of the file`);
		const body = buf.subarray(at + 8, at + 8 + length);
		if (crc32(buf.subarray(at + 4, at + 8 + length)) !== buf.readUInt32BE(at + 8 + length)) throw new Error(`the PNG chunk ${type} has a bad CRC`);
		at += 12 + length;
		if (type === 'IHDR') {
			header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], colour: body[9], compression: body[10], filter: body[11], interlace: body[12] };
		} else if (type === 'IDAT') data.push(body);
		else if (type === 'IEND') break;
	}
	if (header === null) throw new Error('the PNG file has no IHDR chunk');
	const { width, height, depth, colour, compression, filter, interlace } = header;
	if (depth !== 8 || (colour !== 2 && colour !== 6)) throw new Error(`unsupported PNG: bit depth ${depth}, colour type ${colour} (only 8-bit RGB, type 2, and RGBA, type 6, are read)`);
	if (compression !== 0 || filter !== 0) throw new Error(`unsupported PNG: compression method ${compression}, filter method ${filter}`);
	if (interlace !== 0) throw new Error('unsupported PNG: interlaced (Adam7)');
	const bpp = colour === 6 ? 4 : 3, stride = width * bpp;
	const raw = inflateSync(Buffer.concat(data));
	if (raw.length !== height * (stride + 1)) throw new Error(`the PNG image data holds ${raw.length} bytes, not the ${height * (stride + 1)} of ${width} by ${height} pixels`);
	// unfilter in place, scanline by scanline (section 9.2): each byte is predicted from the byte bpp before it (a), the
	// byte above (b) and the byte above and bpp before (c), all already unfiltered
	const lines = Buffer.alloc(height * stride);
	for (let y = 0; y < height; y++) {
		const type = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
		if (type > 4) throw new Error(`the PNG scanline ${y} has the unknown filter type ${type}`);
		for (let i = 0; i < stride; i++) {
			const a = i >= bpp ? lines[row + i - bpp] : 0, b = y > 0 ? lines[up + i] : 0, c = y > 0 && i >= bpp ? lines[up + i - bpp] : 0;
			const pred = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >>> 1 : paeth(a, b, c);
			lines[row + i] = (raw[src + i] + pred) & 0xff;
		}
	}
	if (bpp === 4) return { width, height, rgba: new Uint8Array(lines.buffer, lines.byteOffset, lines.length) };
	const rgba = new Uint8Array(width * height * 4);
	for (let p = 0, q = 0; p < lines.length; p += 3, q += 4) { rgba[q] = lines[p]; rgba[q + 1] = lines[p + 1]; rgba[q + 2] = lines[p + 2]; rgba[q + 3] = 255; }
	return { width, height, rgba };
}

/** One PNG chunk: its length, type, body and the CRC-32 of the type and body (section 5.3). */
function chunk(type, body) {
	const out = Buffer.alloc(12 + body.length);
	out.writeUInt32BE(body.length, 0);
	out.write(type, 4, 'latin1');
	body.copy(out, 8);
	out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
	return out;
}

/**
 * An 8-bit RGBA PNG file of the pixels, every scanline with filter type 0 (None).
 * @param image `{ width, height, rgba }`, four bytes per pixel
 */
export function encode({ width, height, rgba }) {
	if (rgba.length !== width * height * 4) throw new Error(`${rgba.length} bytes are not the RGBA pixels of ${width} by ${height}`);
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
	header[8] = 8; header[9] = 6; // bit depth 8, colour type 6 (RGBA); compression, filter and interlace 0
	const raw = Buffer.alloc(height * (width * 4 + 1));
	for (let y = 0; y < height; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
	return Buffer.concat([ SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)) ]);
}

/**
 * How two pictures of the same size differ: `count`, the number of pixels whose RGBA differ in any channel (no
 * tolerance: one bit is a difference), and `image`, the second picture faded to a quarter of its contrast on white with
 * every differing pixel in red. Refuses pictures of different sizes.
 */
export function diff(a, b) {
	if (a.width !== b.width || a.height !== b.height) throw new Error(`the pictures differ in size: ${a.width} by ${a.height} and ${b.width} by ${b.height}`);
	const rgba = new Uint8Array(a.rgba.length);
	let count = 0;
	for (let i = 0; i < rgba.length; i += 4) {
		const same = a.rgba[i] === b.rgba[i] && a.rgba[i + 1] === b.rgba[i + 1] && a.rgba[i + 2] === b.rgba[i + 2] && a.rgba[i + 3] === b.rgba[i + 3];
		if (same) {
			for (let k = 0; k < 3; k++) rgba[i + k] = 191 + (b.rgba[i + k] >> 2);
		} else {
			count++;
			rgba[i] = 220; rgba[i + 1] = 0; rgba[i + 2] = 0;
		}
		rgba[i + 3] = 255;
	}
	return { count, image: { width: a.width, height: a.height, rgba } };
}

/**
 * The largest channel difference, in levels of 255, that a pixel may have: the owner's rule (a),
 * issuecomment-7679926338 on #195. A pixel whose difference is above it always fails. Fixed in #195's first pull request,
 * before any picture of the drawing adapter exists; a later change to it is the owner's to make.
 */
export const LEVELS = 4;

/**
 * The smallest channel step, in levels of 255, between a pixel and one of its 8 neighbours that makes it an edge pixel
 * (in the picture before or in the picture after). A silhouette or a crease drawn on a face is a step of tens of levels;
 * a shaded face changes by a few levels from one pixel to the next. Chosen in #195's first pull request (03-01, PD-2),
 * before any picture of the drawing adapter exists, and fixed there.
 */
export const EDGE_STEP = 24;

/** The radius, in pixels, of the red ring drawn around each failing pixel in the rule's picture. */
const RING = 6;

/**
 * The owner's pixel rule (a) on #195 (issuecomment-7679926338), computed: "at most 4 levels out of 255, and only on
 * 1-pixel edges; with the same renderer, the target is 0 pixels". For each pixel, `d` is the largest absolute difference
 * over its four channels (R, G, B, A). A pixel with `d` above 0 differs; it fails when any of these holds:
 * - `d` is above `LEVELS` (`over`);
 * - it is not an edge pixel (`offEdge`): an edge pixel is one whose largest channel step to any of its 8 neighbours is at
 *   least `EDGE_STEP`, in the picture before or in the picture after;
 * - it is one of the four pixels of a 2 by 2 square of differing pixels (`wide`): a line one pixel wide, straight,
 *   diagonal or stepped, holds no such square, so a difference wider than a 1-pixel edge is caught.
 * A differing pixel that fails none of them is `faint`. The verdict is strict: the pair passes only when `over`,
 * `offEdge` and `wide` are all 0 (`failing` counts the pixels that fail, once each). Passing is not the aim: the target
 * is 0 differing pixels (`differing`, D-31), and a pair that differs at all carries a written cause on the check page.
 *
 * Returns `{ differing, over, offEdge, wide, faint, pass, failing, pixels, image }`: `pixels` lists every differing pixel
 * as `{ x, y, d, edge, wide }`; `image` is the after picture faded to a quarter of its contrast on white (as `diff`
 * fades it), each faint pixel in blue and each failing pixel in red with a red ring of radius 6 pixels around it.
 * Refuses pictures of different sizes.
 */
export function compareRule(before, after) {
	if (before.width !== after.width || before.height !== after.height) throw new Error(`the pictures differ in size: ${before.width} by ${before.height} and ${after.width} by ${after.height}`);
	const { width: w, height: h } = after, A = before.rgba, B = after.rgba;
	const d = new Uint8Array(w * h);
	for (let p = 0; p < w * h; p++) {
		let m = 0;
		for (let k = 0; k < 4; k++) m = Math.max(m, Math.abs(A[p * 4 + k] - B[p * 4 + k]));
		d[p] = m;
	}
	const step = (P, p, q) => Math.max(Math.abs(P[p * 4] - P[q * 4]), Math.abs(P[p * 4 + 1] - P[q * 4 + 1]), Math.abs(P[p * 4 + 2] - P[q * 4 + 2]), Math.abs(P[p * 4 + 3] - P[q * 4 + 3]));
	const edgeAt = (x, y) => {
		const p = y * w + x;
		for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
			const nx = x + dx, ny = y + dy;
			if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
			const q = ny * w + nx;
			if (step(A, p, q) >= EDGE_STEP || step(B, p, q) >= EDGE_STEP) return true;
		}
		return false;
	};
	const wide = new Uint8Array(w * h);
	for (let y = 0; y + 1 < h; y++) for (let x = 0; x + 1 < w; x++) {
		const p = y * w + x;
		if (d[p] > 0 && d[p + 1] > 0 && d[p + w] > 0 && d[p + w + 1] > 0) wide[p] = wide[p + 1] = wide[p + w] = wide[p + w + 1] = 1;
	}
	const pixels = [], fail = [];
	let over = 0, offEdge = 0, wideCount = 0, faint = 0;
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
		const p = y * w + x;
		if (d[p] === 0) continue;
		const edge = edgeAt(x, y), isWide = wide[p] === 1;
		pixels.push({ x, y, d: d[p], edge, wide: isWide });
		if (d[p] > LEVELS) over++;
		if (!edge) offEdge++;
		if (isWide) wideCount++;
		if (d[p] > LEVELS || !edge || isWide) fail.push(p); else faint++;
	}
	const rgba = new Uint8Array(w * h * 4);
	for (let p = 0; p < w * h; p++) {
		for (let k = 0; k < 3; k++) rgba[p * 4 + k] = 191 + (B[p * 4 + k] >> 2);
		rgba[p * 4 + 3] = 255;
	}
	const paint = (p, r, g, b) => { rgba[p * 4] = r; rgba[p * 4 + 1] = g; rgba[p * 4 + 2] = b; };
	for (const px of pixels) paint(px.y * w + px.x, 0, 90, 220);
	for (const p of fail) {
		const cx = p % w, cy = (p - cx) / w;
		for (let y = Math.max(0, cy - RING - 1); y <= Math.min(h - 1, cy + RING + 1); y++) for (let x = Math.max(0, cx - RING - 1); x <= Math.min(w - 1, cx + RING + 1); x++) {
			const r = Math.hypot(x - cx, y - cy);
			if (r >= RING - 0.5 && r < RING + 0.5) paint(y * w + x, 220, 0, 0);
		}
	}
	for (const p of fail) paint(p, 220, 0, 0);
	return { differing: pixels.length, over, offEdge, wide: wideCount, faint, pass: fail.length === 0, failing: fail.length, pixels, image: { width: w, height: h, rgba } };
}

/**
 * The four hand-made pairs that show rule (a) at work, shared by the tests and the check page: 32 by 32 pictures of a
 * mid-grey square (level 128, from pixel 8 to pixel 23 in both directions) on white. Each pair is `{ id, title, before,
 * after }`:
 * 1. `edge`: the square's right silhouette (column 23) 2 levels lighter, on that column only;
 * 2. `band`: a band 2 pixels wide (columns 14 and 15, rows 10 to 21) 3 levels lighter, inside the square;
 * 3. `over`: one pixel inside the square (16, 16) 5 levels lighter;
 * 4. `patch`: a 4 by 4 patch (columns and rows 11 to 14) 1 level lighter, inside the square.
 */
export function ruleDemo() {
	const N = 32;
	const square = () => {
		const rgba = new Uint8Array(N * N * 4).fill(255);
		for (let y = 8; y <= 23; y++) for (let x = 8; x <= 23; x++) rgba.fill(128, (y * N + x) * 4, (y * N + x) * 4 + 3);
		return { width: N, height: N, rgba };
	};
	const changed = (cells, by) => {
		const pic = square();
		for (const [ x, y ] of cells) pic.rgba.fill(128 + by, (y * N + x) * 4, (y * N + x) * 4 + 3);
		return pic;
	};
	const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
	return [
		{ id: 'edge', title: 'A faint 1-pixel edge difference', before: square(), after: changed(range(8, 23).map(y => [ 23, y ]), 2) },
		{ id: 'band', title: 'A difference 2 pixels wide', before: square(), after: changed(range(10, 21).flatMap(y => [ [ 14, y ], [ 15, y ] ]), 3) },
		{ id: 'over', title: 'One pixel 5 levels off', before: square(), after: changed([ [ 16, 16 ] ], 5) },
		{ id: 'patch', title: 'A faint patch inside a face', before: square(), after: changed(range(11, 14).flatMap(y => range(11, 14).map(x => [ x, y ])), 1) },
	];
}

/**
 * The mask of an approved difference (#413): the pixels a change may alter, computed from the change itself. `before` and
 * `after` are the same view of each build drawn with its lines alone (screens.mjs `--mask lines`: every triangle drawn
 * into the depth buffer only, so the faces still hide what lies behind them, and every WebGL line and point drawn as usual).
 * The mask is every pixel where those two pictures differ in any channel: the lines the change added, removed or moved.
 * Returns `{ pixels, mask }`: the count and a byte per pixel, 1 inside the mask. Refuses pictures of different sizes.
 */
export function maskOf(before, after) {
	if (before.width !== after.width || before.height !== after.height) throw new Error(`the lines pictures differ in size: ${before.width} by ${before.height} and ${after.width} by ${after.height}`);
	const n = after.width * after.height, mask = new Uint8Array(n), A = before.rgba, B = after.rgba;
	let pixels = 0;
	for (let p = 0; p < n; p++) {
		const i = p * 4;
		if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2] || A[i + 3] !== B[i + 3]) { mask[p] = 1; pixels++; }
	}
	return { pixels, mask };
}

/** The colour of the mask in its picture (orange), and of a differing pixel outside it (red, circled as rule (a) circles). */
export const MASK_RGB = [ 245, 130, 0 ];

/**
 * A pair's differing pixels against a mask (#413): `inside` counts those in the mask, `outside` those not in it, listed
 * as `{ x, y, d }` in `outsidePixels` (row by row; `d` the largest channel difference). The mask never judges a pixel
 * outside it: one such pixel, of whatever level, fails an expected difference. `image` is the mask drawn alone, in
 * orange on white, each differing pixel outside it in red with a red ring of radius 6 pixels around it (the ring is not
 * drawn over the mask).
 * Refuses pictures, or a mask, of different sizes.
 */
export function maskCompare(before, after, mask) {
	if (before.width !== after.width || before.height !== after.height) throw new Error(`the pictures differ in size: ${before.width} by ${before.height} and ${after.width} by ${after.height}`);
	const { width: w, height: h } = after, A = before.rgba, B = after.rgba;
	if (mask.length !== w * h) throw new Error(`the mask has ${mask.length} pixels, the pictures ${w * h}`);
	const rgba = new Uint8Array(w * h * 4).fill(255), outsidePixels = [];
	let differing = 0, inside = 0;
	for (let p = 0; p < w * h; p++) {
		if (mask[p] === 1) rgba.set(MASK_RGB, p * 4);
		let d = 0;
		for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(A[p * 4 + k] - B[p * 4 + k]));
		if (d === 0) continue;
		differing++;
		if (mask[p] === 1) inside++;
		else outsidePixels.push({ x: p % w, y: Math.floor(p / w), d });
	}
	const paint = (x, y) => rgba.set([ 220, 0, 0 ], (y * w + x) * 4);
	// the rings pass around the mask, so that it stays whole in the picture
	for (const { x: cx, y: cy } of outsidePixels) {
		for (let y = Math.max(0, cy - RING - 1); y <= Math.min(h - 1, cy + RING + 1); y++) for (let x = Math.max(0, cx - RING - 1); x <= Math.min(w - 1, cx + RING + 1); x++) {
			const r = Math.hypot(x - cx, y - cy);
			if (r >= RING - 0.5 && r < RING + 0.5 && mask[y * w + x] === 0) paint(x, y);
		}
	}
	for (const { x, y } of outsidePixels) paint(x, y);
	return { differing, inside, outside: outsidePixels.length, outsidePixels, image: { width: w, height: h, rgba } };
}

/**
 * The two hand-made pairs that show a mask at work (#413), shared by the tests and the check page: 32 by 32 pictures of
 * the grey square of `ruleDemo` on white, to which the change adds a dark line, the diagonal from (8, 23) to (23, 8).
 * Each pair is `{ id, title, before, after, linesBefore, linesAfter }`: the lines-alone pictures are white, with the line
 * in `linesAfter` only, so the mask is the line's 16 pixels.
 * 1. `inside`: the after picture differs from the before one by the line alone: every differing pixel is in the mask;
 * 2. `outside`: the same, and one more pixel, (4, 27) on the white, 1 level darker: one differing pixel outside the mask.
 */
export function maskDemo() {
	const N = 32, line = Array.from({ length: 16 }, (_, i) => [ 8 + i, 23 - i ]);
	const blank = () => ({ width: N, height: N, rgba: new Uint8Array(N * N * 4).fill(255) });
	const square = () => {
		const pic = blank();
		for (let y = 8; y <= 23; y++) for (let x = 8; x <= 23; x++) pic.rgba.fill(128, (y * N + x) * 4, (y * N + x) * 4 + 3);
		return pic;
	};
	const drawn = (pic, cells, level) => { for (const [ x, y ] of cells) pic.rgba.fill(level, (y * N + x) * 4, (y * N + x) * 4 + 3); return pic; };
	return [
		{ id: 'inside', title: 'An added line, every difference inside its mask', before: square(), after: drawn(square(), line, 30), linesBefore: blank(), linesAfter: drawn(blank(), line, 30) },
		{ id: 'outside', title: 'The same, and one pixel outside the mask', before: square(), after: drawn(drawn(square(), line, 30), [ [ 4, 27 ] ], 254), linesBefore: blank(), linesAfter: drawn(blank(), line, 30) },
	];
}
