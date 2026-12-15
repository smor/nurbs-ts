var should = require('should');
var lib = require('../dist/index.js');
var Fdlibm = lib.Fdlibm;

// Fdlibm.hypot2 and Fdlibm.hypot take a fast path for the medium case of e_hypot.c (smor/nurbs-ts#396). The digest
// below hashes the bits of their results over arguments that cross every branch: the medium case on both sides of
// the w > b split, the 2^60 ratio cut, the 2^500 and 2^-500 scalings, subnormals, zeros, infinities and NaNs. It was
// recorded from fdlibm's line-by-line port before the fast path, so the fast path returns exactly the same doubles.
// NaNs are hashed as one NaN: their sign bit comes from the CPU (Infinity - Infinity is 7ff8... on arm64, fff8... on
// x64), not from the port.
var f = new Float64Array(1), w = new Uint32Array(f.buffer);
var h1 = 0x811c9dc5, h2 = 0x01000193, count = 0;
function mix(v) {
	f[0] = v !== v ? NaN : v;
	h1 = Math.imul(h1 ^ w[0], 0x01000193) >>> 0; h1 = Math.imul(h1 ^ w[1], 0x01000193) >>> 0;
	h2 = Math.imul(h2 ^ w[1], 0x85ebca6b) >>> 0; h2 = Math.imul(h2 ^ w[0], 0xc2b2ae35) >>> 0;
	count++;
}
function hex(n) { return ('0000000' + n.toString(16)).slice(-8); }

describe("core/Fdlibm hypot (#396)", function(){
	it('gives the same bits as fdlibm\'s line-by-line port, over every branch of e_hypot.c', function(){
		var s = 12345;
		function rnd() { s = (Math.imul(s, 1103515245) + 12345) >>> 0; s = (s ^ (s >>> 13)) >>> 0; return s / 4294967296; }
		var specials = [0, -0, Infinity, -Infinity, NaN, 1, -1, 5e-324, 2.2250738585072014e-308, 1.7976931348623157e308,
			Math.pow(2, 500), Math.pow(2, -500), Math.pow(2, 501), Math.pow(2, -501), Math.pow(2, 60), Math.pow(2, -60)];
		var i, j;
		for (i = 0; i < specials.length; i++) for (j = 0; j < specials.length; j++) {
			mix(Fdlibm.hypot2(specials[i], specials[j])); mix(Fdlibm.hypot2(-specials[i], specials[j]));
			mix(Fdlibm.hypot(specials[i], specials[j], 3));
		}
		for (i = 0; i < 200000; i++) {
			// a at any scale, b at a ratio that spans the medium case, the 2^60 cut and the scalings
			var a = (rnd() * 2 - 1) * Math.pow(2, Math.floor(rnd() * 2140) - 1090);
			var k = i % 4;
			var b = k == 0 ? a * Math.pow(2, -(58 + rnd() * 4)) : k == 1 ? a * (1 + (rnd() - 0.5) * 1e-9)
				: k == 2 ? (rnd() * 2 - 1) * Math.pow(2, Math.floor(rnd() * 2140) - 1090) : a * rnd();
			mix(Fdlibm.hypot2(a, b)); mix(Fdlibm.hypot2(b, a)); mix(Fdlibm.hypot(a, b)); mix(Fdlibm.hypot(a, b, a * rnd()));
			var x = (rnd() * 2 - 1) * 400, y = (rnd() * 2 - 1) * 400, z = (rnd() * 2 - 1) * 400;
			mix(Fdlibm.hypot2(x, y)); mix(Fdlibm.hypot(x, y, z));
		}
		count.should.equal(1200768);
		(hex(h1) + hex(h2)).should.equal('f1eafa5cbdf82b80');
	});
});
