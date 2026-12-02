#!/usr/bin/env node
// Fuzz test of the Boolean operations (#250, stage 1 of the plan in the root cause analysis of 2026-12-02).
//
// Two solids from a fixed library are posed against each other, at random and at the poses that break kernels
// (coordinate axes, multiples of 15 degrees, a hair off them, faces flush), and each case is evaluated as union,
// intersection and both differences. A case passes when every operation:
//   - finishes without throwing, with a verdict other than "visual";
//   - gives a closed 2-manifold result mesh and a closed 2-manifold print mesh;
//   - keeps the volume identities on the exact shells (Graph.massProperties):
//       V(A ∪ B) + V(A ∩ B) = V(A) + V(B),   V(A − B) = V(A) − V(A ∩ B),   V(B − A) = V(B) − V(A ∩ B),
//     to `--rel` of the larger operand's volume (1e-4 by default: the integration itself is off by up to 1e-4 on a
//     cylinder, measured 2026-12-02).
// Failing cases are written as graph documents to `--out` and summed up by pair and by check.
//
// The cases are drawn from a seeded generator, so a run is repeatable: `--seed`, `--cases`.
//
//   npm run build && node scripts/fuzz-booleans.mjs --cases 200 --seed 1 --out scratch/fuzz
//   node scripts/fuzz-booleans.mjs --only sphere/box --cases 50
//   node scripts/fuzz-booleans.mjs --replay scratch/fuzz/case-17.json

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire( import.meta.url );

const arg = ( name, fallback ) => {
    const i = process.argv.indexOf( "--" + name );
    return i >= 0 ? process.argv[i + 1] : fallback;
};
const LIB = arg( "lib", new URL( "../dist/index.js", import.meta.url ).pathname );
const { Graph } = require( path.resolve( LIB ) );
const CASES = Number( arg( "cases", "100" ) );
const SEED = Number( arg( "seed", "1" ) );
const REL = Number( arg( "rel", "1e-4" ) );
const OUT = arg( "out", "" );
const ONLY = arg( "only", "" );
const REPLAY = arg( "replay", "" );
const DEGENERATE = Number( arg( "degenerate", "0.6" ) );

// mulberry32: a small seeded generator, so a case number names the same case on every machine
function generator( seed ) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul( t ^ (t >>> 15), t | 1 );
        t ^= t + Math.imul( t ^ (t >>> 7), t | 61 );
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// The library: each solid centred on the origin, about 10 to 20 mm across, with its "flush" offsets (the
// distances from its centre to its planar faces along x, y, z, which put another solid's face on one of them).
const P = ( x, y ) => [x, y];
const path2 = pts => ({ kind : "path", start : pts[0], segments : pts.slice( 1 ).concat( [pts[0]] ).map( p => ({ type : "line", to : p }) ) });
const move = ( of, x, y, z ) => ({ type : "transform/move", in : { of : "@" + of, x, y, z } });
const LIBRARY = {
    box : { nodes : { s : { type : "primitive/box", in : { width : 10, depth : 10, height : 10 } }, o : move( "s", 0, 0, -5 ) }, flush : [5, 5, 5] },
    slab : { nodes : { s : { type : "primitive/box", in : { width : 16, depth : 12, height : 4 } }, o : move( "s", 0, 0, -2 ) }, flush : [8, 6, 2] },
    cylinder : { nodes : { s : { type : "primitive/cylinder", in : { radius : 3, height : 20 } }, o : move( "s", 0, 0, -10 ) }, flush : [3, 3, 10] },
    disc : { nodes : { s : { type : "primitive/cylinder", in : { radius : 7, height : 3 } }, o : move( "s", 0, 0, -1.5 ) }, flush : [7, 7, 1.5] },
    sphere : { nodes : { o : { type : "primitive/sphere", in : { radius : 6 } } }, flush : [6, 6, 6] },
    cone : { nodes : { s : { type : "primitive/cone", in : { radius : 6, height : 12, top_radius : 0 } }, o : move( "s", 0, 0, -6 ) }, flush : [6, 6, 6] },
    torus : { nodes : { o : { type : "primitive/torus", in : { major : 7, minor : 2.5, minor_z : 2.5 } } }, flush : [9.5, 9.5, 2.5] },
    capsule : { nodes : { s : { type : "primitive/capsule", in : { radius : 3, length : 12 } } , o : move( "s", 0, 0, 0 ) }, flush : [3, 3, 6] },
    groove : { nodes : { s : { type : "profile/extrude", in : { profile : { outer : path2( [P( -2.4, -4.1 ), P( 2.4, -4.1 ), P( 2.4, -3.5 ), P( 6.9, 1 ), P( -6.9, 1 ), P( -2.4, -3.5 )] ) }, height : 16 } }, o : move( "s", 0, 0, -8 ) }, flush : [6.9, 4.1, 8] },
    pointed : { nodes : { s : { type : "profile/revolve", in : { profile : { outer : path2( [P( 0, -4.1 ), P( 2.4, -4.1 ), P( 2.4, -3.5 ), P( 7.9, 2 ), P( 0, 2 )] ) } } }, o : move( "s", 0, 0, 0 ) }, flush : [7.9, 7.9, 4.1] },
};

