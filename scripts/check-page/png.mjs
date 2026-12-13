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
