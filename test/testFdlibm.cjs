var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var Fdlibm = lib.Fdlibm;

// The elementary functions in software (src/core/Fdlibm.ts, #270): fdlibm's ports, the same bits on every engine.
// References: test/fixtures/fdlibm-reference.json, the correctly rounded value of each function at about 4,700 arguments,
// computed with bc at 120 digits or more (scripts/fdlibm-reference.py). fdlibm promises an error under 1 ulp: every
// result is the correctly rounded double or one of its two neighbours.
var REF = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'fdlibm-reference.json'), 'utf8')).cases;

// the distance in ulps between two finite doubles: how many doubles lie between them, plus one
var f64 = new Float64Array(1), i64 = new BigInt64Array(f64.buffer);
function order(x) { f64[0] = x; var b = i64[0]; return b < 0n ? -(b & 0x7fffffffffffffffn) : b; }
function ulps(x, y) { var d = order(x) - order(y); return Number(d < 0n ? -d : d); }
function bits(x) { f64[0] = x; return i64[0]; }

describe("core/Fdlibm (#270)", function(){
	['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'expm1', 'log', 'tanh', 'pow', 'hypot'].forEach(function(name){
		it(name + ': within 1 ulp of the correctly rounded value at every reference argument, and correctly rounded at most', function(){
			var rows = REF.filter(function(r){ return r[0] == name; }), exact = 0;
			rows.length.should.be.above(150);
			rows.forEach(function(r){
				var got = Fdlibm[name].apply(null, r[1]), d = ulps(got, r[2]);
				d.should.be.belowOrEqual(1, name + '(' + r[1].join(', ') + ') = ' + got + ', exact ' + r[2]);
				if (d == 0) exact++;
			});
			// fdlibm is correctly rounded nearly always; tanh and atan2, which combine two rounded steps, a little less often
			(exact / rows.length).should.be.above(0.7);
		});
	});

	it('reduces huge arguments exactly: sin and cos of 1e22 and 1e300, where a reduction with a 53-bit pi is wrong in every digit', function(){
		// sin(1e22) = -0.8522008497671888017727..., cos(1e22) = 0.5232147853951389454975... (bc, 200 digits)
		var at = function(x, fn){ return REF.filter(function(r){ return r[0] == fn && r[1][0] == x; })[0]; };
		[1e22].forEach(function(x){
			['sin', 'cos', 'tan'].forEach(function(fn){ ulps(Fdlibm[fn](x), at(x, fn)[2]).should.be.belowOrEqual(1); });
		});
		Fdlibm.sin(1e22).should.be.approximately(-0.8522008497671888, 1e-15);
		Fdlibm.cos(1e22).should.be.approximately(0.5232147853951389, 1e-15);
		var big = REF.filter(function(r){ return r[0] == 'sin' && Math.abs(r[1][0]) > 1e200; });
		big.length.should.be.above(5);
		big.forEach(function(r){ ulps(Fdlibm.sin(r[1][0]), r[2]).should.be.belowOrEqual(1); });
	});

	it('gives the special values ECMAScript gives: NaN, infinities and signed zeros', function(){
		var same = function(a, b){ Object.is(a, b).should.be.true(a + ' is not ' + b); };
		[0, -0, Infinity, -Infinity, NaN, 1, -1, 0.5, -0.5, 2, -2, 1e-310, -1e-310, 1e308].forEach(function(x){
			['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'expm1', 'log', 'tanh'].forEach(function(fn){
				var a = Fdlibm[fn](x), b = Math[fn](x);
				if (isNaN(b) || !isFinite(b) || b == 0) same(a, b);
				else ulps(a, b).should.be.belowOrEqual(1, fn + '(' + x + ')');
			});
		});
		var xs = [0, -0, Infinity, -Infinity, NaN, 1, -1, 2, -2, 0.5, -0.5, 3, -3];
		xs.forEach(function(y){ xs.forEach(function(x){
			var a = Fdlibm.atan2(y, x), b = Math.atan2(y, x);
			if (isNaN(b) || b == 0) same(a, b); else ulps(a, b).should.be.belowOrEqual(1, 'atan2(' + y + ', ' + x + ')');
			var p = Fdlibm.pow(x, y), q = Math.pow(x, y);
			if (isNaN(q) || !isFinite(q) || q == 0) same(p, q); else ulps(p, q).should.be.belowOrEqual(1, 'pow(' + x + ', ' + y + ')');
			var h = Fdlibm.hypot(x, y), k = Math.hypot(x, y);
			if (isNaN(k) || !isFinite(k)) same(h, k); else ulps(h, k).should.be.belowOrEqual(1);
		}); });
		same(Fdlibm.hypot(NaN, Infinity), Infinity);
		same(Fdlibm.hypot(), 0);
		same(Fdlibm.hypot(-3), 3);
		same(Fdlibm.hypot(3, 4, 12), 13);
		same(Fdlibm.pow(-0, -1), -Infinity);
		same(Fdlibm.pow(-8, 1 / 3), NaN);
		same(Fdlibm.pow(1, Infinity), NaN);
	});

	it('takes integer powers by fdlibm\'s pow like any other: within 1 ulp, and exact where the power is a double', function(){
		// the arguments at which Math.pow(x, 6) differs between Node 22 and Node 24 (#270), and the integer exponents of the
		// references (-8 to 64): every one within 1 ulp of the correctly rounded power, where repeated squaring drifts
		var ints = REF.filter(function(r){ return r[0] == 'pow' && Number.isInteger(r[1][1]); });
		ints.length.should.be.above(250);
		[0.4117647058823529, 0.8235294117647058, 0.041666666666666664, 0.27107843137254906, 0.6151960784313726, 0.7299019607843138].forEach(function(x){
			ints.filter(function(r){ return r[1][0] == x && r[1][1] == 6; }).length.should.equal(1);
		});
		ints.forEach(function(r){
			ulps(Fdlibm.pow(r[1][0], r[1][1]), r[2]).should.be.belowOrEqual(1, 'pow(' + r[1][0] + ', ' + r[1][1] + ')');
		});
		// exact where the true power is a double: small integers, powers of 2, halves, and x^2 = x * x as e_pow.c writes it
		var exact = [[2, 10, 1024], [3, 4, 81], [-2, 3, -8], [2, -3, 0.125], [10, 15, 1e15], [10, 22, 1e22], [7, 18, 1628413597910449],
			[-3, 33, -5559060566555523], [0.5, 20, 1 / 1048576], [1.5, 2, 2.25], [-1.25, 3, -1.953125], [2, 100, 1.2676506002282294e30],
			[2, -1074, 5e-324], [2, 1023, 8.98846567431158e307], [5, -2, 0.04]];
		exact.forEach(function(e){ bits(Fdlibm.pow(e[0], e[1])).should.equal(bits(e[2]), e[0] + "^" + e[1]); });
		bits(Fdlibm.pow(1.1, 2)).should.equal(bits(1.1 * 1.1));
		Fdlibm.pow(1e-160, -2).should.equal(Infinity);
	});

	it('expressions use it: pow and ^ give the port\'s bits, as do sin and exp', function(){
		var x = 0.4117647058823529;
		bits(lib.Expr.evaluate('pow(t, 6)', { t : x })).should.equal(bits(Fdlibm.pow(x, 6)));
		bits(lib.Expr.evaluate('t ^ 6', { t : x })).should.equal(bits(Fdlibm.pow(x, 6)));
		bits(lib.Expr.evaluate('sin(t) + exp(t / 1e21)', { t : 1e22 })).should.equal(bits(Fdlibm.sin(1e22) + Fdlibm.exp(10)));
	});

	it('gives the same bits as the line-by-line port did, at about 650,000 arguments: the faster sin, cos and tan change no result', function(){
		// The digest of sin, cos and tan at every argument below, recorded with the port as it was before its speed-up
		// (#347: main's build at bea415b, whose Fdlibm.ts is 6b885c7's and follows fdlibm's C line by line; Node 22.15 and
		// 24.21 on arm64 give the same digest). The arguments: the special values, both neighbours of
		// every power of two, the doubles around each threshold that fdlibm tests on the high word, the doubles next to
		// n pi/2 where the reduction cancels, random bit patterns over every exponent, and uniform draws up to 1e15. The digest
		// changes when the reduction drops its 3rd iteration, misplaces its cancellation bounds by one exponent, or takes its
		// shortcut too loosely (each tried on a mutated build). Every NaN is hashed as the one NaN literal: the bits of
		// Infinity - Infinity are the processor's (7ff8... on arm64, fff8... on x64), and JavaScript cannot tell them apart.
		var f = new Float64Array(1), w = new Uint32Array(f.buffer), HI = new Uint8Array(new Uint32Array([1]).buffer)[0] == 1 ? 1 : 0, LO = 1 - HI;
		var seed = 20261213, h1 = 0x811c9dc5, h2 = 0x01000193, count = 0;
		function r32() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; }
		function mix(v) { f[0] = v !== v ? NaN : v; h1 = Math.imul(h1 ^ w[LO], 0x01000193) >>> 0; h1 = Math.imul(h1 ^ w[HI], 0x01000193) >>> 0; h2 = (Math.imul(h2 ^ h1, 0x5bd1e995) + w[HI]) >>> 0; }
		function at(x) { mix(Fdlibm.sin(x)); mix(Fdlibm.cos(x)); mix(Fdlibm.tan(x)); count++; }
		function near(x, k) { for (var d = -k; d <= k; d++) { f[0] = x; var lo = w[LO] + d, hi = w[HI]; if (lo < 0) { lo += 4294967296; hi--; } else if (lo > 4294967295) { lo -= 4294967296; hi++; } w[LO] = lo; w[HI] = hi; var y = f[0]; at(y); at(-y); } }
		[0, -0, Infinity, -Infinity, NaN, 5e-324, 1e-310, 2.2250738585072014e-308, 1.7976931348623157e308, 1e22, 1e300].forEach(at);
		for (var e = -1074; e <= 1023; e += 1) near(Math.pow(2, e), 1);
		[0x3fe921fb, 0x3fe921fc, 0x4002d97c, 0x3ff921fb, 0x3ff921fc, 0x413921fb, 0x413921fc, 0x3e400000, 0x3FD33333, 0x3fe90000, 0x3fe90001, 0x3e300000, 0x3FE59428]
			.forEach(function(h){ w[HI] = h; w[LO] = 0; near(f[0], 8); w[HI] = h - 1; w[LO] = 0xffffffff; near(f[0], 8); });
		[0.3, 0.5, 0.75, 0.78125].forEach(function(x){ near(x, 32); });
		for (var n = 1; n < 20000; n++) near(n * Math.PI / 2, 1);
		for (var i = 0; i < 4000; i++) near((r32() % 1000000) * (Math.PI / 2), 1);
		for (i = 0; i < 100000; i++) { w[LO] = r32(); w[HI] = r32(); at(f[0]); }
		// the doubles nearest the true n pi/2, from pi/2 as a double-double (Dekker's exact product), where the reduction
		// cancels deepest and needs its 2nd and 3rd iterations: n Math.PI / 2 alone can lie many ulps away from it
		var PIO2LO = 6.123233995736766e-17;
		function split(a) { var c = 134217729 * a, hh = c - (c - a); return [hh, a - hh]; }
		function nPio2(n) { var p = n * (Math.PI / 2), a = split(n), b = split(Math.PI / 2); return p + ((((a[0] * b[0] - p) + a[0] * b[1] + a[1] * b[0]) + a[1] * b[1]) + n * PIO2LO); }
		for (n = 1; n < 4000; n++) near(nPio2(n), 8);
		for (i = 0; i < 2000; i++) near(nPio2(2 + r32() % 524286), 8);
		// the 300 n below 2^19 whose nearest double lies closest to n pi/2 (residual over ulp), where only the 3rd iteration
		// gives the right bits, and two arguments where the cancellation test's bounds decide the last bit (found by the
		// fresh review of #348 with mutated reductions)
		var hard = [];
		for (n = 2; n < 524288; n++) {
			var p = n * (Math.PI / 2), a = split(n), b = split(Math.PI / 2), r = (((a[0] * b[0] - p) + a[0] * b[1] + a[1] * b[0]) + a[1] * b[1]) + n * PIO2LO;
			var c = p + r; f[0] = c; var e = (w[HI] >>> 20) - 1075;
			hard.push([ Math.abs(r - (c - p)) / Math.pow(2, e), c ]);
		}
		hard.sort(function(x, y){ return x[0] - y[0] || x[1] - y[1]; });
		hard.slice(0, 300).forEach(function(h){ near(h[1], 8); });
		[46066.74387591393, 99037.13760809138].forEach(function(x){ near(x, 2); });
		[0.785, 2.4, 6.3, 100, 1000, 1e5, 823550, 1e7, 1e15].forEach(function(R){ for (var i = 0; i < 20000; i++) at((r32() / 4294967296 * 2 - 1) * R); });
		count.should.equal(652183);
		(('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8)).should.equal('c906ba0efe950620');
	});
});