// A pose for the second solid: turned about z, then x, then z (Euler angles), then moved.
const STEPS = [0, 15, 30, 45, 60, 90, 120, 135, 180, 270];
function pose( rnd, a, b ) {
    const degenerate = rnd() < DEGENERATE;
    const angle = () => {
        if (!degenerate) return +(rnd() * 360).toFixed( 3 );
        const base = STEPS[Math.floor( rnd() * STEPS.length )];
        const r = rnd();
        // a hair off a special angle is where a snap or a tolerance test fails
        return r < 0.5 ? base : r < 0.75 ? base + 1e-7 : base - 1e-4;
    };
    const turns = [angle(), angle(), angle()];
    const offset = i => {
        if (degenerate && rnd() < 0.5) {
            // flush: a face of B on a face of A, or a centre on a face
            const s = rnd() < 0.5 ? 1 : -1, r = rnd();
            return s * (r < 0.4 ? LIBRARY[a].flush[i] + LIBRARY[b].flush[i] : r < 0.7 ? LIBRARY[a].flush[i] : 0);
        }
        return +((rnd() * 2 - 1) * LIBRARY[a].flush[i]).toFixed( 3 );
    };
    return { turns, move : [offset( 0 ), offset( 1 ), offset( 2 )], degenerate };
}

function document( a, b, p, op ) {
    const nodes = {};
    for (const [k, n] of Object.entries( LIBRARY[a].nodes )) nodes["a_" + k] = rename( n, "a_" );
    for (const [k, n] of Object.entries( LIBRARY[b].nodes )) nodes["b_" + k] = rename( n, "b_" );
    nodes.t1 = { type : "transform/rotate", in : { of : "@b_o", axis : "z", degrees : p.turns[0] } };
    nodes.t2 = { type : "transform/rotate", in : { of : "@t1", axis : "x", degrees : p.turns[1] } };
    nodes.t3 = { type : "transform/rotate", in : { of : "@t2", axis : "z", degrees : p.turns[2] } };
    nodes.B = move( "t3", ...p.move );
    nodes.A = { type : "transform/move", in : { of : "@a_o", x : 0, y : 0, z : 0 } };
    const ops = {
        union : { type : "boolean/union", in : { a : "@A", b : "@B" } },
        union_ba : { type : "boolean/union", in : { a : "@B", b : "@A" } },
        common : { type : "boolean/intersection", in : { a : "@A", b : "@B" } },
        common_ba : { type : "boolean/intersection", in : { a : "@B", b : "@A" } },
        a_minus_b : { type : "boolean/difference", in : { from : "@A", minus : "@B" } },
        b_minus_a : { type : "boolean/difference", in : { from : "@B", minus : "@A" } },
    };
    nodes.r = ops[op];
    return { version : 2, meta : { name : `fuzz ${a}/${b} ${op}`, description : JSON.stringify( p ) }, nodes, outputs : { out : "@r" } };
}
function rename( n, prefix ) {
    const c = JSON.parse( JSON.stringify( n ) );
    if (c.in?.of) c.in.of = "@" + prefix + c.in.of.slice( 1 );
    return c;
}

const OPS = ["union", "union_ba", "common", "common_ba", "a_minus_b", "b_minus_a"];

// one operation: its exact volume, or the reason it fails
function run( doc ) {
    const g = new Graph();
    try {
        const r = g.evaluate( doc, { mesh : "print" } );
        const res = r.result.mesh.checkClosedManifold();
        const exp = r.export?.mesh ? r.export.mesh.checkClosedManifold() : { closedManifold : false };
        // an empty result (solids that only touch, or do not meet) is no failure by itself: whether it should be empty is
        // what the volume identities check. Its verdict says "the volume is not positive" (visual), which is right for it.
        const empty = r.result.mesh.vertices.length == 0 || r.result.mesh.triangles.length == 0;
        const fails = [];
        let volume = 0;
        if (!empty) volume = massOf( g, r, fails );
        if (!empty && r.verdict.kind == "visual") fails.push( "visual" );
        if (!empty && !res.closedManifold) fails.push( "open result" );
        if (!empty && !exp.closedManifold) fails.push( "open print" );
        return { volume, verdict : r.verdict.kind, fails, empty };
    } catch (e) {
        const m = String( e?.message ?? e );
        // an intersection of solids that do not meet may be reported as empty
        if (/empty|no solid|nothing/i.test( m )) return { volume : 0, verdict : "empty", fails : [], empty : true };
        return { volume : NaN, verdict : "throw", fails : ["throw: " + m.slice( 0, 90 )], empty : false };
    }
}

