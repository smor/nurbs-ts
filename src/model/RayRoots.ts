import { RAY_ROOT_RESOLUTION } from "../core/Constants.js";

/** The highest degree `RayRoots.solve` takes: a revolution's crossing polynomial (a cubic's square times a quadratic). */
const RAY_ROOT_DEGREE = 6;

/**
 * The most steps one root is closed in with: Newton's steps kept inside the bracket, a halving where a step would leave
 * it. Newton's steps double the digits once near the root; the halvings alone (a double root, where Newton's steps
 * only halve the error) reach 2^-48 of [0, 1], 3.6e-15, below a float64's step there.
 */
const RAY_ROOT_STEPS = 48;

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "RayRoots: an index past the end of a list" );
    return x;
}
function at<T>( a : ArrayLike<T>, i : number ) : T { return need( a[i] ); }

// the value at x of level k's polynomial in `d` (the k-th derivative of the degree-n polynomial, its coefficients from
// index 7k), by Horner's rule
function value( d : ArrayLike<number>, k : number, n : number, x : number ) : number {
    let y = 0;
    for (let i = n - k; i >= 0; i--) y = y * x + at( d, 7 * k + i );
    return y;
}

// The root in [a, b] of level k's polynomial, which is monotone there and changes sign (fa is its value at a): Newton's
// steps from the middle, each kept inside the bracket, which shrinks to the side the sign gives (a step that would leave
// it is a halving instead), until a step is below RAY_ROOT_RESOLUTION or RAY_ROOT_STEPS are taken. A point where the
// value is exactly 0 is the root, and is returned at once: the bracket's end moves onto it, Newton's next point is the
// point itself, which is not strictly inside, and the halvings that would follow walk away from the root.
function bracketed( d : ArrayLike<number>, k : number, n : number, a : number, b : number, fa : number ) : number {
    let x = 0.5 * (a + b);
    for (let it = 0; it < RAY_ROOT_STEPS; it++) {
        const f = value( d, k, n, x ), g = value( d, k + 1, n, x );
        if (f == 0) return x;
        if ((f > 0) == (fa > 0)) a = x; else b = x;
        let next = x - f / g;
        if (!(next > a && next < b)) next = 0.5 * (a + b);
        const step = Math.abs( next - x );
        x = next;
        if (step <= RAY_ROOT_RESOLUTION) break;
    }
    // one more Newton step, kept inside the bracket: the last step's error is squared once more (next to a second root,
    // 1e-6 away, the error after a step of 1e-7 is still 1e-8, since Newton's constant p''/2p' is 1e6 there)
    const f = value( d, k, n, x ), g = value( d, k + 1, n, x ), next = x - f / g;
    return next >= a && next <= b ? next : x;
}

/**
 * The roots in [0, 1] of the polynomial p(x) = c[0] + c[1] x + … + c[n] x^n (n from 1 to 6), each where p changes sign
 * (`p > 0` differs either side), in increasing order, written to `roots`. A root where p only touches zero comes as none
 * or as two equal roots, as the rounding of p falls (an even count either way, so a ray's parity is kept); and
 * in `turns` the points of (0, 1) where p' changes sign, which split [0, 1] into intervals where p is monotone. Returns
 * the number of roots. `p0` and `p1` are p(0) and p(1), given by the caller (a polynomial from Bernstein coefficients
 * has them exactly as its end coefficients, which the power form's sum rounds).
 *
 * C. Yuksel, "High-Performance Polynomial Root Finding for Graphics", Proc. ACM Comput. Graph. Interact. Tech. 5(3),
 * HPG 2022: the roots of p^(n-1) (linear) split [0, 1] into intervals where p^(n-2) is monotone, so each holds at most
 * one of its roots, found by Newton's steps kept inside the bracket; those split the interval for p^(n-3), and so on
 * down to p. No root is missed however close two are (a sampling search misses a pair between two samples), and each
 * is found to the float's precision (a bisection from samples stops where its count of halvings ends). The shader's
 * `raySolve` is this, line for line.
 */
function solve( c : ArrayLike<number>, n : number, p0 : number, p1 : number, roots : Array<number>, turns : Array<number> ) : number {
    if (!(n >= 1 && n <= RAY_ROOT_DEGREE)) throw new Error( `RayRoots: a polynomial of degree ${String( n )} (1 to ${String( RAY_ROOT_DEGREE )})` );
    // the derivatives' coefficients, level k from index 7k
    const d : Array<number> = new Array<number>( 7 * (n + 1) ).fill( 0 );
    for (let i = 0; i <= n; i++) d[i] = at( c, i );
    for (let k = 1; k <= n; k++) for (let i = 0; i <= n - k; i++) d[7 * k + i] = (i + 1) * at( d, 7 * (k - 1) + i + 1 );
    let found : Array<number> = [];
    turns.length = 0;
    // level n - 1 down to 0: the intervals between the roots of the level above
    for (let k = n - 1; k >= 0; k--) {
        const next : Array<number> = [];
        let a = 0, fa = k == 0 ? p0 : value( d, k, n, 0 );
        for (let m = 0; m <= found.length; m++) {
            const b = m < found.length ? at( found, m ) : 1, fb = m < found.length ? value( d, k, n, b ) : k == 0 ? p1 : value( d, k, n, 1 );
            if ((fa > 0) != (fb > 0)) next.push( bracketed( d, k, n, a, b, fa ) );
            a = b;
            fa = fb;
        }
        if (k == 1) for (const x of next) turns.push( x );
        found = next;
    }
    roots.length = 0;
    for (const x of found) roots.push( x );
    return roots.length;
}

