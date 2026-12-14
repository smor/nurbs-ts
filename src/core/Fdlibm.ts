// The elementary functions in software, the same bits on every JavaScript engine (#270).
//
// ECMAScript leaves Math.sin, Math.exp, Math.pow and the other transcendental functions "implementation-approximated":
// only +, -, *, / and Math.sqrt must be correctly rounded (IEEE 754). Engines change their algorithms between versions,
// and a result that hashes the bytes of a mesh changes with them: Math.pow(x, 6) differs in the last bit between Node 22
// and Node 24, which moved the art-nouveau vase's engine digests (#270). These are ports of fdlibm (Sun Microsystems,
// "FDLIBM 5.3, Freely Distributable LIBM", 1993, www.netlib.org/fdlibm), built only from those correctly rounded
// operations and from reading and writing the 32-bit words of a double, so every engine gives the same bits. fdlibm's
// own error bounds hold: each function is within 1 ulp of the exact value (the comments give fdlibm's figure).
//
// Library code calls these instead of Math's (ESLint refuses the Math functions in src/). Integer powers go through
// fdlibm's pow like every other exponent (the owner's decision on #270, 2026-12-02): within 1 ulp whatever n, where
// repeated squaring would drift by up to n - 1 ulps.
//
// The code follows fdlibm's line by line, constants and branches included; names are kept where they help the
// comparison with the C source. Each constant is the double that fdlibm's comment gives in hex.
//
// sin, cos and tan, which the geometry calls most, take a faster path to the same bits. Their branches test |x| against
// doubles where fdlibm reads the high word (the same test, without a round trip through the typed arrays); the reduced
// argument goes back in a preallocated array rather than a new [y0, y1] per call; and kCos takes x/4 with its low word
// cleared by an exact floor rather than by writing the word. Every operation on the result path is fdlibm's, in its
// order, so every result is bit for bit what the line-by-line port gave: test/testFdlibm.cjs checks a digest of sin,
// cos and tan at about 650,000 arguments against the one recorded before the change.

const F = new Float64Array( 1 ), W = new Int32Array( F.buffer );
// the index of the high word: the typed arrays use the machine's byte order
const HI = new Uint8Array( new Uint32Array( [1] ).buffer )[0] == 1 ? 1 : 0, LO = 1 - HI;

const high = (x : number) : number => { F[0] = x; return W[HI]; };
const low = (x : number) : number => { F[0] = x; return W[LO]; };
const fromWords = (hi : number, lo : number) : number => { W[HI] = hi; W[LO] = lo; return F[0]; };
const withHigh = (x : number, hi : number) : number => { F[0] = x; W[HI] = hi; return F[0]; };
const withLow = (x : number, lo : number) : number => { F[0] = x; W[LO] = lo; return F[0]; };

// x * 2^n, exact unless the result overflows or is subnormal (s_scalbn.c)
const TWO54 = 1.80143985094819840000e+16, TWOM54 = 5.55111512312578270212e-17, HUGE = 1.0e+300, TINY = 1.0e-300;
function scalbn( x : number, n : number ) : number {
    let hx = high( x );
    const lx = low( x );
    let k = (hx & 0x7ff00000) >> 20;
    if (k == 0) {
        if ((lx | (hx & 0x7fffffff)) == 0) return x;
        x *= TWO54;
        hx = high( x );
        k = ((hx & 0x7ff00000) >> 20) - 54;
        if (n < -50000) return TINY * x;
    }
    if (k == 0x7ff) return x + x;
    k = k + n;
    if (k > 0x7fe) return HUGE * (x < 0 ? -HUGE : HUGE);
    if (k > 0) return withHigh( x, (hx & 0x800fffff) | (k << 20) );
    if (k <= -54) {
        if (n > 50000) return HUGE * (x < 0 ? -HUGE : HUGE);
        return TINY * (x < 0 ? -TINY : TINY);
    }
    k += 54;
    return withHigh( x, (hx & 0x800fffff) | (k << 20) ) * TWOM54;
}

// the integer part of x, toward zero, for |x| < 2^31 (C's (int) cast)
const int = (x : number) : number => x < 0 ? -Math.floor( -x ) : Math.floor( x );

// ---- argument reduction for sin, cos, tan: x - n pi/2 as y[0] + y[1] (e_rem_pio2.c, k_rem_pio2.c) ----

// 2/pi in 24-bit pieces
const TWO_OVER_PI = [
    0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62, 0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7,
    0x246E3A, 0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129, 0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C,
    0x7026B4, 0x5F7E41, 0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8, 0x97FFDE, 0x05980F, 0xEF2F11,
    0x8B5A0A, 0x6D1F6D, 0x367ECF, 0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5, 0xF17B3D, 0x0739F7,
    0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08, 0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3, 0x91615E,
    0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880, 0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B,
];
// the high words of n pi/2, n = 1..32
const NPIO2_HW = [
    0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C, 0x4025FDBB, 0x402921FB, 0x402C463A,
    0x402F6A7A, 0x4031475C, 0x4032D97C, 0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A,
    0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C, 0x4043A28C, 0x40446B9C, 0x404534AC,
    0x4045FDBB, 0x4046C6CB, 0x40478FDB, 0x404858EB, 0x404921FB,
];
const TWO24 = 1.67772160000000000000e+07, TWON24 = 5.96046447753906250000e-08;
const INVPIO2 = fromWords( 0x3FE45F30, 0x6DC9C883 );
const PIO2_1 = fromWords( 0x3FF921FB, 0x54400000 ), PIO2_1T = fromWords( 0x3DD0B461, 0x1A626331 );
const PIO2_2 = fromWords( 0x3DD0B461, 0x1A600000 ), PIO2_2T = fromWords( 0x3BA3198A, 0x2E037073 );
const PIO2_3 = fromWords( 0x3BA3198A, 0x2E000000 ), PIO2_3T = fromWords( 0x397B839A, 0x252049C1 );
// pi/2 in pieces of 24 bits (k_rem_pio2.c)
const PIO2 = [
    fromWords( 0x3FF921FB, 0x40000000 ), fromWords( 0x3E74442D, 0x00000000 ), fromWords( 0x3CF84698, 0x80000000 ),
    fromWords( 0x3B78CC51, 0x60000000 ), fromWords( 0x39F01B83, 0x80000000 ), fromWords( 0x387A2520, 0x40000000 ),
    fromWords( 0x36E38222, 0x80000000 ), fromWords( 0x3569F31D, 0x00000000 ),
];