// the exact volume, integrated on the shell; a shell the integration cannot measure is a failure of its own
function massOf( g, r, fails ) {
    try {
        return g.massProperties( r ).volume;
    } catch (e) {
        fails.push( "mass: " + String( e?.message ?? e ).slice( 0, 60 ) );
        return NaN;
    }
}

const volumes = {};
function volumeOf( name ) {
    if (volumes[name] == null) {
        const nodes = {};
        for (const [k, n] of Object.entries( LIBRARY[name].nodes )) nodes[k] = n;
        const g = new Graph(), r = g.evaluate( { version : 2, nodes, outputs : { out : "@o" } } );
        volumes[name] = massOf( g, r, [] );
    }
    return volumes[name];
}

function check( a, b, p ) {
    const v = {}, fails = [];
    for (const op of OPS) {
        const r = run( document( a, b, p, op ) );
        v[op] = r.volume;
        for (const f of r.fails) fails.push( op + ": " + f );
    }
    const VA = volumeOf( a ), VB = volumeOf( b ), scale = Math.max( VA, VB );
    const identities = [
        ["union+common", v.union + v.common - VA - VB],
        ["A-B", v.a_minus_b - (VA - v.common)],
        ["B-A", v.b_minus_a - (VB - v.common)],
        ["union order", v.union - v.union_ba],
        ["common order", v.common - v.common_ba],
    ];
    let worst = 0;
    for (const [name, d] of identities) {
        if (!Number.isFinite( d )) continue;
        const rel = Math.abs( d ) / scale;
        worst = Math.max( worst, rel );
        if (rel > REL) fails.push( `${name} off by ${rel.toExponential( 1 )}` );
    }
    return { fails, worst, volumes : v };
}

const names = Object.keys( LIBRARY );
const pairs = [];
for (const a of names) for (const b of names) if (a <= b && (ONLY == "" || ONLY == `${a}/${b}` || ONLY == a || ONLY == b)) pairs.push( [a, b] );

if (REPLAY) {
    const c = JSON.parse( fs.readFileSync( REPLAY, "utf8" ) );
    const r = check( c.a, c.b, c.pose );
    console.log( JSON.stringify( { a : c.a, b : c.b, pose : c.pose, ...r }, null, 1 ) );
    process.exit( r.fails.length ? 1 : 0 );
}

if (OUT) fs.mkdirSync( OUT, { recursive : true } );
const rnd = generator( SEED );
const byPair = {}, byCheck = {};
let failed = 0;
const t0 = Date.now();
for (let i = 0; i < CASES; i++) {
    const [a, b] = pairs[Math.floor( rnd() * pairs.length )];
    const p = pose( rnd, a, b );
    const r = check( a, b, p );
    const key = `${a}/${b}`;
    byPair[key] ??= { cases : 0, failed : 0 };
    byPair[key].cases++;
    if (r.fails.length) {
        failed++;
        byPair[key].failed++;
        for (const f of r.fails) {
            const k = f.replace( /off by .*/, "off" ).replace( /^throw: (.{0,40}).*/, "throw: $1" );
            byCheck[k] = (byCheck[k] ?? 0) + 1;
        }
        if (OUT) fs.writeFileSync( path.join( OUT, `case-${i}.json` ), JSON.stringify( { seed : SEED, i, a, b, pose : p, fails : r.fails, volumes : r.volumes,
            document : document( a, b, p, "union" ) }, null, 1 ) );
    }
    console.log( `${String( i ).padStart( 4 )} ${key.padEnd( 18 )} ${p.degenerate ? "D" : "R"} ${r.fails.length ? "FAIL " + r.fails.join( "; " ) : "ok"}  (worst ${r.worst.toExponential( 1 )})` );
}
console.log( `\n${CASES - failed}/${CASES} cases pass (seed ${SEED}, ${((Date.now() - t0) / 1000).toFixed( 0 )} s)` );
console.log( "by pair:" );
for (const [k, s] of Object.entries( byPair ).sort()) console.log( `  ${k.padEnd( 18 )} ${s.cases - s.failed}/${s.cases}` );
console.log( "by check:" );
for (const [k, n] of Object.entries( byCheck ).sort( (x, y) => y[1] - x[1] )) console.log( `  ${String( n ).padStart( 4 )}  ${k}` );
process.exit( failed ? 1 : 0 );