/**
 * The shader's root finder, `RayRoots.solve` line for line: the caller writes the polynomial's coefficients to
 * `rrD[0 .. n]`, calls `raySolve( n, p0, p1 )`, and reads `rrRoots[0 .. rrCount - 1]` and `rrTurns[0 .. rrTurnCount - 1]`.
 */
const GLSL = `
const int RAY_ROOT_STEPS = ${String( RAY_ROOT_STEPS )};
const float RAY_ROOT_RESOLUTION = ${String( RAY_ROOT_RESOLUTION )};
float rrD[49];
float rrRoots[6];
int rrCount;
float rrTurns[6];
int rrTurnCount;
float rayRootValue( int k, int n, float x ) {
float y = 0.0;
for (int i = 6; i >= 0; i--) { if (i <= n - k) y = y * x + rrD[7 * k + i]; }
return y;
}
float rayRootBracketed( int k, int n, float a, float b, float fa ) {
float x = 0.5 * (a + b);
for (int it = 0; it < RAY_ROOT_STEPS; it++) {
    float f = rayRootValue( k, n, x ), g = rayRootValue( k + 1, n, x );
    if (f == 0.0) return x;
    if ((f > 0.0) == (fa > 0.0)) a = x; else b = x;
    float next = x - f / g;
    if (!(next > a && next < b)) next = 0.5 * (a + b);
    float step = abs( next - x );
    x = next;
    if (step <= RAY_ROOT_RESOLUTION) break;
}
float f = rayRootValue( k, n, x ), g = rayRootValue( k + 1, n, x ), next = x - f / g;
return next >= a && next <= b ? next : x;
}
int raySolve( int n, float p0, float p1 ) {
for (int k = 1; k <= 6; k++) { if (k > n) break; for (int i = 0; i <= 6; i++) { if (i > n - k) break; rrD[7 * k + i] = float( i + 1 ) * rrD[7 * (k - 1) + i + 1]; } }
float found[6];
int count = 0;
rrTurnCount = 0;
for (int k = 5; k >= 0; k--) {
    if (k > n - 1) continue;
    float next[6];
    int nc = 0;
    float a = 0.0, fa = k == 0 ? p0 : rayRootValue( k, n, 0.0 );
    for (int m = 0; m <= 6; m++) {
        if (m > count) break;
        float b = m < count ? found[m] : 1.0;
        float fb = m < count ? rayRootValue( k, n, b ) : k == 0 ? p1 : rayRootValue( k, n, 1.0 );
        if ((fa > 0.0) != (fb > 0.0) && nc < 6) { next[nc] = rayRootBracketed( k, n, a, b, fa ); nc++; }
        a = b;
        fa = fb;
    }
    if (k == 1) { for (int m = 0; m < 6; m++) { if (m >= nc) break; rrTurns[m] = next[m]; } rrTurnCount = nc; }
    for (int m = 0; m < 6; m++) { if (m >= nc) break; found[m] = next[m]; }
    count = nc;
}
for (int m = 0; m < 6; m++) { if (m >= count) break; rrRoots[m] = found[m]; }
rrCount = count;
return count;
}
`;

/**
 * The shader's root finder for one degree n (#650 slice 7b): `raySolve<n>( p0, p1 )`, `raySolve`'s steps written out with
 * the polynomial's coefficients and their derivatives in variables, so that a GPU keeps them in registers, and each
 * level's intervals in a loop that calls its bracketed root once (the compiler copies a function at each call: written
 * out interval by interval, a revolution's program took 1.7 times as long to compile). It draws faster but compiles
 * longer than the generic one (a revolution's program about 2 s more on a recent laptop GPU), so a plan's first program
 * keeps the generic one and its `fast` program calls this (`RayPlans.plan`). The generic `raySolve` keeps them in arrays indexed by
 * counts known only at run time, which a GPU keeps in memory (NVIDIA, "CUDA C++ Best Practices Guide", "Local memory");
 * C. Yuksel's own GPU code is likewise a template on the degree (HPG 2022). The operations are the same, in the same
 * order: the same Horner steps (the generic one's first step, 0 x + c, is c exactly for an x in [0, 1]), the same
 * brackets, Newton steps and stops, so the roots are the same, bit for bit (the ray pictures with and without it are
 * held equal byte for byte, testRayDraw). Reads `rrD[0 .. n]`; writes `rrRoots`, `rrCount`, `rrTurns` and `rrTurnCount`
 * as `raySolve` does (not `rrD`'s derivative rows, which nothing reads after a solve). Needs `GLSL` first.
 */