// Payne and Hanek's reduction for large arguments, in double precision with 24-bit pieces: x[] holds the argument's
// pieces scaled by 2^-e0; y[0] + y[1] gets the remainder, the result is n mod 8 (k_rem_pio2.c, prec 2: 53 bits)
function remPio2Large( x : Array<number>, y : [number, number], e0 : number, nx : number ) : number {
    const jk = 4, jp = jk, jx = nx - 1;
    const iq : Array<number> = [], f : Array<number> = [], fq : Array<number> = [], q : Array<number> = [];
    let jv = int( (e0 - 3) / 24 );
    if (jv < 0) jv = 0;
    let q0 = e0 - 24 * (jv + 1);
    let j = jv - jx;
    const m = jx + jk;
    for (let i = 0; i <= m; i++, j++) f[i] = j < 0 ? 0 : TWO_OVER_PI[j];
    for (let i = 0; i <= jk; i++) {
        let fw = 0;
        for (j = 0; j <= jx; j++) fw += x[j] * f[jx + i - j];
        q[i] = fw;
    }
    let jz = jk, z : number, n : number, ih : number;
    for (;;) {
        // distill q[] into iq[] reversingly
        let i = 0;
        z = q[jz];
        for (j = jz; j > 0; i++, j--) {
            const fw = int( TWON24 * z );
            iq[i] = int( z - TWO24 * fw );
            z = q[j - 1] + fw;
        }
        z = scalbn( z, q0 );
        z -= 8.0 * Math.floor( z * 0.125 );
        n = int( z );
        z -= n;
        ih = 0;
        if (q0 > 0) {
            i = iq[jz - 1] >> (24 - q0);
            n += i;
            iq[jz - 1] -= i << (24 - q0);
            ih = iq[jz - 1] >> (23 - q0);
        } else if (q0 == 0) ih = iq[jz - 1] >> 23;
        else if (z >= 0.5) ih = 2;
        if (ih > 0) {
            n += 1;
            let carry = 0;
            for (i = 0; i < jz; i++) {
                j = iq[i];
                if (carry == 0) {
                    if (j != 0) { carry = 1; iq[i] = 0x1000000 - j; }
                } else iq[i] = 0xffffff - j;
            }
            if (q0 == 1) iq[jz - 1] &= 0x7fffff;
            else if (q0 == 2) iq[jz - 1] &= 0x3fffff;
            if (ih == 2) {
                z = 1 - z;
                if (carry != 0) z -= scalbn( 1, q0 );
            }
        }
        // check whether recomputation is needed
        if (z == 0) {
            j = 0;
            for (i = jz - 1; i >= jk; i--) j |= iq[i];
            if (j == 0) {
                let k = 1;
                while (iq[jk - k] == 0) k++;
                for (i = jz + 1; i <= jz + k; i++) {
                    f[jx + i] = TWO_OVER_PI[jv + i];
                    let fw = 0;
                    for (j = 0; j <= jx; j++) fw += x[j] * f[jx + i - j];
                    q[i] = fw;
                }
                jz += k;
                continue;
            }
        }
        break;
    }
    // chop off zero terms
    if (z == 0) {
        jz -= 1; q0 -= 24;
        while (iq[jz] == 0) { jz--; q0 -= 24; }
    } else {
        z = scalbn( z, -q0 );
        if (z >= TWO24) {
            const fw = int( TWON24 * z );
            iq[jz] = int( z - TWO24 * fw );
            jz += 1; q0 += 24;
            iq[jz] = fw;
        } else iq[jz] = int( z );
    }
    let fw = scalbn( 1, q0 );
    for (let i = jz; i >= 0; i--) { q[i] = fw * iq[i]; fw *= TWON24; }
    for (let i = jz; i >= 0; i--) {
        fw = 0;
        for (let k = 0; k <= jp && k <= jz - i; k++) fw += PIO2[k] * q[i + k];
        fq[jz - i] = fw;
    }
    fw = 0;
    for (let i = jz; i >= 0; i--) fw += fq[i];
    y[0] = ih == 0 ? fw : -fw;
    fw = fq[0] - fw;
    for (let i = 1; i <= jz; i++) fw += fq[i];
    y[1] = ih == 0 ? fw : -fw;
    return n & 7;
}

// The reduced argument y0 + y1 that remPio2 returns, in one array for the module, where sin, cos and tan allocated a
// new [y0, y1] on every call.
const Y : [number, number] = [0, 0];
const YL : [number, number] = [0, 0];

// fdlibm tests |x| against thresholds on its high word ix. For |x| not NaN, ix <= h is exactly |x| < fromWords(h + 1, 0),
// a plain comparison of doubles, which spares the store and load through the typed arrays that reading ix takes.
const IX_LE_3FE921FB = fromWords( 0x3fe921fc, 0 );                                             // |x| <= ~pi/4
const IX_LT_4002D97C = fromWords( 0x4002d97c, 0 );                                             // |x| < ~3pi/4
const IX_GE_3FF921FB = fromWords( 0x3ff921fb, 0 ), IX_LE_3FF921FB = fromWords( 0x3ff921fc, 0 ); // ix == hi(pi/2)
const IX_LE_413921FB = fromWords( 0x413921fc, 0 );                                             // |x| <= ~2^19 pi/2
const IX_LT_3E400000 = fromWords( 0x3e400000, 0 );                                             // |x| < 2^-27
const IX_LT_3FD33333 = fromWords( 0x3FD33333, 0 );                                             // |x| < ~0.3
const IX_GT_3FE90000 = fromWords( 0x3fe90001, 0 );                                             // |x| > 0.78125
const TWOM16 = fromWords( 0x3EF00000, 0 ), TWOM23 = fromWords( 0x3E800000, 0 ), TWOM49 = fromWords( 0x3CE00000, 0 ); // 2^-16, 2^-23, 2^-49

// x - n pi/2 as Y[0] + Y[1], |Y[0] + Y[1]| <= pi/4; returns n (e_rem_pio2.c)
function remPio2( x : number ) : number {
    let t = Math.abs( x );
    if (t < IX_LE_3FE921FB) { Y[0] = x; Y[1] = 0; return 0; }
    if (t < IX_LT_4002D97C) {
        // |x| < 3pi/4, special case with n = +-1
        const nearPio2 = t >= IX_GE_3FF921FB && t < IX_LE_3FF921FB;
        if (x > 0) {
            let z = x - PIO2_1;
            if (!nearPio2) { Y[0] = z - PIO2_1T; Y[1] = (z - Y[0]) - PIO2_1T; }
            else { z -= PIO2_2; Y[0] = z - PIO2_2T; Y[1] = (z - Y[0]) - PIO2_2T; }
            return 1;
        }
        let z = x + PIO2_1;
        if (!nearPio2) { Y[0] = z + PIO2_1T; Y[1] = (z - Y[0]) + PIO2_1T; }
        else { z += PIO2_2; Y[0] = z + PIO2_2T; Y[1] = (z - Y[0]) + PIO2_2T; }
        return -1;
    }
    if (t < IX_LE_413921FB) {
        // |x| <= 2^19 (pi/2), medium size; t * INVPIO2 + 0.5 < 2^31, so | 0 truncates it as int() does
        const n = (t * INVPIO2 + 0.5) | 0, fn = n;
        let r = t - fn * PIO2_1, w = fn * PIO2_1T, y0 = r - w;
        // fdlibm checks the cancellation in r - w unless x is far from n pi/2 (ix != NPIO2_HW[n - 1]). The check compares
        // exponents, i = e(x) - e(y0) > 16; |y0| >= |x| 2^-16 implies e(y0) >= e(x) - 16, so i <= 16 without reading
        // the words.
        if ((n >= 32 || high( t ) == NPIO2_HW[n - 1]) && !(Math.abs( y0 ) >= t * TWOM16)) {
            // i = e(x) - e(y0) > k is |y0| < 2^(e(x) - k); p = 2^e(x), e(x) in [1, 19] here
            const p = 1 << ((high( t ) >> 20) - 1023);
            if (Math.abs( y0 ) < p * TWOM16) {
                // 2nd iteration needed, good to 118 bits
                t = r; w = fn * PIO2_2; r = t - w; w = fn * PIO2_2T - ((t - r) - w); y0 = r - w;
                if (Math.abs( y0 ) < p * TWOM49) {
                    // 3rd iteration, 151 bits
                    t = r; w = fn * PIO2_3; r = t - w; w = fn * PIO2_3T - ((t - r) - w); y0 = r - w;
                }
            }
        }
        const y1 = (r - y0) - w;
        if (x < 0) { Y[0] = -y0; Y[1] = -y1; return -n; }
        Y[0] = y0; Y[1] = y1;
        return n;
    }
    if (!(t < Infinity)) { Y[0] = Y[1] = x - x; return 0; }
    // z = scalbn(|x|, ilogb(x) - 23), cut into three 24-bit pieces
    const ix = high( x ) & 0x7fffffff, e0 = (ix >> 20) - 1046;
    let z = fromWords( ix - (e0 << 20), low( x ) );
    const tx : Array<number> = [];
    for (let i = 0; i < 2; i++) { tx[i] = int( z ); z = (z - tx[i]) * TWO24; }
    tx[2] = z;
    let nx = 3;
    while (tx[nx - 1] == 0) nx--;
    const n = remPio2Large( tx, YL, e0, nx );
    if (x < 0) { Y[0] = -YL[0]; Y[1] = -YL[1]; return -n; }
    Y[0] = YL[0]; Y[1] = YL[1];
    return n;
}

// ---- kernels on [-pi/4, pi/4]: x + y is the reduced argument, y its tail (k_sin.c, k_cos.c, k_tan.c) ----