function glslFor( n : number ) : string {
    if (!(Number.isInteger( n ) && n >= 2 && n <= RAY_ROOT_DEGREE)) throw new Error( `RayRoots: a solver of degree ${String( n )} (2 to ${String( RAY_ROOT_DEGREE )})` );
    const N = String( n ), c = ( k : number, i : number ) => `c${String( k )}_${String( i )}`;
    // level k's value at x, as rayRootValue: from the top coefficient down
    const horner = ( k : number, x : string ) : string => {
        let s = c( k, n - k );
        for (let i = n - k - 1; i >= 0; i--) s = `(${s}) * ${x} + ${c( k, i )}`;
        return s;
    };
    // the coefficients of levels k and k + 1, as a bracketed root reads them
    const names = ( k : number ) : Array<string> => {
        const out : Array<string> = [];
        for (let kk = k; kk <= Math.min( k + 1, n ); kk++) for (let i = 0; i <= n - kk; i++) out.push( c( kk, i ) );
        return out;
    };
    const lines : Array<string> = [];
    for (let k = 0; k < n; k++) {
        lines.push( `float raySolve${N}Bracketed${String( k )}( float a, float b, float fa, ${names( k ).map( x => `float ${x}` ).join( ", " )} ) {`,
            "float x = 0.5 * (a + b);",
            "for (int it = 0; it < RAY_ROOT_STEPS; it++) {",
            `    float f = ${horner( k, "x" )}, g = ${horner( k + 1, "x" )};`,
            "    if (f == 0.0) return x;",
            "    if ((f > 0.0) == (fa > 0.0)) a = x; else b = x;",
            "    float next = x - f / g;",
            "    if (!(next > a && next < b)) next = 0.5 * (a + b);",
            "    float step = abs( next - x );",
            "    x = next;",
            "    if (step <= RAY_ROOT_RESOLUTION) break;",
            "}",
            `float f = ${horner( k, "x" )}, g = ${horner( k + 1, "x" )}, next = x - f / g;`,
            "return next >= a && next <= b ? next : x;",
            "}" );
    }
    lines.push( `int raySolve${N}( float p0, float p1 ) {` );
    for (let i = 0; i <= n; i++) lines.push( `float ${c( 0, i )} = rrD[${String( i )}];` );
    for (let k = 1; k <= n; k++) for (let i = 0; i <= n - k; i++) lines.push( `float ${c( k, i )} = float( ${String( i + 1 )} ) * ${c( k - 1, i + 1 )};` );
    lines.push( "float found[6];", "int count = 0;", "rrTurnCount = 0;" );
    // each level once, its intervals in a loop: one call of its bracketed root, so that the compiler copies it once
    for (let k = n - 1; k >= 0; k--) {
        lines.push( "{", "float next[6];", "int nc = 0;", `float a = 0.0, fa = ${k == 0 ? "p0" : horner( k, "0.0" )};`,
            `for (int m = 0; m <= ${String( n - 1 - k )}; m++) {`,
            "    if (m > count) break;",
            "    float b = m < count ? found[m] : 1.0;",
            `    float fb = m < count ? ${horner( k, "b" )} : ${k == 0 ? "p1" : horner( k, "1.0" )};`,
            `    if ((fa > 0.0) != (fb > 0.0) && nc < 6) { next[nc] = raySolve${N}Bracketed${String( k )}( a, b, fa, ${names( k ).join( ", " )} ); nc++; }`,
            "    a = b;",
            "    fa = fb;",
            "}" );
        if (k == 1) lines.push( "for (int m = 0; m < 6; m++) { if (m >= nc) break; rrTurns[m] = next[m]; }", "rrTurnCount = nc;" );
        lines.push( "for (int m = 0; m < 6; m++) { if (m >= nc) break; found[m] = next[m]; }", "count = nc;", "}" );
    }
    lines.push( "for (int m = 0; m < 6; m++) { if (m >= count) break; rrRoots[m] = found[m]; }", "rrCount = count;", "return count;", "}" );
    return lines.join( "\n" ) + "\n";
}

/**
 * Every root of a polynomial of degree up to 6 on [0, 1], with no sampling: C. Yuksel's method (HPG 2022), in TypeScript
 * (`solve`) and in GLSL ES 3.00 (`GLSL`), the same steps, for the ray caster's crossings with curved shapes (#650,
 * slice 3).
 */
export const RayRoots = Object.freeze( { RAY_ROOT_DEGREE, RAY_ROOT_STEPS, solve, GLSL, glslFor } );