const S1 = fromWords( 0xBFC55555, 0x55555549 ), S2 = fromWords( 0x3F811111, 0x1110F8A6 ), S3 = fromWords( 0xBF2A01A0, 0x19C161D5 );
const S4 = fromWords( 0x3EC71DE3, 0x57B1FE7D ), S5 = fromWords( 0xBE5AE5E6, 0x8A2B9CEB ), S6 = fromWords( 0x3DE5D93A, 0x5ACFD57C );
// k_sin.c with iy = 0, for an argument that needed no reduction
function kSin0( x : number ) : number {
    if (Math.abs( x ) < IX_LT_3E400000) return x; // |x| < 2^-27
    const z = x * x, v = z * x;
    const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
    return x + v * (S1 + z * r);
}
// k_sin.c with iy = 1
function kSin( x : number, y : number ) : number {
    if (Math.abs( x ) < IX_LT_3E400000) return x; // |x| < 2^-27
    const z = x * x, v = z * x;
    const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
    return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

const C1 = fromWords( 0x3FA55555, 0x5555554C ), C2 = fromWords( 0xBF56C16C, 0x16C15177 ), C3 = fromWords( 0x3EFA01A0, 0x19CB1590 );
const C4 = fromWords( 0xBE927E4F, 0x809C52AD ), C5 = fromWords( 0x3E21EE9E, 0xBDB4B1C4 ), C6 = fromWords( 0xBDA8FAE9, 0xBE8838D4 );
function kCos( x : number, y : number ) : number {
    const ax = Math.abs( x );
    if (ax < IX_LT_3E400000) return 1; // |x| < 2^-27
    const z = x * x;
    const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
    if (ax < IX_LT_3FD33333) return 1 - (0.5 * z - (z * r - x * y)); // |x| < 0.3
    // fdlibm's qx is |x|/4 with its low word cleared: 20 bits of mantissa kept. For |x| in [0.3, 0.78125] that is |x|/4
    // floored to a multiple of 2^-24 below 1/8 and of 2^-23 above, exact operations on doubles.
    const qx = ax >= IX_GT_3FE90000 ? 0.28125 : ax < 0.5 ? Math.floor( ax * 4194304 ) * TWON24 : Math.floor( ax * 2097152 ) * TWOM23;
    const hz = 0.5 * z - qx, a = 1 - qx;
    return a - (hz - (z * r - x * y));
}

const T = [
    fromWords( 0x3FD55555, 0x55555563 ), fromWords( 0x3FC11111, 0x1110FE7A ), fromWords( 0x3FABA1BA, 0x1BB341FE ),
    fromWords( 0x3F9664F4, 0x8406D637 ), fromWords( 0x3F8226E3, 0xE96E8493 ), fromWords( 0x3F6D6D22, 0xC9560328 ),
    fromWords( 0x3F57DBC8, 0xFEE08315 ), fromWords( 0x3F4344D8, 0xF2F26501 ), fromWords( 0x3F3026F7, 0x1A8D1068 ),
    fromWords( 0x3F147E88, 0xA03792A6 ), fromWords( 0x3F12B80F, 0x32F0A7E9 ), fromWords( 0xBEF375CB, 0xDB605373 ),
    fromWords( 0x3EFB2A70, 0x74BF7AD4 ),
];
const PIO4 = fromWords( 0x3FE921FB, 0x54442D18 ), PIO4LO = fromWords( 0x3C81A626, 0x33145C07 );
// tan(x + y) if iy is 1, -1/tan(x + y) if iy is -1
function kTan( x : number, y : number, iy : number ) : number {
    const hx = high( x ), ix = hx & 0x7fffffff;
    let z : number, r : number, v : number, w : number, s : number;
    if (ix < 0x3e300000 && int( x ) == 0) {
        // |x| < 2^-28
        if (((ix | low( x )) | (iy + 1)) == 0) return 1 / Math.abs( x );
        if (iy == 1) return x;
        // -1 / (x + y), carefully
        w = x + y;
        z = withLow( w, 0 );
        v = y - (z - x);
        const a = -1 / w, t = withLow( a, 0 );
        s = 1 + t * z;
        return t + a * (s + t * v);
    }
    if (ix >= 0x3FE59428) {
        // |x| >= 0.6744
        if (hx < 0) { x = -x; y = -y; }
        z = PIO4 - x;
        w = PIO4LO - y;
        x = z + w;
        y = 0;
    }
    z = x * x;
    w = z * z;
    r = T[1] + w * (T[3] + w * (T[5] + w * (T[7] + w * (T[9] + w * T[11]))));
    v = z * (T[2] + w * (T[4] + w * (T[6] + w * (T[8] + w * (T[10] + w * T[12])))));
    s = z * x;
    r = y + z * (s * (r + v) + y);
    r += T[0] * s;
    w = x + r;
    if (ix >= 0x3FE59428) {
        v = iy;
        return (1 - ((hx >> 30) & 2)) * (v - 2.0 * (x - (w * w / (w + v) - r)));
    }
    if (iy == 1) return w;
    // -1 / (x + r), carefully
    z = withLow( w, 0 );
    v = r - (z - x);
    const a = -1 / w, t = withLow( a, 0 );
    s = 1 + t * z;
    return t + a * (s + t * v);
}

// ---- inverse trigonometric functions (s_atan.c, e_atan2.c, e_asin.c, e_acos.c) ----

const ATANHI = [fromWords( 0x3FDDAC67, 0x0561BB4F ), fromWords( 0x3FE921FB, 0x54442D18 ), fromWords( 0x3FEF730B, 0xD281F69B ), fromWords( 0x3FF921FB, 0x54442D18 )];
const ATANLO = [fromWords( 0x3C7A2B7F, 0x222F65E2 ), fromWords( 0x3C81A626, 0x33145C07 ), fromWords( 0x3C700788, 0x7AF0CBBD ), fromWords( 0x3C91A626, 0x33145C07 )];
const AT = [
    fromWords( 0x3FD55555, 0x5555550D ), fromWords( 0xBFC99999, 0x9998EBC4 ), fromWords( 0x3FC24924, 0x920083FF ),
    fromWords( 0xBFBC71C6, 0xFE231671 ), fromWords( 0x3FB745CD, 0xC54C206E ), fromWords( 0xBFB3B0F2, 0xAF749A6D ),
    fromWords( 0x3FB10D66, 0xA0D03D51 ), fromWords( 0xBFADDE2D, 0x52DEFD9A ), fromWords( 0x3FA97B4B, 0x24760DEB ),
    fromWords( 0xBFA2B444, 0x2C6A6C2F ), fromWords( 0x3F90AD3A, 0xE322DA11 ),
];

const PIO2_HI = fromWords( 0x3FF921FB, 0x54442D18 ), PIO2_LO = fromWords( 0x3C91A626, 0x33145C07 );
const PIO4_HI = fromWords( 0x3FE921FB, 0x54442D18 );
const PS0 = fromWords( 0x3FC55555, 0x55555555 ), PS1 = fromWords( 0xBFD4D612, 0x03EB6F7D ), PS2 = fromWords( 0x3FC9C155, 0x0E884455 );
const PS3 = fromWords( 0xBFA48228, 0xB5688F3B ), PS4 = fromWords( 0x3F49EFE0, 0x7501B288 ), PS5 = fromWords( 0x3F023DE1, 0x0DFDF709 );
const QS1 = fromWords( 0xC0033A27, 0x1C8A2D4B ), QS2 = fromWords( 0x40002AE5, 0x9C598AC8 ), QS3 = fromWords( 0xBFE6066C, 0x1B8D0159 );
const QS4 = fromWords( 0x3FB3B8C5, 0xB12E9282 );
const PI = fromWords( 0x400921FB, 0x54442D18 ), PI_LO = fromWords( 0x3CA1A626, 0x33145C07 );
// the rational approximation of (asin(x) - x) / x^3 at t = x^2, as fdlibm's p/q
const asinR = (t : number) : number => {
    const p = t * (PS0 + t * (PS1 + t * (PS2 + t * (PS3 + t * (PS4 + t * PS5)))));
    const q = 1 + t * (QS1 + t * (QS2 + t * (QS3 + t * QS4)));
    return p / q;
};

// ---- exponential and logarithm (e_exp.c, e_log.c, s_expm1.c) ----

const LN2_HI = fromWords( 0x3fe62e42, 0xfee00000 ), LN2_LO = fromWords( 0x3dea39ef, 0x35793c76 );
const INVLN2 = fromWords( 0x3ff71547, 0x652b82fe );
const O_THRESHOLD = fromWords( 0x40862E42, 0xFEFA39EF ), U_THRESHOLD = fromWords( 0xc0874910, 0xD52D3051 );
const TWOM1000 = fromWords( 0x01700000, 0 );
const P1 = fromWords( 0x3FC55555, 0x5555553E ), P2 = fromWords( 0xBF66C16C, 0x16BEBD93 ), P3 = fromWords( 0x3F11566A, 0xAF25DE2C );
const P4 = fromWords( 0xBEBBBD41, 0xC5D26BF1 ), P5 = fromWords( 0x3E663769, 0x72BEA4D0 );
const LG1 = fromWords( 0x3FE55555, 0x55555593 ), LG2 = fromWords( 0x3FD99999, 0x9997FA04 ), LG3 = fromWords( 0x3FD24924, 0x94229359 );
const LG4 = fromWords( 0x3FCC71C5, 0x1D8E78AF ), LG5 = fromWords( 0x3FC74664, 0x96CB03DE ), LG6 = fromWords( 0x3FC39A09, 0xD078C69F );
const LG7 = fromWords( 0x3FC2F112, 0xDF3E5244 );
const Q1 = fromWords( 0xBFA11111, 0x111110F4 ), Q2 = fromWords( 0x3F5A01A0, 0x19FE5585 ), Q3 = fromWords( 0xBF14CE19, 0x9EAADBB7 );
const Q4 = fromWords( 0x3ED0CFCA, 0x86E65239 ), Q5 = fromWords( 0xBE8AFDB7, 0x6E09C32D );

// ---- pow (e_pow.c) ----

const BP = [1.0, 1.5], DP_H = [0.0, fromWords( 0x3FE2B803, 0x40000000 )], DP_L = [0.0, fromWords( 0x3E4CFDEB, 0x43CFD006 )];
const TWO53 = fromWords( 0x43400000, 0 );
const L1 = fromWords( 0x3FE33333, 0x33333303 ), L2 = fromWords( 0x3FDB6DB6, 0xDB6FABFF ), L3 = fromWords( 0x3FD55555, 0x518F264D );
const L4 = fromWords( 0x3FD17460, 0xA91D4101 ), L5 = fromWords( 0x3FCD864A, 0x93C9DB65 ), L6 = fromWords( 0x3FCA7E28, 0x4A454EEF );
const LOG2 = fromWords( 0x3FE62E42, 0xFEFA39EF ), LG2_H = fromWords( 0x3FE62E43, 0x00000000 ), LG2_L = fromWords( 0xBE205C61, 0x0CA86C39 );
// -(1024 - log2(ovfl + 0.5 ulp)), fdlibm's 8.0085662595372944372e-17
const OVT = 8.008566259537294e-17;
const CP = fromWords( 0x3FEEC709, 0xDC3A03FD ), CP_H = fromWords( 0x3FEEC709, 0xE0000000 ), CP_L = fromWords( 0xBE3E2FE0, 0x145B01F5 );
const IVLN2 = fromWords( 0x3FF71547, 0x652B82FE ), IVLN2_H = fromWords( 0x3FF71547, 0x60000000 ), IVLN2_L = fromWords( 0x3E54AE0B, 0xF85DDF44 );

// e_hypot.c's medium case, 2^-500 <= b <= a <= 2^500 with a/b <= 2^60: sqrt(a^2 + b^2) from a split of a (and of b)
// into a high part of 21 bits, whose squares and products are exact, and the rest. ha and hb are the high words.
const hypotMedium = (a : number, b : number, ha : number, hb : number) : number => {
    const w = a - b;
    if (w > b) {
        const t1 = fromWords( ha, 0 ), t2 = a - t1;
        return Math.sqrt( t1 * t1 - (b * (-b) - t2 * (a + t1)) );
    }
    const a2 = a + a;
    const y1 = fromWords( hb, 0 ), y2 = b - y1;
    const t1 = fromWords( ha + 0x00100000, 0 ), t2 = a2 - t1;
    return Math.sqrt( t1 * y1 - (w * (-w) - (t1 * y2 + t2 * b)) );
};

// e_hypot.c outside the medium case: infinities and NaNs, or a and b scaled by a power of two into it and back.
const hypotScaled = (a : number, b : number, ha : number, hb : number) : number => {
    let k = 0;
    if (ha > 0x5f300000) {
        // a > 2^500
        if (ha >= 0x7ff00000) {
            // Inf or NaN
            let w = a + b;
            if (((ha & 0xfffff) | low( a )) == 0) w = a;
            if (((hb ^ 0x7ff00000) | low( b )) == 0) w = b;
            return w;
        }
        // scale a and b by 2^-600
        ha -= 0x25800000; hb -= 0x25800000; k += 600;
        a = withHigh( a, ha );
        b = withHigh( b, hb );
    }
    if (hb < 0x20b00000) {
        // b < 2^-500
        if (hb <= 0x000fffff) {
            // subnormal b or 0
            if ((hb | low( b )) == 0) return a;
            const t1 = fromWords( 0x7fd00000, 0 ); // 2^1022
            b *= t1;
            a *= t1;
            k -= 1022;
            // fdlibm keeps its stale ha and hb here, and so does this port.
        } else {
            // scale a and b by 2^600
            ha += 0x25800000;
            hb += 0x25800000;
            k -= 600;
            a = withHigh( a, ha );
            b = withHigh( b, hb );
        }
    }
    const w = hypotMedium( a, b, ha, hb );
    if (k != 0) return fromWords( 0x3ff00000 + (k << 20), 0 ) * w;
    return w;
};

/**
 * The elementary functions of Math, ported from fdlibm (Sun Microsystems, "FDLIBM 5.3", 1993) to give the same bits on
 * every JavaScript engine (#270). Each takes and returns what Math's function of the same name does, special values
 * (NaN, infinities, signed zeros) included; each is within 1 ulp of the exact value, as fdlibm states.
 */
export class Fdlibm {

    /** sin(x), within 1 ulp (s_sin.c). */
    public static sin( x : number ) : number {
        const t = Math.abs( x );
        if (t < IX_LE_3FE921FB) return kSin0( x );
        if (!(t < Infinity)) return x - x;
        const n = remPio2( x ), y0 = Y[0], y1 = Y[1];
        switch (n & 3) {
            case 0: return kSin( y0, y1 );
            case 1: return kCos( y0, y1 );
            case 2: return -kSin( y0, y1 );
            default: return -kCos( y0, y1 );
        }
    }

    /** cos(x), within 1 ulp (s_cos.c). */
    public static cos( x : number ) : number {
        const t = Math.abs( x );
        if (t < IX_LE_3FE921FB) return kCos( x, 0 );
        if (!(t < Infinity)) return x - x;
        const n = remPio2( x ), y0 = Y[0], y1 = Y[1];
        switch (n & 3) {
            case 0: return kCos( y0, y1 );
            case 1: return -kSin( y0, y1 );
            case 2: return -kCos( y0, y1 );
            default: return kSin( y0, y1 );
        }
    }

    /** tan(x), within 1 ulp (s_tan.c). */
    public static tan( x : number ) : number {
        const t = Math.abs( x );
        if (t < IX_LE_3FE921FB) return kTan( x, 0, 1 );
        if (!(t < Infinity)) return x - x;
        const n = remPio2( x );
        return kTan( Y[0], Y[1], 1 - ((n & 1) << 1) );
    }

    /** atan(x), within 1 ulp (s_atan.c). */
    public static atan( x : number ) : number {
        const hx = high( x ), ix = hx & 0x7fffffff;
        let id : number;
        if (ix >= 0x44100000) {
            // |x| >= 2^66
            if (x != x) return x + x;
            return hx > 0 ? ATANHI[3] + ATANLO[3] : -ATANHI[3] - ATANLO[3];
        }
        if (ix < 0x3fdc0000) {
            // |x| < 0.4375
            if (ix < 0x3e200000) return x; // |x| < 2^-29
            id = -1;
        } else {
            x = Math.abs( x );
            if (ix < 0x3ff30000) {
                // |x| < 1.1875
                if (ix < 0x3fe60000) { id = 0; x = (2.0 * x - 1) / (2.0 + x); } // 7/16 <= |x| < 11/16
                else { id = 1; x = (x - 1) / (x + 1); } // 11/16 <= |x| < 19/16
            } else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); } // |x| < 2.4375
            else { id = 3; x = -1.0 / x; }
        }
        const z = x * x, w = z * z;
        const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
        const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
        if (id < 0) return x - x * (s1 + s2);
        const r = ATANHI[id] - ((x * (s1 + s2) - ATANLO[id]) - x);
        return hx < 0 ? -r : r;
    }

    /** atan2(y, x), the angle of (x, y), within 2 ulps (e_atan2.c). */
    public static atan2( y : number, x : number ) : number {
        if (x != x || y != y) return x + y;
        const hx = high( x ), ix = hx & 0x7fffffff, lx = low( x );
        const hy = high( y ), iy = hy & 0x7fffffff, ly = low( y );
        if (((hx - 0x3ff00000) | lx) == 0) return Fdlibm.atan( y ); // x = 1
        const m = (hy < 0 ? 1 : 0) | (hx < 0 ? 2 : 0); // 2 sign(x) + sign(y)
        if ((iy | ly) == 0) {
            // y = 0
            switch (m) {
                case 0: case 1: return y; // atan(+-0, +anything) = +-0
                case 2: return PI + TINY; // atan(+0, -anything) = pi
                default: return -PI - TINY; // atan(-0, -anything) = -pi
            }
        }
        if ((ix | lx) == 0) return hy < 0 ? -PIO2_HI - TINY : PIO2_HI + TINY; // x = 0
        if (ix == 0x7ff00000) {
            // x is infinite
            if (iy == 0x7ff00000) {
                switch (m) {
                    case 0: return PIO4_HI + TINY;
                    case 1: return -PIO4_HI - TINY;
                    case 2: return 3.0 * PIO4_HI + TINY;
                    default: return -3.0 * PIO4_HI - TINY;
                }
            }
            switch (m) {
                case 0: return 0;
                case 1: return -0;
                case 2: return PI + TINY;
                default: return -PI - TINY;
            }
        }
        if (iy == 0x7ff00000) return hy < 0 ? -PIO2_HI - TINY : PIO2_HI + TINY; // y is infinite
        // compute y/x
        const k = (iy - ix) >> 20;
        let z : number;
        if (k > 60) z = PIO2_HI + 0.5 * PI_LO; // |y/x| > 2^60
        else if (hx < 0 && k < -60) z = 0; // |y|/x < -2^60
        else z = Fdlibm.atan( Math.abs( y / x ) );
        switch (m) {
            case 0: return z;
            case 1: return -z;
            case 2: return PI - (z - PI_LO);
            default: return (z - PI_LO) - PI;
        }
    }

    /** asin(x), within 1 ulp (e_asin.c). */
    public static asin( x : number ) : number {
        const hx = high( x ), ix = hx & 0x7fffffff;
        if (ix >= 0x3ff00000) {
            // |x| >= 1
            if (((ix - 0x3ff00000) | low( x )) == 0) return x * PIO2_HI + x * PIO2_LO; // asin(+-1) = +-pi/2
            return (x - x) / (x - x); // NaN
        }
        if (ix < 0x3fe00000) {
            // |x| < 0.5
            if (ix < 0x3e400000) return x; // |x| < 2^-27
            return x + x * asinR( x * x );
        }
        // 1 > |x| >= 0.5
        let w = 1 - Math.abs( x );
        let t = w * 0.5;
        const r = asinR( t ), s = Math.sqrt( t );
        if (ix >= 0x3FEF3333) {
            // |x| > 0.975
            t = PIO2_HI - (2.0 * (s + s * r) - PIO2_LO);
        } else {
            w = withLow( s, 0 );
            const c = (t - w * w) / (s + w);
            const p = 2.0 * s * r - (PIO2_LO - 2.0 * c), q = PIO4_HI - 2.0 * w;
            t = PIO4_HI - (p - q);
        }
        return hx > 0 ? t : -t;
    }

    /** acos(x), within 1 ulp (e_acos.c). */
    public static acos( x : number ) : number {
        const hx = high( x ), ix = hx & 0x7fffffff;
        if (ix >= 0x3ff00000) {
            // |x| >= 1
            if (((ix - 0x3ff00000) | low( x )) == 0) return hx > 0 ? 0 : PI + 2.0 * PIO2_LO; // acos(1) = 0, acos(-1) = pi
            return (x - x) / (x - x); // NaN
        }
        if (ix < 0x3fe00000) {
            // |x| < 0.5
            if (ix <= 0x3c600000) return PIO2_HI + PIO2_LO; // |x| < 2^-57
            const r = asinR( x * x );
            return PIO2_HI - (x - (PIO2_LO - x * r));
        }
        if (hx < 0) {
            // x < -0.5
            const z = (1 + x) * 0.5, s = Math.sqrt( z ), r = asinR( z );
            const w = r * s - PIO2_LO;
            return PI - 2.0 * (s + w);
        }
        // x > 0.5
        const z = (1 - x) * 0.5, s = Math.sqrt( z ), df = withLow( s, 0 );
        const c = (z - df * df) / (s + df), r = asinR( z );
        return 2.0 * (df + (r * s + c));
    }

    /** e^x, within 1 ulp (e_exp.c). */
    public static exp( x : number ) : number {
        let hx = high( x );
        const xsb = hx < 0 ? 1 : 0;
        hx &= 0x7fffffff;
        let hi = 0, lo = 0, k : number;
        if (hx >= 0x40862E42) {
            // |x| >= 709.78
            if (hx >= 0x7ff00000) {
                if (((hx & 0xfffff) | low( x )) != 0) return x + x; // NaN
                return xsb == 0 ? x : 0; // exp(+-inf) = inf, 0
            }
            if (x > O_THRESHOLD) return HUGE * HUGE;
            if (x < U_THRESHOLD) return TWOM1000 * TWOM1000;
        }
        // argument reduction
        if (hx > 0x3fd62e42) {
            // |x| > 0.5 ln2
            if (hx < 0x3FF0A2B2) {
                // and |x| < 1.5 ln2
                hi = xsb == 0 ? x - LN2_HI : x + LN2_HI;
                lo = xsb == 0 ? LN2_LO : -LN2_LO;
                k = 1 - xsb - xsb;
            } else {
                k = int( INVLN2 * x + (xsb == 0 ? 0.5 : -0.5) );
                const t = k;
                hi = x - t * LN2_HI; // t * ln2_hi is exact here
                lo = t * LN2_LO;
            }
            x = hi - lo;
        } else if (hx < 0x3e300000) {
            // |x| < 2^-28
            return 1 + x;
        } else k = 0;
        // x is now in the primary range
        const t = x * x;
        const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
        if (k == 0) return 1 - ((x * c) / (c - 2.0) - x);
        const y = 1 - ((lo - (x * c) / (2.0 - c)) - hi);
        if (k >= -1021) return withHigh( y, high( y ) + (k << 20) );
        return withHigh( y, high( y ) + ((k + 1000) << 20) ) * TWOM1000;
    }

    /** e^x - 1, accurate near 0, within 1 ulp (s_expm1.c). */
    public static expm1( x : number ) : number {
        let hx = high( x );
        const xsb = hx < 0;
        hx &= 0x7fffffff;
        // filter out huge and non-finite arguments
        if (hx >= 0x4043687A) {
            // |x| >= 56 ln2
            if (hx >= 0x40862E42) {
                // |x| >= 709.78
                if (hx >= 0x7ff00000) {
                    if (((hx & 0xfffff) | low( x )) != 0) return x + x; // NaN
                    return xsb ? -1.0 : x; // expm1(+-inf) = inf, -1
                }
                if (x > O_THRESHOLD) return HUGE * HUGE;
            }
            if (xsb && x + TINY < 0) return TINY - 1; // x < -56 ln2
        }
        let k : number, c = 0;
        if (hx > 0x3fd62e42) {
            // |x| > 0.5 ln2
            let hi : number, lo : number;
            if (hx < 0x3FF0A2B2) {
                // and |x| < 1.5 ln2
                if (!xsb) { hi = x - LN2_HI; lo = LN2_LO; k = 1; }
                else { hi = x + LN2_HI; lo = -LN2_LO; k = -1; }
            } else {
                k = int( INVLN2 * x + (xsb ? -0.5 : 0.5) );
                const t = k;
                hi = x - t * LN2_HI; // t * ln2_hi is exact here
                lo = t * LN2_LO;
            }
            x = hi - lo;
            c = (hi - x) - lo;
        } else if (hx < 0x3c900000) {
            // |x| < 2^-54
            return x;
        } else k = 0;
        // x is now in the primary range
        const hfx = 0.5 * x, hxs = x * hfx;
        const r1 = 1 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))));
        let t = 3.0 - r1 * hfx;
        let e = hxs * ((r1 - t) / (6.0 - x * t));
        if (k == 0) return x - (x * e - hxs); // c is 0
        e = x * (e - c) - c;
        e -= hxs;
        if (k == -1) return 0.5 * (x - e) - 0.5;
        if (k == 1) return x < -0.25 ? -2.0 * (e - (x + 0.5)) : 1 + 2.0 * (x - e);
        if (k <= -2 || k > 56) {
            // suffices to return exp(x) - 1
            const y = 1 - (e - x);
            return withHigh( y, high( y ) + (k << 20) ) - 1;
        }
        if (k < 20) {
            t = fromWords( 0x3ff00000 - (0x200000 >> k), 0 ); // 1 - 2^-k
            const y = t - (e - x);
            return withHigh( y, high( y ) + (k << 20) );
        }
        t = fromWords( (0x3ff - k) << 20, 0 ); // 2^-k
        let y = x - (e + t);
        y += 1;
        return withHigh( y, high( y ) + (k << 20) );
    }

    /** The natural logarithm, within 1 ulp (e_log.c). */
    public static log( x : number ) : number {
        let hx = high( x );
        const lx = low( x );
        let k = 0;
        if (hx < 0x00100000) {
            // x < 2^-1022
            if (((hx & 0x7fffffff) | lx) == 0) return -Infinity; // log(+-0) = -inf
            if (hx < 0) return NaN; // log(-#) = NaN
            k -= 54;
            x *= TWO54; // subnormal number, scale up x
            hx = high( x );
        }
        if (hx >= 0x7ff00000) return x + x;
        k += (hx >> 20) - 1023;
        hx &= 0x000fffff;
        let i = (hx + 0x95f64) & 0x100000;
        x = withHigh( x, hx | (i ^ 0x3ff00000) ); // normalize x or x/2
        k += i >> 20;
        const f = x - 1.0;
        if ((0x000fffff & (2 + hx)) < 3) {
            // |f| < 2^-20
            if (f == 0) {
                if (k == 0) return 0;
                const dk = k;
                return dk * LN2_HI + dk * LN2_LO;
            }
            const R = f * f * (0.5 - 0.3333333333333333 * f);
            if (k == 0) return f - R;
            const dk = k;
            return dk * LN2_HI - ((R - dk * LN2_LO) - f);
        }
        const s = f / (2.0 + f), dk = k, z = s * s;
        i = hx - 0x6147a;
        const w = z * z;
        const j = 0x6b851 - hx;
        const t1 = w * (LG2 + w * (LG4 + w * LG6));
        const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
        i |= j;
        const R = t2 + t1;
        if (i > 0) {
            const hfsq = 0.5 * f * f;
            if (k == 0) return f - (hfsq - s * (hfsq + R));
            return dk * LN2_HI - ((hfsq - (s * (hfsq + R) + dk * LN2_LO)) - f);
        }
        if (k == 0) return f - s * (f - R);
        return dk * LN2_HI - ((s * (f - R) - dk * LN2_LO) - f);
    }

    /**
     * x^y by fdlibm's e_pow.c, for every exponent, integers included: within 1 ulp (y = 2 gives x * x, as in e_pow.c).
     */
    public static pow( x : number, y : number ) : number {
        const hx = high( x ), lx = low( x ) >>> 0, hy = high( y ), ly = low( y ) >>> 0;
        let ix = hx & 0x7fffffff;
        const iy = hy & 0x7fffffff;
        // y == 0: x^0 = 1
        if ((iy | ly) == 0) return 1;
        // NaN arguments (fdlibm 5.3 and ECMAScript: 1^NaN is NaN)
        if (x != x || y != y) return x + y;
        // whether y is an odd integer (1), an even integer (2) or not an integer (0), when x < 0
        let yisint = 0;
        if (hx < 0) {
            if (iy >= 0x43400000) yisint = 2; // even integer y
            else if (iy >= 0x3ff00000) {
                const k = (iy >> 20) - 0x3ff; // exponent
                if (k > 20) {
                    const j = ly >>> (52 - k);
                    if (((j << (52 - k)) >>> 0) == ly) yisint = 2 - (j & 1);
                } else if (ly == 0) {
                    const j = iy >> (20 - k);
                    if ((j << (20 - k)) == iy) yisint = 2 - (j & 1);
                }
            }
        }
        // special values of y
        if (ly == 0) {
            if (iy == 0x7ff00000) {
                // y is +-inf
                if (((ix - 0x3ff00000) | lx) == 0) return y - y; // (+-1)^+-inf is NaN
                if (ix >= 0x3ff00000) return hy >= 0 ? y : 0; // (|x| > 1)^+-inf = inf, 0
                return hy < 0 ? -y : 0; // (|x| < 1)^-,+inf = inf, 0
            }
            if (iy == 0x3ff00000) return hy < 0 ? 1 / x : x; // y is +-1
            if (hy == 0x40000000) return x * x; // y is 2
            if (hy == 0x3fe00000 && hx >= 0) return Math.sqrt( x ); // y is 0.5, x >= +0
        }
        let ax = Math.abs( x );
        // special values of x
        if (lx == 0 && (ix == 0x7ff00000 || ix == 0 || ix == 0x3ff00000)) {
            let z = ax; // x is +-0, +-inf, +-1
            if (hy < 0) z = 1 / z; // z = 1/|x|
            if (hx < 0) {
                if (((ix - 0x3ff00000) | yisint) == 0) z = (z - z) / (z - z); // (-1)^non-int is NaN
                else if (yisint == 1) z = -z; // (x < 0)^odd = -(|x|^odd)
            }
            return z;
        }
        let n = (hx >> 31) + 1;
        // (x < 0)^(non-int) is NaN
        if ((n | yisint) == 0) return (x - x) / (x - x);
        let s = 1; // the sign of the result
        if ((n | (yisint - 1)) == 0) s = -1; // (-ve)^(odd int)
        let t1 : number, t2 : number;
        if (iy > 0x41e00000) {
            // |y| > 2^31
            if (iy > 0x43f00000) {
                // |y| > 2^64, must over/underflow
                if (ix <= 0x3fefffff) return hy < 0 ? HUGE * HUGE : TINY * TINY;
                if (ix >= 0x3ff00000) return hy > 0 ? HUGE * HUGE : TINY * TINY;
            }
            // over/underflow if x is not close to one
            if (ix < 0x3fefffff) return hy < 0 ? s * HUGE * HUGE : s * TINY * TINY;
            if (ix > 0x3ff00000) return hy > 0 ? s * HUGE * HUGE : s * TINY * TINY;
            // |1 - x| <= 2^-20: log(x) by x - x^2/2 + x^3/3 - x^4/4
            const t = ax - 1;
            const w = (t * t) * (0.5 - t * (0.3333333333333333 - t * 0.25));
            const u = IVLN2_H * t, v = t * IVLN2_L - w * IVLN2;
            t1 = withLow( u + v, 0 );
            t2 = v - (t1 - u);
        } else {
            n = 0;
            // take care of subnormal numbers
            if (ix < 0x00100000) { ax *= TWO53; n -= 53; ix = high( ax ); }
            n += (ix >> 20) - 0x3ff;
            const j = ix & 0x000fffff;
            // determine the interval
            ix = j | 0x3ff00000; // normalize ix
            let k : number;
            if (j <= 0x3988E) k = 0; // |x| < sqrt(3/2)
            else if (j < 0xBB67A) k = 1; // |x| < sqrt(3)
            else { k = 0; n += 1; ix -= 0x00100000; }
            ax = withHigh( ax, ix );
            // compute ss = s_h + s_l = (x - 1)/(x + 1) or (x - 1.5)/(x + 1.5)
            let u = ax - BP[k];
            let v = 1 / (ax + BP[k]);
            const ss = u * v;
            const s_h = withLow( ss, 0 );
            // t_h = ax + bp[k], high
            let t_h = fromWords( ((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0 );
            let t_l = ax - (t_h - BP[k]);
            const s_l = v * ((u - s_h * t_h) - s_h * t_l);
            // compute log(ax)
            let s2 = ss * ss;
            let r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
            r += s_l * (s_h + ss);
            s2 = s_h * s_h;
            t_h = withLow( 3.0 + s2 + r, 0 );
            t_l = r - ((t_h - 3.0) - s2);
            // u + v = ss * (1 + ...)
            u = s_h * t_h;
            v = s_l * t_h + t_l * ss;
            // 2/(3 log2) * (ss + ...)
            const p_h = withLow( u + v, 0 );
            const p_l = v - (p_h - u);
            const z_h = CP_H * p_h; // cp_h + cp_l = 2/(3 log2)
            const z_l = CP_L * p_h + p_l * CP + DP_L[k];
            // log2(ax) = (ss + ...) * 2/(3 log2) = n + dp_h + z_h + z_l
            const t = n;
            t1 = withLow( ((z_h + z_l) + DP_H[k]) + t, 0 );
            t2 = z_l - (((t1 - t) - DP_H[k]) - z_h);
        }
        // split up y into y1 + y2 and compute (y1 + y2) (t1 + t2)
        const y1 = withLow( y, 0 );
        const p_l = (y - y1) * t1 + y * t2;
        let p_h = y1 * t1;
        let z = p_l + p_h;
        let j = high( z );
        let i = low( z );
        if (j >= 0x40900000) {
            // z >= 1024
            if (((j - 0x40900000) | i) != 0) return s * HUGE * HUGE; // overflow
            if (p_l + OVT > z - p_h) return s * HUGE * HUGE; // overflow
        } else if ((j & 0x7fffffff) >= 0x4090cc00) {
            // z <= -1075
            if (((j - (0xc090cc00 | 0)) | i) != 0) return s * TINY * TINY; // underflow
            if (p_l <= z - p_h) return s * TINY * TINY; // underflow
        }
        // compute 2^(p_h + p_l)
        i = j & 0x7fffffff;
        let k = (i >> 20) - 0x3ff;
        n = 0;
        if (i > 0x3fe00000) {
            // if |z| > 0.5, set n = [z + 0.5]
            n = j + (0x00100000 >> (k + 1));
            k = ((n & 0x7fffffff) >> 20) - 0x3ff; // new k for n
            const t = fromWords( n & ~(0x000fffff >> k), 0 );
            n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
            if (j < 0) n = -n;
            p_h -= t;
        }
        const t = withLow( p_l + p_h, 0 );
        const u = t * LG2_H;
        const v = (p_l - (t - p_h)) * LOG2 + t * LG2_L;
        z = u + v;
        const w = v - (z - u);
        const tt = z * z;
        const r1 = z - tt * (P1 + tt * (P2 + tt * (P3 + tt * (P4 + tt * P5))));
        const r = (z * r1) / (r1 - 2) - (w + z * w);
        z = 1 - (r - z);
        j = high( z );
        j += n << 20;
        if ((j >> 20) <= 0) z = scalbn( z, n ); // subnormal output
        else z = withHigh( z, j );
        return s * z;
    }

    /** sqrt(x^2 + y^2) without undue overflow or underflow, within 1 ulp (e_hypot.c). */
    public static hypot2( x : number, y : number ) : number {
        let ha = high( x ) & 0x7fffffff, hb = high( y ) & 0x7fffffff;
        // fdlibm clears the sign by rewriting the high word; Math.abs gives the same bits.
        let a : number, b : number;
        if (hb > ha) { a = Math.abs( y ); b = Math.abs( x ); const j = ha; ha = hb; hb = j; } else { a = Math.abs( x ); b = Math.abs( y ); }
        if ((ha - hb) > 0x3c00000) return a + b; // x/y > 2^60
        if (ha > 0x5f300000 || hb < 0x20b00000) return hypotScaled( a, b, ha, hb ); // a > 2^500 or b < 2^-500
        return hypotMedium( a, b, ha, hb );
    }

    /**
     * The Euclidean norm of the arguments, as Math.hypot: an infinite argument gives +inf even beside a NaN. Two
     * arguments are fdlibm's e_hypot.c; more are folded pairwise from the left, hypot(hypot(a, b), c), each step within
     * 1 ulp.
     */
    public static hypot( ...values : Array<number> ) : number {
        // One pass folds and watches for an infinity; a fold that met one is thrown away, as fdlibm's order would be.
        let r = 0, inf = false;
        for (let k = 0; k < values.length; k++) {
            const v = values[k]; // read as the port before did: a missing argument gives NaN, a null one 0
            if (v == Infinity || v == -Infinity) inf = true;
            r = k == 0 ? Math.abs( v ) : Fdlibm.hypot2( r, v );
        }
        return inf ? Infinity : r;
    }

    /** tanh(x), within 1 ulp (s_tanh.c). */
    public static tanh( x : number ) : number {
        const jx = high( x ), ix = jx & 0x7fffffff;
        if (ix >= 0x7ff00000) return jx >= 0 ? 1 / x + 1 : 1 / x - 1; // x is inf or NaN
        let z : number;
        if (ix < 0x40360000) {
            // |x| < 22
            if (ix < 0x3c800000) return x * (1 + x); // |x| < 2^-55
            if (ix >= 0x3ff00000) {
                // |x| >= 1
                const t = Fdlibm.expm1( 2 * Math.abs( x ) );
                z = 1 - 2 / (t + 2);
            } else {
                const t = Fdlibm.expm1( -2 * Math.abs( x ) );
                z = -t / (t + 2);
            }
        } else z = 1 - TINY; // |x| >= 22, return +-1
        return jx >= 0 ? z : -z;
    }
}
