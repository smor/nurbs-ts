import { DESCRIBE_ZERO } from "../core/Constants.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Canonical, type Affine, type CanonicalForm, type CanonicalMesh, type CanonicalShape } from "./Canonical.js";
import type { ModelPreview } from "./Model.js";

/**
 * One operand of a preview, ready to draw: its display mesh (the same object while `meshKey` stays the same, so a
 * drawing uploads it once), and how the mesh is placed: a vertex u goes to
 * `matrix · (u.x · k · scale.x, u.y · k · scale.y, u.z · scale.z, 1)`, `k = taper[0] + (taper[1] - taper[0]) · u.z`,
 * with `matrix` a 4x4 in column-major order (WebGL's).
 */
export interface PreviewPlanLeaf { name : string, meshKey : string, mesh : CanonicalMesh, matrix : Float32Array, scale : [number, number, number], taper : [number, number] }

/**
 * A preview as plain data for a drawing adapter (#497), which needs no kernel code to draw it:
 *
 * * `key` names the program: while it stays the same (the same kinds of leaves, in the same number, with the same
 *   expression, and prisms with as many points), a change is new numbers in `rows`, `values` and the leaves'
 *   placements, and a prism's mesh when its outline changed;
 * * `glsl` is GLSL ES 3.00 for a fragment shader: the uniforms `uPreviewRows` and `uPreviewValues` (arrays of vec4,
 *   `rows.length / 4` and `values.length / 4` long) and the function `int previewKept( int own, vec3 p )`, which
 *   says what becomes of a fragment of leaf `own` at the point p of the model's frame, as `Canonical.kept` does:
 *   0 dropped, 1 kept, -1 kept with its normal turned over;
 * * `rows`: for each leaf, the three rows of the map from the model's frame to its formula's frame;
 * * `values`: the leaves' packed values, one after the other (`CanonicalPacked`).
 */
export interface PreviewPlan { key : string, glsl : string, rows : Float32Array, values : Float32Array, leaves : Array<PreviewPlanLeaf>, unsupported? : undefined,
    /**
     * With `trace` (the exact view's experiment): GLSL that follows `glsl`, with `void previewTrace( vec3 o, vec3 d )`,
     * which leaves in the globals `gT`, `gN` and `gLeaf` the nearest point of the part on the ray o + t d (t, the
     * normal in the model's frame, unnormalised and of either sign, and the leaf; gT 1e30 when the ray misses).
     */
    trace? : string,
    /**
     * With `dataTexture`, when the numbers pass `maxVectors`: `glsl` reads `rows` then `values` from the RGBA float
     * texture `uPreviewData` (`PREVIEW_DATA_WIDTH` texels a row) instead of the two uniform arrays.
     */
    texture? : true }

/** What a plan is made with. */
export interface PreviewPlanOptions {
    /** How far a prism's display mesh may be from its arcs, in mm (the view's tolerance). */
    tolerance : number;
    /** The plan before, whose meshes are kept where their keys are the same. */
    previous? : PreviewPlan;
    /**
     * How many vec4 of uniforms the plan may take (200 when left out: WebGL 2 promises a fragment shader 224, and the
     * drawing's own take a few). A tree that needs more gives no plan, and says so.
     */
    maxVectors? : number;
    /** Cast rays instead of drawing display meshes: the plan carries `trace`, and no leaf has a mesh made (`leaves` is empty). */
    trace? : boolean;
    /**
     * With `trace`: the drawing can read the numbers from a texture, so a plan past `maxVectors` is made all the same,
     * with `texture` set (a shelf of many parts).
     */
    dataTexture? : boolean;
}

/** The width of the texture a plan's numbers are read from (`PreviewPlan.texture`), in texels. */
export const PREVIEW_DATA_WIDTH = 1024;
// how much an operand's box is grown before rays and points are tested against it, as a share of its diagonal, and at
// least BOX_PAD_MIN mm: a point on the shape's own boundary is never culled by rounding
const BOX_PAD = 1e-4, BOX_PAD_MIN = 1e-3;

// The plan's GLSL with its numbers read from a texture: each read of the two uniform arrays, `uPreviewRows[i]` and
// `uPreviewValues[i]`, becomes a texel fetch (the brackets matched, so an index may itself index an array)
function textured( glsl : string, rowVectors : number ) : string {
    let out = glsl.replace( /uniform vec4 uPreviewRows\[\d+\];\nuniform vec4 uPreviewValues\[\d+\];\n/,
        `uniform highp sampler2D uPreviewData;\nvec4 previewDatum( int i ) { return texelFetch( uPreviewData, ivec2( i % ${String( PREVIEW_DATA_WIDTH )}, i / ${String( PREVIEW_DATA_WIDTH )} ), 0 ); }\n` );
    for (const [name, add] of [["uPreviewRows", ""], ["uPreviewValues", ` + ${String( rowVectors )}`]] as const) {
        let at = out.indexOf( name + "[" );
        while (at >= 0) {
            let depth = 0, end = at + name.length;
            for (; end < out.length; end++) {
                if (out[end] == "[") depth++;
                else if (out[end] == "]" && --depth == 0) break;
            }
            out = `${out.slice( 0, at )}previewDatum( (${out.slice( at + name.length + 1, end )})${add} )${out.slice( end + 1 )}`;
            at = out.indexOf( name + "[", at );
        }
    }
    return out;
}

// Each leaf's box in the model's frame (its shape's box placed by its matrix), grown by BOX_PAD; and the islands of a
// union: its operands, those whose boxes meet merged, each with its leaves and the box round them. A ray meets an
// island's solid only inside its box, and a point of an island's box is in no other island's leaves.
function boxesAndIslands( tree : Extract<ModelPreview, { leaves : unknown }> ) : { boxes : Array<{ min : [number, number, number], max : [number, number, number] }>, islands : Array<Array<number>> } {
    const boxes = tree.leaves.map( l => {
        const b = Canonical.placedBox( l.matrix, Canonical.box( l.shape ) );
        if (![...b.min, ...b.max].every( Number.isFinite )) return { min : [-1e30, -1e30, -1e30] as [number, number, number], max : [1e30, 1e30, 1e30] as [number, number, number] };
        const pad = Math.max( BOX_PAD_MIN, BOX_PAD * Math.hypot( b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2] ) );
        return { min : b.min.map( v => v - pad ) as [number, number, number], max : b.max.map( v => v + pad ) as [number, number, number] };
    } );
    const leavesOf = ( f : CanonicalForm ) : Array<number> => typeof f == "number" ? [f] : f.of.flatMap( leavesOf );
    const operands = ( f : CanonicalForm ) : Array<CanonicalForm> => typeof f != "number" && f.op == "union" ? f.of.flatMap( operands ) : [f];
    const groups = operands( tree.form ).map( leavesOf );
    const around = ( ls : Array<number> ) => ({ min : [0, 1, 2].map( i => Math.min( ...ls.map( j => boxes[j]?.min[i] ?? -1e30 ) ) ), max : [0, 1, 2].map( i => Math.max( ...ls.map( j => boxes[j]?.max[i] ?? 1e30 ) ) ) });
    const meet = ( a : ReturnType<typeof around>, b : ReturnType<typeof around> ) => [0, 1, 2].every( i => (a.min[i] ?? 0) <= (b.max[i] ?? 0) && (b.min[i] ?? 0) <= (a.max[i] ?? 0) );
    // merged until no two islands' boxes meet (a merge grows a box, which may then meet another)
    let islands = groups;
    for (let merged = true; merged && islands.length > 1;) {
        merged = false;
        const next : Array<Array<number>> = [];
        for (const g of islands) {
            const k = next.findIndex( h => meet( around( h ), around( g ) ) );
            if (k >= 0) { next[k] = [...(next[k] ?? []), ...g]; merged = true; } else next.push( g );
        }
        islands = next;
    }
    return { boxes, islands };
}

// the uniform vectors a plan may take when the caller names no limit: WebGL 2's least MAX_FRAGMENT_UNIFORM_VECTORS
// (224, OpenGL ES 3.0.6 table 6.33) less 24 for the drawing's own uniforms
const MAX_VECTORS = 200;

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "PreviewPlans: an index past the end of a list" );
    return x;
}
// an array's entry that must be there
function at( a : ArrayLike<number>, i : number ) : number { return need( a[i] ); }

const FUNCTION : { [kind in CanonicalShape["kind"]] : string } = { box : "previewBox", cylinder : "previewCylinder", cone : "previewCone", prism : "previewPrism", revolution : "previewRevolution", tube : "previewTube", extrusion : "previewExtrusion", polyhedron : "previewPolyhedron" };
// a packed shape's membership and hit functions: a tube on a rational spine has its own (TUBE_AT, TUBE_HIT)
const rationalTube = (k : { kind : string, values : ArrayLike<number> }) : boolean => k.kind == "tube" && k.values.length > 3 && at( k.values, 3 ) > 0.5;
const functionOf = (k : { kind : CanonicalShape["kind"], values : ArrayLike<number> }) : string => FUNCTION[k.kind] + (rationalTube( k ) ? "R" : "");
const hitOf = (k : { kind : CanonicalShape["kind"], values : ArrayLike<number> }) : string => HIT[k.kind] + (rationalTube( k ) ? "R" : "");
const HIT : { [kind in CanonicalShape["kind"]] : string } = { box : "previewHitBox", cylinder : "previewHitCylinder", cone : "previewHitCone", prism : "previewHitPrism", revolution : "previewHitRevolution", tube : "previewHitTube", extrusion : "previewHitExtrusion", polyhedron : "previewHitPolyhedron" };

/**
 * The ray's hits on each kind of shape, in GLSL ES 3.00 (the exact view's experiment): a ray o + t d (the model's
 * frame, d of unit length) is taken into the leaf's formula frame, every point where it crosses the shape's boundary is
 * found by formula (planes, the quadric of a cylinder or a cone, a prism's sides and arcs), and each one is offered to
 * `previewConsider`, which keeps the nearest that the part's Boolean keeps (`previewKept`, the rasterised preview's own
 * rule). No mesh: the surfaces are the formulas'. (S. D. Roth, "Ray casting for modeling solids", Computer Graphics and
 * Image Processing 18(2), 1982.)
 */
const PREVIEW_LENGTH = `
float previewLength( vec3 o, vec3 d ) {
previewGather( o, d );
float total = 0.0, prev = 0.0;
bool started = false;
for (int k = 0; k < PREVIEW_HITS; k++) {
    if (k >= hCount) break;
    int best = -1;
    float bt = 1e30;
    for (int i = 0; i < PREVIEW_HITS; i++) { if (i >= hCount) break; if (hT[i] < bt) { bt = hT[i]; best = i; } }
    if (best < 0) break;
    hT[best] = 1e30;
    if (started && bt > prev && previewInside( o + 0.5 * (prev + bt) * d )) total += bt - prev;
    prev = bt;
    started = true;
}
return total;
}
`;
// A tube's functions, written once and made twice (the exact view's experiment): x "" for a polynomial spine (each
// segment 4 vec4: its sphere, then its 4 control points' x y z on 3), x "R" for a rational one (5 vec4: the sphere, then
// the 4 homogeneous points one to a vec4). Each with its layout as constants, so that a part with no rational spine
// compiles none of the rational code: the branch, even never taken, made the vine column's shader 15 % slower.
const TUBE_AT = (x : string, rational : boolean) : string => {
    const rat = rational ? "true" : "false", st = rational ? "5" : "4";
    return `
// a tube's segment b (its control points): point, first and second derivatives at s; rational, by the quotient's rule
// (Canonical's bezier3)
void previewTubeSeg${x}( int b, float s, out vec3 c, out vec3 d, out vec3 e ) {
float u = 1.0 - s;
if (!${rat}) {
    vec4 c0 = uPreviewValues[b], c1 = uPreviewValues[b + 1], c2 = uPreviewValues[b + 2];
    vec3 q0 = c0.xyz, q1 = vec3( c0.w, c1.xy ), q2 = vec3( c1.zw, c2.x ), q3 = c2.yzw;
    c = u * u * u * q0 + 3.0 * s * u * u * q1 + 3.0 * s * s * u * q2 + s * s * s * q3;
    d = 3.0 * (u * u * (q1 - q0) + 2.0 * s * u * (q2 - q1) + s * s * (q3 - q2));
    e = 6.0 * (u * (q2 - 2.0 * q1 + q0) + s * (q3 - 2.0 * q2 + q1));
    return;
}
vec4 p0 = uPreviewValues[b], p1 = uPreviewValues[b + 1], p2 = uPreviewValues[b + 2], p3 = uPreviewValues[b + 3];
vec4 A = u * u * u * p0 + 3.0 * s * u * u * p1 + 3.0 * s * s * u * p2 + s * s * s * p3;
vec4 D = 3.0 * (u * u * (p1 - p0) + 2.0 * s * u * (p2 - p1) + s * s * (p3 - p2));
vec4 E = 6.0 * (u * (p2 - 2.0 * p1 + p0) + s * (p3 - 2.0 * p2 + p1));
c = A.xyz / A.w;
d = (D.xyz - c * D.w) / A.w;
e = (E.xyz - 2.0 * d * D.w - c * E.w) / A.w;
}
float previewTubeAt${x}( vec3 q, int at ) {
int n = int( uPreviewValues[at].x );
float r = uPreviewValues[at].y, best = 1e30;
bool first = false, last = false;
vec3 foot = q;
vec3 c, d, e;
float ub = 1e30, ahead = 1e30;
bool listed = gTubeK >= 0;
if (listed) {
    // on the march: only the segments whose grown sphere holds the point can be within the radius of it (the others are
    // farther, so a point in none is outside), and no other segment's tube is met before the ray's next sphere (ahead)
    bool any = false;
    for (int m = 0; m < PREVIEW_TUBE_LIST; m++) {
        if (m >= gTubeK) break;
        if (gTubeT < gTubeTA[m]) ahead = min( ahead, gTubeTA[m] - gTubeT );
        else if (gTubeT <= gTubeTB[m]) any = true;
    }
    if (!any) { gTubeF = 0; gTubeN = vec3( 0.0, 0.0, 1.0 ); return ahead >= 1e30 ? 1e30 : ahead * gTubeL; }
} else {
    // bounds from the segments' spheres alone: the spine is at least lbm and at most ub from q. Far from the tube (lbm
    // past the radius), lbm - r is the distance's lower bound, all a side needs (positive: outside); near it, ub skips
    // at once every segment whose sphere is farther than the nearest one could be, before any segment is searched
    float lbm = 1e30;
    for (int i = 0; i < n; i++) {
        vec4 sph = uPreviewValues[at + 1 + ${st} * i];
        float l = length( q - sph.xyz );
        lbm = min( lbm, l - sph.w ); ub = min( ub, l + sph.w );
    }
    if (lbm > r) { gTubeF = 0; gTubeN = vec3( 0.0, 0.0, 1.0 ); return lbm - r; }
}
for (int m = 0; m < 1024; m++) {
    if (m >= (listed ? gTubeK : n)) break;
    int i = listed ? gTubeI[m] : m;
    if (listed && (gTubeT < gTubeTA[m] || gTubeT > gTubeTB[m])) continue;
    int o = at + 1 + ${st} * i;
    vec4 sph = uPreviewValues[o];
    float lb = length( q - sph.xyz ) - sph.w;
    if (!listed && lb > 0.0 && lb > min( sqrt( best ), ub )) continue;
    float s = 0.0, d2 = 1e30;
    // on the march, the foot at the last point judged on this segment seeds Newton's steps (the ray moves little between
    // two): two steps from there, against five seeds and four steps from nothing
    // (not on a rational spine: its speed along s is uneven, and from a foot far behind the two steps can settle on a
    // point that is not the nearest, which reads too long a distance, so too long a step: the bent pipe lost 15 % of its
    // volume so. A rational spine's foot is sought afresh at each point.)
    bool warm = listed && gTubeS[m] >= 0.0 && !${rat};
    if (warm) s = gTubeS[m];
    // the seeds (5 from nothing), Newton's steps (4, or 2 warm) and the foot, one evaluation each from one call: the
    // segment's evaluation is then written once in the program, not at each of three loops (the compile's time)
    int steps = warm ? 3 : 10;
    for (int k = 0; k < 10; k++) {
        if (k >= steps) break;
        bool seed = !warm && k < 5;
        float sk = seed ? float( k ) * 0.25 : s;
        previewTubeSeg${x}( o + 1, sk, c, d, e );
        vec3 w = c - q;
        if (seed) { float m2 = dot( w, w ); if (m2 < d2) { d2 = m2; s = sk; } continue; }
        if (k == steps - 1) { d2 = dot( w, w ); break; }
        float g = dot( w, d ), h = dot( d, d ) + dot( w, e );
        if (h > 0.0) s = clamp( s - g / h, 0.0, 1.0 );
    }
    if (listed) gTubeS[m] = s;
    if (d2 < best) { best = d2; foot = c; first = i == 0 && s == 0.0; last = i == n - 1 && s == 1.0; }
}
// round ends and a ring: the distance to the spine less the radius (the balls along it); a hit with its foot at an end
// is on a round end's half-sphere
int ends = int( uPreviewValues[at].z );
if (ends != 0) {
    float rho = sqrt( best );
    gTubeF = ends == 1 && first ? 1 : ends == 1 && last ? 2 : 0;
    gTubeN = rho > 1e-20 ? (q - foot) / rho : vec3( 0.0, 0.0, 1.0 );
    float dist = rho - r;
    return dist > 0.0 && listed ? min( dist, ahead * gTubeL ) : dist;
}
int oe = at + 1 + ${st} * (n - 1);
vec3 p0, p3, t0 = gTubeT0, t1 = gTubeT1;
if (${rat}) { vec4 h0 = uPreviewValues[at + 2], h3 = uPreviewValues[oe + 4]; p0 = h0.xyz / h0.w; p3 = h3.xyz / h3.w; }
else { p0 = uPreviewValues[at + 2].xyz; p3 = uPreviewValues[oe + 3].yzw; }
// the spine's tangents at its ends: on the march, found once for the ray
if (!listed) for (int k = 0; k < 2; k++) {
    previewTubeSeg${x}( k == 0 ? at + 2 : oe + 1, float( k ), c, d, e );
    if (k == 0) t0 = normalize( d ); else t1 = normalize( d );
}
float a0 = dot( q - p0, t0 ), a1 = dot( p3 - q, t1 );
for (int k = 0; k < 2; k++) {
    float a = k == 0 ? a0 : a1;
    if (a >= 0.0 || !(k == 0 ? first : last)) continue;
    vec3 p = k == 0 ? p0 : p3, t = k == 0 ? -t0 : t1;
    vec3 w = q - p;
    float along = dot( w, t );
    vec3 rad = w - along * t;
    float radial = length( rad );
    if (radial <= r) { gTubeN = t; gTubeF = 1 + k; return -a; }
    gTubeF = 0; gTubeN = normalize( (radial - r) * rad / radial + along * t );
    float dc = sqrt( (radial - r) * (radial - r) + a * a );
    return listed ? min( dc, ahead * gTubeL ) : dc;
}
float rho = sqrt( best ), dist = rho - r;
vec3 out_ = rho > 1e-20 ? (q - foot) / rho : t0;
gTubeF = 0; gTubeN = out_;
if (dist > 0.0 && listed) return min( dist, ahead * gTubeL );
if (dist < 0.0) {
    if (-abs( a0 ) > dist) { dist = -abs( a0 ); gTubeF = 1; gTubeN = -t0; }
    if (-abs( a1 ) > dist) { dist = -abs( a1 ); gTubeF = 2; gTubeN = t1; }
}
return dist;
}
bool previewTube${x}( vec3 q, int at ) { return previewTubeAt${x}( q, at ) <= 0.0; }
`;
};
const TUBE_HIT = (x : string, rational : boolean) : string => {
    const st = rational ? "5" : "4";
    return `
// a tube's hits: from where the ray enters the spheres round its segments (grown by the radius) to where it leaves
// them, steps of the distance to the surface (they cannot pass it), each change of side closed in by bisection
void previewHitTube${x}( int j, int at, vec3 o, vec3 d ) {
vec3 lo = previewLocal( j, o ), ld = previewLocalDir( j, d );
int n = int( uPreviewValues[at].x );
float r = uPreviewValues[at].y, L = length( ld ), ta = 1e30, tb = -1e30;
int k_ = 0;
for (int i = 0; i < n; i++) {
    vec4 sph = uPreviewValues[at + 1 + ${st} * i];
    vec3 w = lo - sph.xyz;
    float A = dot( ld, ld ), B = dot( w, ld ), R = sph.w + r, disc = B * B - A * (dot( w, w ) - R * R);
    if (disc < 0.0) continue;
    float sq = sqrt( disc ), a = (-B - sq) / A, b = (-B + sq) / A;
    if (b <= 0.0) continue;
    ta = min( ta, a ); tb = max( tb, b );
    if (k_ < PREVIEW_TUBE_LIST) { gTubeI[k_] = i; gTubeTA[k_] = a; gTubeTB[k_] = b; gTubeS[k_] = -1.0; }
    k_++;
}
if (tb <= 0.0 || ta > tb) return;
// the segments met listed, unless more than the list holds: then every segment is searched at each step
gTubeK = k_ <= PREVIEW_TUBE_LIST ? k_ : -1;
gTubeL = L;
{ vec3 c, dd, e; int oe = at + 1 + ${st} * (n - 1);
  for (int k = 0; k < 2; k++) {
      previewTubeSeg${x}( k == 0 ? at + 2 : oe + 1, float( k ), c, dd, e );
      if (k == 0) gTubeT0 = normalize( dd ); else gTubeT1 = normalize( dd );
  } }
// the march, its closing in and the hit, every distance from one call: the distance's code, the tube's largest, is then
// written once in the program, not four times (it took the helix's shader seconds to compile). phase -1 the first point,
// 0 the march (steps of the distance, which cannot pass the surface), 1 a change of side closed in by false position
// (Illinois: the distance is near linear along the ray by the surface, 6 steps against 16 halvings), 2 the hit
float t = max( ta, 0.0 ), floor_ = 0.01 * r / L, f = 0.0, fn = 0.0, tn = t, a = 0.0, b = 0.0, ga = 0.0, gb = 0.0, x = t;
int phase = -1, side = 0, it = 0, steps = 0;
for (int k = 0; k < 65536; k++) {
    gTubeT = x;
    float g = previewTubeAt${x}( lo + x * ld, at );
    if (phase == 1) {
        if ((g > 0.0) == (ga > 0.0)) { a = x; ga = g; if (side == -1) gb *= 0.5; side = -1; }
        else { b = x; gb = g; if (side == 1) ga *= 0.5; side = 1; }
        x = (a * gb - b * ga) / (gb - ga);
        if (++it == 6) phase = 2;
        continue;
    }
    if (phase == 2) { previewConsider( j, gTubeF, x, gTubeN, o, d ); t = tn; f = fn; phase = 0; }
    else if (phase == -1) { f = g; phase = 0; }
    else {
        fn = g;
        if ((fn > 0.0) != (f > 0.0)) { a = t; b = tn; ga = f; gb = fn; side = 0; it = 0; phase = 1; x = (a * gb - b * ga) / (gb - ga); continue; }
        t = tn; f = fn;
    }
    if (t > tb || ++steps > 2048) break;
    tn = t + max( abs( f ) / L, floor_ );
    x = tn;
}
gTubeK = -1;
}
`;
};
const TRACE_GLSL = `
float gT;
vec3 gN;
int gLeaf;
int gFace;
// the ray's hits, gathered before any is judged, so that previewKept is called from one place (a shader inlines each
// call: judged at each hit site, the program grew with the leaves squared and took seconds to compile)
const int PREVIEW_HITS = 64;
float hT[PREVIEW_HITS];
vec3 hN[PREVIEW_HITS];
int hJ[PREVIEW_HITS];
int hF[PREVIEW_HITS];
int hCount;
vec3 previewLocalDir( int j, vec3 d ) {
return vec3( dot( uPreviewRows[3 * j].xyz, d ), dot( uPreviewRows[3 * j + 1].xyz, d ), dot( uPreviewRows[3 * j + 2].xyz, d ) );
}
void previewConsider( int j, int f, float t, vec3 n, vec3 o, vec3 d ) {
if (!(t > 0.0) || hCount >= PREVIEW_HITS) return;
hT[hCount] = t; hN[hCount] = n; hJ[hCount] = j; hF[hCount] = f;
hCount++;
}
bool previewInside( vec3 p );
// the nearest hit where the ray enters the part (Roth, "Ray casting for modeling solids", CGIP 1982): the hits sorted,
// those within a hair of each other taken as one (faces of two operands that coincide), and the part's membership read
// in the middle of each span between them, never on a hit: on a face shared by two operands, a point on it is on
// either side by rounding alone, and judging there speckled the face (the wall bracket's plate and base)
void previewResolve( vec3 o, vec3 d ) {
for (int i = 1; i < PREVIEW_HITS; i++) {
    if (i >= hCount) break;
    float t = hT[i]; vec3 n = hN[i]; int j = hJ[i], f = hF[i];
    int k = i - 1;
    for (int m = 0; m < PREVIEW_HITS; m++) {
        if (k < 0 || hT[k] <= t) break;
        hT[k + 1] = hT[k]; hN[k + 1] = hN[k]; hJ[k + 1] = hJ[k]; hF[k + 1] = hF[k];
        k--;
    }
    hT[k + 1] = t; hN[k + 1] = n; hJ[k + 1] = j; hF[k + 1] = f;
}
if (hCount == 0) return;
bool was = previewInside( o + 0.5 * hT[0] * d );
int i = 0;
for (int g = 0; g < PREVIEW_HITS; g++) {
    if (i >= hCount) return;
    // the group: hits within a hair (relative to the distance, as floats round) of its first
    float hair = 1e-4 + 2e-5 * hT[i];
    int e = i + 1;
    for (int m = 0; m < PREVIEW_HITS; m++) { if (e >= hCount || hT[e] - hT[i] > hair) break; e++; }
    bool now = e < hCount && previewInside( o + 0.5 * (hT[e - 1] + hT[e]) * d );
    if (!was && now) {
        // of the group's hits, one facing the ray (coinciding faces look alike; any one names the face)
        int best = i;
        for (int m = 0; m < PREVIEW_HITS; m++) {
            int q = i + m;
            if (q >= e) break;
            int jq = hJ[q];
            vec3 nq = hN[q].x * uPreviewRows[3 * jq].xyz + hN[q].y * uPreviewRows[3 * jq + 1].xyz + hN[q].z * uPreviewRows[3 * jq + 2].xyz;
            if (dot( nq, d ) < 0.0) { best = q; break; }
        }
        int j = hJ[best];
        vec3 n = hN[best];
        gT = hT[best]; gLeaf = j; gFace = hF[best];
        gN = n.x * uPreviewRows[3 * j].xyz + n.y * uPreviewRows[3 * j + 1].xyz + n.z * uPreviewRows[3 * j + 2].xyz;
        return;
    }
    was = now;
    i = e;
}
}
void previewHitBox( int j, int at, vec3 o, vec3 d ) {
vec3 lo = previewLocal( j, o ), ld = previewLocalDir( j, d );
ld = mix( ld, vec3( 1e-20 ), lessThan( abs( ld ), vec3( 1e-20 ) ) );
vec3 t0 = (uPreviewValues[at].xyz - lo) / ld, t1 = (uPreviewValues[at + 1].xyz - lo) / ld;
vec3 tn = min( t0, t1 ), tf = max( t0, t1 );
float a = max( max( tn.x, tn.y ), tn.z ), b = min( min( tf.x, tf.y ), tf.z );
if (a > b) return;
// a face's index: 2 · axis, plus 1 on the max side ("-x", "+x", "-y", "+y", "-z", "+z")
int ia = a == tn.x ? 0 : a == tn.y ? 1 : 2, ib = b == tf.x ? 0 : b == tf.y ? 1 : 2;
previewConsider( j, 2 * ia + (t0[ia] == a ? 0 : 1), a, ia == 0 ? vec3( 1, 0, 0 ) : ia == 1 ? vec3( 0, 1, 0 ) : vec3( 0, 0, 1 ), o, d );
previewConsider( j, 2 * ib + (t0[ib] == b ? 0 : 1), b, ib == 0 ? vec3( 1, 0, 0 ) : ib == 1 ? vec3( 0, 1, 0 ) : vec3( 0, 0, 1 ), o, d );
}
void previewHitRound( int j, vec3 o, vec3 d, float r0, float r1, float h ) {
vec3 lo = previewLocal( j, o ), ld = previewLocalDir( j, d );
float k = (r1 - r0) / h, w = r0 + k * lo.z;
float a = dot( ld.xy, ld.xy ) - k * k * ld.z * ld.z, b = dot( lo.xy, ld.xy ) - k * w * ld.z, c = dot( lo.xy, lo.xy ) - w * w;
for (int s = 0; s < 2; s++) {
    float t;
    if (abs( a ) > 1e-12) { float disc = b * b - a * c; if (disc < 0.0) break; t = (-b + (s == 0 ? -1.0 : 1.0) * sqrt( disc )) / a; }
    else { if (s == 1 || abs( b ) < 1e-20) break; t = -c / (2.0 * b); }
    vec3 q = lo + t * ld;
    float rz = r0 + k * q.z;
    if (q.z >= 0.0 && q.z <= h && rz >= 0.0) previewConsider( j, 0, t, vec3( q.xy, -k * rz ), o, d );
}
if (abs( ld.z ) > 1e-20) for (int s = 0; s < 2; s++) {
    float z = s == 0 ? 0.0 : h, r = s == 0 ? r0 : r1, t = (z - lo.z) / ld.z;
    vec2 q = lo.xy + t * ld.xy;
    if (dot( q, q ) <= r * r) previewConsider( j, 1 + s, t, vec3( 0, 0, 1 ), o, d );
}
}
void previewHitCylinder( int j, int at, vec3 o, vec3 d ) { vec4 v = uPreviewValues[at]; previewHitRound( j, o, d, v.x, v.x, v.y ); }
void previewHitCone( int j, int at, vec3 o, vec3 d ) { vec4 v = uPreviewValues[at]; previewHitRound( j, o, d, v.x, v.y, v.z ); }
void previewHitPrism( int j, int at, vec3 o, vec3 d ) {
vec3 lo = previewLocal( j, o ), ld = previewLocalDir( j, d );
vec4 head = uPreviewValues[at];
float h = head.x;
int n = int( head.y );
if (abs( ld.z ) > 1e-20) for (int s = 0; s < 2; s++) {
    float t = ((s == 0 ? 0.0 : h) - lo.z) / ld.z;
    vec3 q = lo + t * ld;
    if (previewPrism( vec3( q.xy, 0.5 * h ), at )) previewConsider( j, s, t, vec3( 0, 0, 1 ), o, d );
}
for (int i = 0; i < n; i++) {
    int ofs = at + 1 + 3 * i;
    vec4 side = uPreviewValues[ofs];
    vec2 e = side.zw - side.xy, w = side.xy - lo.xy;
    float den = ld.x * e.y - ld.y * e.x;
    if (abs( den ) > 1e-20) {
        float t = (w.x * e.y - w.y * e.x) / den, u = (w.x * ld.y - w.y * ld.x) / den, z = lo.z + t * ld.z;
        if (u >= 0.0 && u <= 1.0 && z >= 0.0 && z <= h) previewConsider( j, 2 + 2 * i, t, vec3( e.y, -e.x, 0.0 ), o, d );
    }
    vec4 ch = uPreviewValues[ofs + 1], c = uPreviewValues[ofs + 2];
    if (c.z > 0.0) {
        vec2 oc = lo.xy - c.xy;
        float a = dot( ld.xy, ld.xy ), b = dot( oc, ld.xy ), disc = b * b - a * (dot( oc, oc ) - c.z * c.z);
        if (a > 1e-20 && disc >= 0.0) for (int s = 0; s < 2; s++) {
            float t = (-b + (s == 0 ? -1.0 : 1.0) * sqrt( disc )) / a;
            vec2 q = lo.xy + t * ld.xy;
            float z = lo.z + t * ld.z;
            float sq = (ch.z - ch.x) * (q.y - ch.y) - (ch.w - ch.y) * (q.x - ch.x), sc = (ch.z - ch.x) * (c.y - ch.y) - (ch.w - ch.y) * (c.x - ch.x);
            if (z >= 0.0 && z <= h && sq * sc < 0.0) previewConsider( j, 3 + 2 * i, t, vec3( q - c.xy, 0.0 ), o, d );
        }
    }
}
}
// a revolution's hit at the segment's parameter s, t along the ray: its normal from the meridian's tangent there
void previewRevHit( int j, int f, int b, float s, float t, vec3 lo, vec3 ld, vec3 o, vec3 d ) {
vec3 p0 = previewRevPoint( b, max( s - 1e-3, 0.0 ) ), p1 = previewRevPoint( b, min( s + 1e-3, 1.0 ) );
vec2 tg = p1.xy / p1.z - p0.xy / p0.z;
vec2 q = lo.xy + t * ld.xy;
vec2 radial = dot( q, q ) > 1e-18 ? normalize( q ) : vec2( 1.0, 0.0 );
previewConsider( j, f, t, vec3( tg.y * radial, -tg.x ), o, d );
}
// where the ray, at the height the segment has at s, is off the circle the segment turns there (its distance to the axis
// squared less the segment's radius squared), times ld.z squared: zero where the ray meets the surface. Scaled so, it
// never divides by ld.z (t = dy / ld.z): a ray near level, whose t grows without bound, keeps the float's precision, and
// the function tends to the level ray's A dy^2 (roots where the segment is at the ray's height)
float previewRevF( int b, float s, vec3 lo, vec3 ld, float A, float B, float C ) {
vec3 p = previewRevPoint( b, s );
float x = p.x / p.z, dy = p.y / p.z - lo.z;
return A * dy * dy + 2.0 * B * dy * ld.z + (C - x * x) * ld.z * ld.z;
}
#define PREVIEW_ILLINOIS(G, a0, b0, ga0, gb0, out) { float a_ = a0, b_ = b0, ga_ = ga0, gb_ = gb0; int side_ = 0; \
    for (int it_ = 0; it_ < 10; it_++) { float m_ = (a_ * gb_ - b_ * ga_) / (gb_ - ga_), gm_ = G( m_ ); \
        if ((gm_ > 0.0) == (ga_ > 0.0)) { a_ = m_; ga_ = gm_; if (side_ == -1) gb_ *= 0.5; side_ = -1; } \
        else { b_ = m_; gb_ = gm_; if (side_ == 1) ga_ *= 0.5; side_ = 1; } } \
    out = (a_ * gb_ - b_ * ga_) / (gb_ - ga_); }
#define PREVIEW_REV_F(s) previewRevF( b, s, lo, ld, A, B, C )
#define PREVIEW_REV_Y(s) previewRevY( b, s, lo.z )
float previewRevY( int b, float s, float z ) { vec3 p = previewRevPoint( b, s ); return p.y - z * p.z; }
// a segment is searched a little past its ends (its polynomial goes on) and keeps the roots in [0, 1): a ray through the
// joint of two segments has its root at the end of one and the start of the next, which samples on [0, 1] each missed
// (the joint's value counted on neither side), and then the hit was lost and the part's inside read the wrong way
#define PREVIEW_S0 -0.01
#define PREVIEW_DS (1.02 / 8.0)
// the step of a slope by difference, in the segment's parameter
#define PREVIEW_DSLOPE 2e-4
// the roots of G on the samples of a segment, ROOT closing in on each change of sign and EMIT taking it. A ray that grazes
// the surface meets it twice close together, both between two samples, where G does not change sign: the ray was lost and
// its pixel left white (the outline of the vase, the middle of a floor seen from above). So where G keeps its sign but its
// slopes at the two samples say it turns back towards zero between them, the turn is found (bisection on the slope's
// sign) and, if G crosses zero there, each half is closed in on as a change of sign
#define PREVIEW_SCAN(G, ROOT, EMIT) { float sa_ = PREVIEW_S0, fa_ = G( sa_ ), da_ = G( sa_ + PREVIEW_DSLOPE ) - fa_; \
    for (int k_ = 1; k_ <= 8; k_++) { \
        float sb_ = PREVIEW_S0 + PREVIEW_DS * float( k_ ), fb_ = G( sb_ ), db_ = G( sb_ + PREVIEW_DSLOPE ) - fb_; \
        if ((fa_ > 0.0) != (fb_ > 0.0)) { float s; ROOT( G, sa_, sb_, fa_, fb_, s ) EMIT( s ) } \
        else if ((da_ > 0.0) != (fa_ > 0.0) && (db_ > 0.0) == (fb_ > 0.0)) { \
            float l_ = sa_, r_ = sb_; bool up_ = da_ > 0.0; \
            for (int it_ = 0; it_ < 16; it_++) { float m_ = 0.5 * (l_ + r_); if ((G( m_ + PREVIEW_DSLOPE ) - G( m_ ) > 0.0) == up_) l_ = m_; else r_ = m_; } \
            float sm_ = 0.5 * (l_ + r_), fm_ = G( sm_ ); \
            if ((fm_ > 0.0) != (fa_ > 0.0)) { float s; ROOT( G, sa_, sm_, fa_, fm_, s ) EMIT( s ) ROOT( G, sm_, sb_, fm_, fb_, s ) EMIT( s ) } \
        } \
        sa_ = sb_; fa_ = fb_; da_ = db_; \
    } }
// a ray at one height: where the segment is at that height, then where the ray meets that circle
#define PREVIEW_EMIT_Y(s) if (s >= 0.0 && s < 1.0) { vec3 p = previewRevPoint( b, s ); \
    float x = p.x / p.z, disc = B * B - A * (C - x * x); \
    if (disc >= 0.0) for (int e = 0; e < 2; e++) previewRevHit( j, f, b, s, (-B + (e == 0 ? -1.0 : 1.0) * sqrt( disc )) / A, lo, ld, o, d ); }
// a steep ray: t from the height (well conditioned there)
#define PREVIEW_EMIT_F(s) if (s >= 0.0 && s < 1.0) { vec3 p = previewRevPoint( b, s ); previewRevHit( j, f, b, s, (p.y / p.z - lo.z) / ld.z, lo, ld, o, d ); }
// a leaning ray: the same roots as a steep one's, but t from the circle's quadratic in the plane, A t^2 + 2 B t + C = x^2,
// not from the height (dy / ld.z grows without bound as the ray levels): of its two roots, the one on the side of the
// ray's point nearest the axis where the height is (u = dy + ld.z B / A, the height off that point, times ld.z's sign)
#define PREVIEW_EMIT_L(s) if (s >= 0.0 && s < 1.0) { vec3 p = previewRevPoint( b, s ); \
    float x = p.x / p.z, u = p.y / p.z - lo.z + ld.z * B / A, w = B * B - A * (C - x * x); \
    previewRevHit( j, f, b, s, (-B + sign( u ) * sign( ld.z ) * sqrt( max( w, 0.0 ) )) / A, lo, ld, o, d ); }
void previewHitRevolution( int j, int at, vec3 o, vec3 d ) {
vec3 lo = previewLocal( j, o ), ld = previewLocalDir( j, d );
int n = int( uPreviewValues[at].x );
float A = dot( ld.xy, ld.xy ), B = dot( lo.xy, ld.xy ), C = dot( lo.xy, lo.xy );
bool level = ld.z == 0.0;
for (int i = 0; i < n; i++) {
    int o4 = at + 1 + 5 * i, b = o4 + 1;
    vec4 h = uPreviewValues[o4];
    float ytop = uPreviewValues[o4 + 4].x;
    int f = int( h.x );
    if (level) {
        if (lo.z < h.w || lo.z > ytop || A < 1e-20) continue;
        float rmin2 = C - B * B / A;
        if (rmin2 > h.z * h.z) continue;
        PREVIEW_SCAN( PREVIEW_REV_Y, PREVIEW_ILLINOIS, PREVIEW_EMIT_Y )
        continue;
    }
    // the part of the ray at the segment's heights; skipped when its distance to the axis there stays outside the
    // segment's radii (the distance squared is convex in t: its least at the foot or an end, its most at an end)
    float t1 = (h.w - lo.z) / ld.z, t2 = (ytop - lo.z) / ld.z, ta = min( t1, t2 ), tb = max( t1, t2 );
    if (tb < 0.0) continue;
    float tm = A > 0.0 ? clamp( -B / A, ta, tb ) : ta;
    float qa = A * ta * ta + 2.0 * B * ta + C, qb = A * tb * tb + 2.0 * B * tb + C;
    if (A * tm * tm + 2.0 * B * tm + C > h.z * h.z || max( qa, qb ) < h.y * h.y) continue;
    if (ld.z * ld.z > 0.5 * dot( ld, ld )) {
        PREVIEW_SCAN( PREVIEW_REV_F, PREVIEW_ILLINOIS, PREVIEW_EMIT_F )
        continue;
    }
    PREVIEW_SCAN( PREVIEW_REV_F, PREVIEW_ILLINOIS, PREVIEW_EMIT_L )
}
}
// an extrusion's side: where the ray, seen from above, crosses the segment's curve (the cross product of the curve's
// point less the ray's foot with the ray's direction, both in the plane, times the weight: a cubic in s, no division)
float previewExtG( int b, float s, vec3 lo, vec3 ld ) {
vec3 p = previewRevPoint( b, s );
return (p.x - p.z * lo.x) * ld.y - (p.y - p.z * lo.y) * ld.x;
}
#define PREVIEW_EXT_G(s) previewExtG( b, s, lo, ld )
// a side hit: t from the point's place along the ray in the plane, kept between the two heights; the normal is square
// to the curve's tangent (by difference, as a revolution's)
#define PREVIEW_EMIT_X(s) if (s >= 0.0 && s < 1.0) { vec3 p = previewRevPoint( b, s ); \
    float t = dot( p.xy / p.z - lo.xy, ld.xy ) / A, z = lo.z + t * ld.z; \
    if (z >= hd.y && z <= hd.z) { vec3 p0 = previewRevPoint( b, max( s - 1e-3, 0.0 ) ), p1 = previewRevPoint( b, min( s + 1e-3, 1.0 ) ); \
        vec2 tg = p1.xy / p1.z - p0.xy / p0.z; previewConsider( j, f, t, vec3( tg.y, -tg.x, 0.0 ), o, d ); } }
// a polyhedron's hits. Convex: the ray clipped by every face's half-space (Cyrus and Beck, "Generalized two- and
// three-dimensional clipping", Computers & Graphics 3(1), 1978): it enters at the last plane it crosses inwards and
// leaves at the first it crosses outwards, faces found with no polygon test, so no ray slips between two faces. Not
// convex: each face's plane, kept where the point is inside its polygon.
void previewHitPolyhedron( int j, int at, vec3 o, vec3 d ) {
vec3 lo = previewLocal( j, o ), ld = previewLocalDir( j, d );
vec4 hd = uPreviewValues[at];
int nf = int( hd.x );
bool convex = hd.y > 0.5;
float tin = -1e30, tout = 1e30;
int fin = -1, fout = -1;
vec3 nin = vec3( 0.0 ), nout = vec3( 0.0 );
int o4 = at + 1;
for (int f = 0; f < nf; f++) {
    vec4 pl = uPreviewValues[o4];
    float den = dot( pl.xyz, ld ), num = pl.w - dot( pl.xyz, lo );
    if (convex) {
        if (den < 0.0) { float t = num / den; if (t > tin) { tin = t; fin = f; nin = pl.xyz; } }
        else if (den > 0.0) { float t = num / den; if (t < tout) { tout = t; fout = f; nout = pl.xyz; } }
        else if (num < 0.0) return;
    } else if (den != 0.0) {
        float t = num / den;
        if (previewPolygon( o4, lo + t * ld )) previewConsider( j, f, t, pl.xyz, o, d );
    }
    o4 = previewPolyNext( o4 );
}
if (convex && fin >= 0 && fout >= 0 && tin < tout) { previewConsider( j, fin, tin, nin, o, d ); previewConsider( j, fout, tout, nout, o, d ); }
}
// an extrusion's hits: its bottom and top where the ray meets their planes inside the region (faces 0 and 1), and its
// sides where the ray crosses the region's curves between the heights (face 2 + the curve's piece)
void previewHitExtrusion( int j, int at, vec3 o, vec3 d ) {
vec3 lo = previewLocal( j, o ), ld = previewLocalDir( j, d );
vec4 hd = uPreviewValues[at];
int n = int( hd.x );
if (ld.z != 0.0) for (int c = 0; c < 2; c++) {
    float t = ((c == 0 ? hd.y : hd.z) - lo.z) / ld.z;
    vec2 q = lo.xy + t * ld.xy;
    if (previewRegion( at, q.x, q.y )) previewConsider( j, c, t, vec3( 0.0, 0.0, c == 0 ? -1.0 : 1.0 ), o, d );
}
float A = dot( ld.xy, ld.xy );
if (A < 1e-20) return;
for (int i = 0; i < n; i++) {
    int o4 = at + 1 + 5 * i, b = o4 + 1;
    vec4 h = uPreviewValues[o4];
    float ytop = uPreviewValues[o4 + 4].x;
    // the segment's box all on one side of the ray's line in the plane: no crossing
    float c0 = (h.y - lo.x) * ld.y - (h.w - lo.y) * ld.x, c1 = (h.z - lo.x) * ld.y - (h.w - lo.y) * ld.x;
    float c2 = (h.y - lo.x) * ld.y - (ytop - lo.y) * ld.x, c3 = (h.z - lo.x) * ld.y - (ytop - lo.y) * ld.x;
    if (min( min( c0, c1 ), min( c2, c3 ) ) > 0.0 || max( max( c0, c1 ), max( c2, c3 ) ) < 0.0) continue;
    int f = 2 + int( h.x );
    PREVIEW_SCAN( PREVIEW_EXT_G, PREVIEW_ILLINOIS, PREVIEW_EMIT_X )
}
}
${TUBE_HIT( "", false )}${TUBE_HIT( "R", true )}
`;


/**
 * The membership functions in GLSL ES 3.00, `Canonical.insidePacked` line for line: `q` is the point in the
 * formula's frame, `at` the index of the shape's first vec4 in `uPreviewValues`.
 */
const GLSL = `
vec3 previewLocal( int j, vec3 p ) {
vec4 h = vec4( p, 1.0 );
return vec3( dot( uPreviewRows[3 * j], h ), dot( uPreviewRows[3 * j + 1], h ), dot( uPreviewRows[3 * j + 2], h ) );
}
bool previewBox( vec3 q, int at ) {
return all( greaterThanEqual( q, uPreviewValues[at].xyz ) ) && all( lessThanEqual( q, uPreviewValues[at + 1].xyz ) );
}
bool previewCylinder( vec3 q, int at ) {
vec4 v = uPreviewValues[at];
return q.z >= 0.0 && q.z <= v.y && dot( q.xy, q.xy ) <= v.x * v.x;
}
bool previewCone( vec3 q, int at ) {
vec4 v = uPreviewValues[at];
if (!(q.z >= 0.0 && q.z <= v.z)) return false;
float r = v.x + (v.y - v.x) * (q.z / v.z);
return dot( q.xy, q.xy ) <= r * r;
}
bool previewPrism( vec3 q, int at ) {
vec4 head = uPreviewValues[at];
if (!(q.z >= 0.0 && q.z <= head.x)) return false;
int n = int( head.y );
bool inside = false;
for (int i = 0; i < n; i++) {
    int o = at + 1 + 3 * i;
    for (int k = 0; k < 2; k++) {
        vec4 s = uPreviewValues[o + k];
        if ((s.y > q.y) != (s.w > q.y) && q.x < s.x + (s.z - s.x) * (q.y - s.y) / (s.w - s.y)) inside = !inside;
    }
    vec4 ch = uPreviewValues[o + 1], c = uPreviewValues[o + 2];
    vec2 d = q.xy - c.xy;
    float side = (ch.z - ch.x) * (q.y - ch.y) - (ch.w - ch.y) * (q.x - ch.x);
    float centre = (ch.z - ch.x) * (c.y - ch.y) - (ch.w - ch.y) * (c.x - ch.x);
    if (dot( d, d ) < c.z * c.z && side * centre < 0.0) inside = !inside;
}
return inside;
}
vec3 previewRevPoint( int b, float s ) {
vec4 c0 = uPreviewValues[b], c1 = uPreviewValues[b + 1], c2 = uPreviewValues[b + 2];
float u = 1.0 - s;
return u * u * u * c0.xyz + 3.0 * s * u * u * vec3( c0.w, c1.x, c1.y ) + 3.0 * s * s * u * vec3( c1.z, c1.w, c2.x ) + s * s * s * c2.yzw;
}
// whether (rho, z) is in the region a revolution's or an extrusion's segments bound (Canonical.regionInside)
bool previewRegion( int at, float rho, float z ) {
int n = int( uPreviewValues[at].x );
bool inside = false;
for (int i = 0; i < n; i++) {
    int o = at + 1 + 5 * i;
    vec4 h = uPreviewValues[o];
    if (z < h.w || z > uPreviewValues[o + 4].x || h.z <= rho) continue;
    vec3 pa = previewRevPoint( o + 1, 0.0 );
    float fa = pa.y - z * pa.z;
    for (int k = 1; k <= 8; k++) {
        float sb = float( k ) / 8.0;
        vec3 pb = previewRevPoint( o + 1, sb );
        float fb = pb.y - z * pb.z;
        if ((fa > 0.0) != (fb > 0.0)) {
            float lo = sb - 0.125, hi = sb;
            bool up = fa > 0.0;
            for (int it = 0; it < 20; it++) { float m = 0.5 * (lo + hi); vec3 pm = previewRevPoint( o + 1, m ); if ((pm.y - z * pm.z > 0.0) == up) lo = m; else hi = m; }
            vec3 r = previewRevPoint( o + 1, 0.5 * (lo + hi) );
            if (r.x / r.z > rho) inside = !inside;
        }
        fa = fb;
    }
}
return inside;
}
bool previewRevolution( vec3 q, int at ) { return previewRegion( at, length( q.xy ), q.z ); }
// a polyhedron's face at o4 (its plane, [corners, the axis dropped, 0, 0], its corners two to a vec4): whether p, on its
// plane, is inside its polygon (Canonical.polygonInside)
vec2 previewDrop( vec3 p, int k ) { return k == 0 ? p.yz : k == 1 ? p.zx : p.xy; }
vec2 previewCorner( int o4, int i ) { vec4 v = uPreviewValues[o4 + 2 + i / 2]; return i % 2 == 0 ? v.xy : v.zw; }
bool previewPolygon( int o4, vec3 p ) {
vec4 h = uPreviewValues[o4 + 1];
int n = int( h.x );
vec2 q = previewDrop( p, int( h.y ) );
bool inside = false;
vec2 a = previewCorner( o4, n - 1 );
for (int i = 0; i < n; i++) {
    vec2 b = previewCorner( o4, i );
    if ((a.y > q.y) != (b.y > q.y) && q.x < a.x + (b.x - a.x) * (q.y - a.y) / (b.y - a.y)) inside = !inside;
    a = b;
}
return inside;
}
int previewPolyNext( int o4 ) { return o4 + 2 + (int( uPreviewValues[o4 + 1].x ) + 1) / 2; }
// whether q is inside a polyhedron (Canonical.polyhedronInside): inside every face's plane when it is convex, else the
// parity of the faces crossed by a ray along a leaning direction
bool previewPolyhedron( vec3 q, int at ) {
vec4 hd = uPreviewValues[at];
int nf = int( hd.x );
bool convex = hd.y > 0.5, inside = convex;
vec3 D = vec3( 0.5773, 0.3141, 0.7541 );
int o4 = at + 1;
for (int f = 0; f < nf; f++) {
    vec4 pl = uPreviewValues[o4];
    float e = dot( pl.xyz, q ) - pl.w;
    if (convex) { if (e > 0.0) return false; }
    else {
        float den = dot( pl.xyz, D );
        if (den != 0.0) { float t = -e / den; if (t > 0.0 && previewPolygon( o4, q + t * D )) inside = !inside; }
    }
    o4 = previewPolyNext( o4 );
}
return inside;
}
bool previewExtrusion( vec3 q, int at ) {
vec4 h = uPreviewValues[at];
return q.z >= h.y && q.z <= h.z && previewRegion( at, q.x, q.y );
}
// the signed distance from q to the tube at "at" (Canonical.tubeDistance), its outward normal and face in gTubeN, gTubeF
vec3 gTubeN;
int gTubeF;
// the segments a ray's march may meet (gTubeK of them, -1 when not listed: every segment, bounded by its sphere): their
// indices and the ray's interval in their spheres grown by the radius, and the ray's parameter at the point judged
#define PREVIEW_TUBE_LIST 32
int gTubeK = -1;
int gTubeI[PREVIEW_TUBE_LIST];
float gTubeTA[PREVIEW_TUBE_LIST], gTubeTB[PREVIEW_TUBE_LIST];
float gTubeT, gTubeL;
float gTubeS[PREVIEW_TUBE_LIST];
vec3 gTubeT0, gTubeT1;
${TUBE_AT( "", false )}${TUBE_AT( "R", true )}
`;

/** A form as a GLSL expression over the array `x` of the leaves' bits. */
function expression( form : CanonicalForm ) : string {
    if (typeof form == "number") return `x[${String( form )}]`;
    const parts = form.of.map( expression );
    if (form.op == "union") return "(" + parts.join( " || " ) + ")";
    if (form.op == "intersection") return "(" + parts.join( " && " ) + ")";
    const first = need( parts[0] ), rest = parts.slice( 1 );
    return rest.length == 0 ? first : `(${first} && !(${rest.join( " || " )}))`;
}

function columns( m : Affine ) : Float32Array {
    return new Float32Array( [m[0][0], m[1][0], m[2][0], 0, m[0][1], m[1][1], m[2][1], 0, m[0][2], m[1][2], m[2][2], 0, m[0][3], m[1][3], m[2][3], 1] );
}

/**
 * The plan of a preview tree, or why there is none: the tree's own reason, or that it needs more uniforms than
 * the drawing has (`maxVectors`).
 */
function plan( tree : ModelPreview, options : PreviewPlanOptions ) : PreviewPlan | { unsupported : string, feature? : string } {
    if (tree.unsupported != null) return tree;
    if (!(options.tolerance > 0)) throw new Error( "PreviewPlans: the tolerance must be positive" );
    const rows : Array<number> = [], values : Array<number> = [], lines : Array<string> = [], kinds : Array<string> = [], hits : Array<string> = [], offsets : Array<number> = [];
    const before = new Map( (options.previous?.leaves ?? []).map( l => [l.meshKey, l.mesh] ) ), made = new Map<string, CanonicalMesh>();
    // the uniforms first, which are cheap, so that a plan past the limit is refused before any display mesh is made
    tree.leaves.forEach( (l, j) => {
        const k = Canonical.pack( l.shape ), at = values.length / 4;
        for (const row of Canonical.inverse( Canonical.compose( l.matrix, k.frame ) )) rows.push( row[0], row[1], row[2], row[3] );
        values.push( ...k.values );
        lines.push( `    x[${String( j )}] = own != ${String( j )} && ${functionOf( k )}( previewLocal( ${String( j )}, p ), ${String( at )} );` );
        hits.push( `    ${hitOf( k )}( ${String( j )}, ${String( at )}, o, d );` );
        offsets.push( at );
        kinds.push( l.shape.kind == "prism" ? `prism${String( l.shape.outline.length )}` : k.kind == "revolution" || k.kind == "tube" || k.kind == "extrusion" ? `${k.kind}${rationalTube( k ) ? "R" : ""}${String( k.values[0] ?? 0 )}` : k.kind == "polyhedron" ? `polyhedron${String( k.values.length / 4 )}` : k.kind );
    } );
    const vectors = (rows.length + values.length) / 4, max = options.maxVectors ?? MAX_VECTORS;
    if (vectors > max && !(options.trace === true && options.dataTexture === true)) return { unsupported : `the part has too many operands for a preview on the GPU (${String( tree.leaves.length )} operands need ${String( vectors )} uniform vectors, the limit is ${String( max )})` };
    if (options.trace === true) {
        const expr = expression( tree.form ), n = tree.leaves.length, N = String( n );
        // each leaf's box, then each island's, after the leaves' values: a ray or a point outside a leaf's box skips it
        const { boxes, islands } = boxesAndIslands( tree ), boxAt = values.length / 4;
        const islandBoxes = islands.map( g => ({ min : [0, 1, 2].map( i => Math.min( ...g.map( j => boxes[j]?.min[i] ?? 0 ) ) ), max : [0, 1, 2].map( i => Math.max( ...g.map( j => boxes[j]?.max[i] ?? 0 ) ) ) }) );
        for (const b of [...boxes, ...islandBoxes]) values.push( b.min[0] ?? 0, b.min[1] ?? 0, b.min[2] ?? 0, 0, b.max[0] ?? 0, b.max[1] ?? 0, b.max[2] ?? 0, 0 );
        // one loop over the leaves, each leaf's kind chosen by a switch: every kind's functions are written once in the
        // program, called from one place (a call per leaf had the compiler copy a kind's whole code at each: the 13
        // operands of "six windows", 6 extrusions of them, took seconds to compile on Metal at their first draw)
        const packs = tree.leaves.map( l => Canonical.pack( l.shape ) ), names = packs.map( k => functionOf( k ) );
        const used = [...new Set( names )], hitName = new Map( packs.map( k => [functionOf( k ), hitOf( k )] ) );
        const table = `const int PREVIEW_KIND[${N}] = int[${N}]( ${names.map( f => String( used.indexOf( f ) ) ).join( ", " )} );\n`
            + `const int PREVIEW_AT[${N}] = int[${N}]( ${offsets.map( String ).join( ", " )} );\n`
            + `const int PREVIEW_BOX_AT = ${String( boxAt )};\n`
            + "bool previewInBox( int b, vec3 p ) {\n    return all( greaterThanEqual( p, uPreviewValues[PREVIEW_BOX_AT + 2 * b].xyz ) ) && all( lessThanEqual( p, uPreviewValues[PREVIEW_BOX_AT + 2 * b + 1].xyz ) );\n}\n"
            // where the ray o + t d (t >= 0) enters box b, 1e30 when it misses it
            + "float previewBoxEnter( int b, vec3 o, vec3 d ) {\n    vec3 dd = mix( d, vec3( 1e-20 ), lessThan( abs( d ), vec3( 1e-20 ) ) );\n"
            + "    vec3 t0 = (uPreviewValues[PREVIEW_BOX_AT + 2 * b].xyz - o) / dd, t1 = (uPreviewValues[PREVIEW_BOX_AT + 2 * b + 1].xyz - o) / dd;\n"
            + "    vec3 tn = min( t0, t1 ), tf = max( t0, t1 );\n    float a = max( max( tn.x, tn.y ), tn.z ), e = min( min( tf.x, tf.y ), tf.z );\n"
            + "    return a > e || e < 0.0 ? 1e30 : max( a, 0.0 );\n}\n";
        const member = `bool previewMember( int j, vec3 p ) {\n    if (!previewInBox( j, p )) return false;\n    vec3 q = previewLocal( j, p );\n    int k = PREVIEW_KIND[j], at = PREVIEW_AT[j];\n`
            + used.map( (f, i) => `    if (k == ${String( i )}) return ${f}( q, at );` ).join( "\n" ) + "\n    return false;\n}\n";
        const hit = `void previewHit( int j, vec3 o, vec3 d ) {\n    if (previewBoxEnter( j, o, d ) > 1e29) return;\n    int k = PREVIEW_KIND[j], at = PREVIEW_AT[j];\n`
            + used.map( (f, i) => `    if (k == ${String( i )}) { ${hitName.get( f ) ?? ""}( j, at, o, d ); return; }` ).join( "\n" ) + "\n}\n";
        const glsl = `uniform vec4 uPreviewRows[${String( rows.length / 4 )}];\nuniform vec4 uPreviewValues[${String( values.length / 4 )}];\n${GLSL}${table}${member}`
            + `int previewKept( int own, vec3 p ) {\n    bool x[${N}];\n    for (int j = 0; j < ${N}; j++) x[j] = own != j && previewMember( j, p );\n    x[own] = true;\n    bool on = ${expr};\n    x[own] = false;\n    bool off = ${expr};\n`
            + "    return on == off ? 0 : on ? 1 : -1;\n}\n";
        // previewGather: every hit of the ray (none judged); previewTrace: the nearest kept one; previewInside: whether a
        // point is in the part (every leaf's membership, the whole expression); previewLength: how much of the ray, from
        // its origin on, lies in the part (its hits in order, each span kept when its middle is inside: the volume's rays)
        const trace = `${TRACE_GLSL}${hit}void previewGather( vec3 o, vec3 d ) {\n    hCount = 0;\n    for (int j = 0; j < ${N}; j++) previewHit( j, o, d );\n}\n`
            + (islands.length < 2
                ? `void previewTrace( vec3 o, vec3 d ) {\n    gT = 1e30; gLeaf = -1; gFace = -1; gN = vec3( 0.0 );\n    previewGather( o, d );\n    previewResolve( o, d );\n}\n`
                // islands apart: each one's hits gathered and resolved alone, skipped when its box is entered past the
                // nearest hit found so far; the nearest wins (a ray through many parts never fills the hits' list)
                : `const int PREVIEW_ISLANDS = ${String( islands.length )};\n`
                + `const int PREVIEW_ISLAND_START[${String( islands.length + 1 )}] = int[${String( islands.length + 1 )}]( ${islands.reduce( (a, g) => [...a, (a[a.length - 1] ?? 0) + g.length], [0] ).join( ", " )} );\n`
                + `const int PREVIEW_ISLAND_LEAF[${N}] = int[${N}]( ${islands.flat().join( ", " )} );\n`
                + `void previewTrace( vec3 o, vec3 d ) {\n    gT = 1e30; gLeaf = -1; gFace = -1; gN = vec3( 0.0 );\n`
                + `    for (int i = 0; i < PREVIEW_ISLANDS; i++) {\n        if (previewBoxEnter( ${N} + i, o, d ) >= gT) continue;\n        hCount = 0;\n`
                + "        for (int k = PREVIEW_ISLAND_START[i]; k < PREVIEW_ISLAND_START[i + 1]; k++) previewHit( PREVIEW_ISLAND_LEAF[k], o, d );\n"
                + "        float bt = gT; int bl = gLeaf, bf = gFace; vec3 bn = gN;\n        gT = 1e30;\n        previewResolve( o, d );\n"
                + "        if (gT > bt) { gT = bt; gLeaf = bl; gFace = bf; gN = bn; }\n    }\n}\n")
            + `bool previewInside( vec3 p ) {\n    bool x[${N}];\n    for (int j = 0; j < ${N}; j++) x[j] = previewMember( j, p );\n    return ${expr};\n}\n`
            + PREVIEW_LENGTH;
        const all = (rows.length + values.length) / 4;
        if (all > max) return { key : "trace texture " + kinds.join( "," ) + " " + expr + " " + islands.map( g => g.join( "," ) ).join( ";" ), glsl : textured( glsl, rows.length / 4 ), trace : textured( trace, rows.length / 4 ),
            rows : new Float32Array( rows ), values : new Float32Array( values ), leaves : [], texture : true };
        return { key : "trace " + kinds.join( "," ) + " " + expr + " " + islands.map( g => g.join( "," ) ).join( ";" ), glsl, trace, rows : new Float32Array( rows ), values : new Float32Array( values ), leaves : [] };
    }
    for (const l of tree.leaves) {
        const why = Canonical.meshRefusal( l.shape, options.tolerance );
        if (why != null) return { unsupported : `${why}, too fine for a preview on the GPU`, feature : l.name };
    }
    const leaves = tree.leaves.map( (l) : PreviewPlanLeaf => {
        const place = Canonical.placement( l.shape ), meshKey = place.mesh.startsWith( "prism" ) ? `${place.mesh} ${String( options.tolerance )}` : place.mesh;
        let mesh = made.get( meshKey ) ?? before.get( meshKey );
        if (mesh == null) mesh = Canonical.mesh( l.shape, options.tolerance );
        made.set( meshKey, mesh );
        return { name : l.name, meshKey : meshKey, mesh : mesh, matrix : columns( Canonical.compose( l.matrix, place.frame ) ), scale : [place.scale[0], place.scale[1], place.scale[2]], taper : place.taper };
    } );
    const expr = expression( tree.form ), n = leaves.length;
    const glsl = `uniform vec4 uPreviewRows[${String( rows.length / 4 )}];\nuniform vec4 uPreviewValues[${String( values.length / 4 )}];\n${GLSL}`
        + `int previewKept( int own, vec3 p ) {\n    bool x[${String( n )}];\n${lines.join( "\n" )}\n    x[own] = true;\n    bool on = ${expr};\n    x[own] = false;\n    bool off = ${expr};\n`
        + "    return on == off ? 0 : on ? 1 : -1;\n}\n";
    return { key : kinds.join( "," ) + " " + expr, glsl : glsl, rows : new Float32Array( rows ), values : new Float32Array( values ), leaves : leaves };
}

// FNV-1a over 32 bits (Fowler, Noll and Vo): the offset basis and the prime of the published function, and a second
// basis (any other odd value) for the second half of a 64-bit digest
const FNV_BASIS = 0x811c9dc5, FNV_BASIS_2 = 0x9e3779b1, FNV_PRIME = 0x01000193;

/**
 * A digest of a mesh's content, as 16 hex digits: FNV-1a over the bytes of its positions, normals and indices and
 * their lengths, twice from two bases. Two meshes with the same numbers have the same digest; two that differ have
 * different ones but for a chance of 2^-64.
 */
function digest( mesh : CanonicalMesh ) : string {
    let a = FNV_BASIS, b = FNV_BASIS_2;
    for (const part of [mesh.positions, mesh.normals, mesh.indices]) {
        const bytes = new Uint8Array( part.buffer, part.byteOffset, part.byteLength ), n = bytes.length;
        for (let k = 0; k < 4; k++) { const x = (n >>> (8 * k)) & 255; a = Math.imul( a ^ x, FNV_PRIME ); b = Math.imul( b ^ x, FNV_PRIME ); }
        for (let i = 0; i < n; i++) { const x = at( bytes, i ); a = Math.imul( a ^ x, FNV_PRIME ); b = Math.imul( b ^ x, FNV_PRIME ); }
    }
    return (a >>> 0).toString( 16 ).padStart( 8, "0" ) + (b >>> 0).toString( 16 ).padStart( 8, "0" );
}

/**
 * The plan that draws one mesh as it is (every fragment kept): the exact part once it has arrived, drawn by the
 * same pass as its preview. `positions`, `normals` and `indices` as in `CanonicalMesh`, in the model's frame.
 *
 * Its `meshKey` is the name with a digest of the mesh's content (`digest`), so that a drawing which keeps its
 * uploads by key draws a second mesh given under the same name, and uploads the same mesh once.
 */
function ofMesh( name : string, mesh : CanonicalMesh ) : PreviewPlan {
    return { key : "mesh", glsl : "uniform vec4 uPreviewRows[1];\nuniform vec4 uPreviewValues[1];\nint previewKept( int own, vec3 p ) { return 1; }\n",
             rows : new Float32Array( 4 ), values : new Float32Array( 4 ),
             leaves : [{ name : name, meshKey : `mesh ${name} ${digest( mesh )}`, mesh : mesh, matrix : columns( Canonical.IDENTITY ), scale : [1, 1, 1], taper : [1, 1] }] };
}

/**
 * A leaf's display mesh where it is drawn: its vertices in the model's frame, three coordinates each, by the
 * placement the vertex shader applies (`PreviewPlanLeaf`). The software reference of the drawing's vertices.
 */
function vertices( leaf : PreviewPlanLeaf ) : Float64Array {
    const u = leaf.mesh.positions, out = new Float64Array( u.length ), m = ( i : number ) => at( leaf.matrix, i );
    for (let i = 0; i < u.length; i += 3) {
        const k = leaf.taper[0] + (leaf.taper[1] - leaf.taper[0]) * at( u, i + 2 );
        const x = at( u, i ) * k * leaf.scale[0], y = at( u, i + 1 ) * k * leaf.scale[1], z = at( u, i + 2 ) * leaf.scale[2];
        for (let c = 0; c < 3; c++) out[i + c] = m( c ) * x + m( 4 + c ) * y + m( 8 + c ) * z + m( 12 + c );
    }
    return out;
}

/**
 * The software reference of the shader's rule: what becomes of a point p (in the model's frame) of leaf `own`'s
 * display mesh, read from the plan's own numbers (`rows`, `values`) with `Canonical.insidePacked` and
 * `Canonical.kept`. The tests cast rays with it; a drawing does the same per fragment.
 */
function kept( tree : ModelPreview, plan : PreviewPlan, own : number, p : ArrayLike<number> ) : -1 | 0 | 1 {
    if (tree.unsupported != null) throw new Error( "PreviewPlans: no preview tree" );
    let next = 0;
    const inside = tree.leaves.map( (l, j) => {
        const k = Canonical.pack( l.shape ), start = next;
        next += k.values.length;
        if (j == own) return false;
        const row = ( i : number ) => at( plan.rows, 12 * j + 4 * i ) * at( p, 0 ) + at( plan.rows, 12 * j + 4 * i + 1 ) * at( p, 1 ) + at( plan.rows, 12 * j + 4 * i + 2 ) * at( p, 2 ) + at( plan.rows, 12 * j + 4 * i + 3 );
        return Canonical.insidePacked( k.kind, plan.values, start, [row( 0 ), row( 1 ), row( 2 )] );
    } );
    return Canonical.kept( tree.form, inside, own );
}

/**
 * The persistent name of the face of leaf `leaf` that the ray caster reports as surface `face` (`gFace`), as the exact
 * part names it ("<leaf>.<face>", `Model`): a box's "-x" ... "+z", a cylinder's "tube", "start cap" (at `to`) and "end
 * cap", a cone's "side", "bottom" and "top", a prism's "bottom", "top" and "outer.<rank>" (the profile's segments from the
 * first corner's arc on, an arc counted after the side that reaches it, a side of no length not counted). A face the
 * exact part splits in pieces ("#1", "#2") is named without its piece.
 */
function faceName( tree : ModelPreview, leaf : number, face : number ) : string | null {
    if (tree.unsupported != null) return null;
    if (leaf < 0 || leaf >= tree.leaves.length || face < 0) return null;
    const l = need( tree.leaves[leaf] );
    const s = l.shape;
    let f : string | null;
    if (s.kind == "box") f = ["-x", "+x", "-y", "+y", "-z", "+z"][face] ?? null;
    else if (s.kind == "cylinder") f = ["tube", "end cap", "start cap"][face] ?? null;
    else if (s.kind == "cone") f = ["side", "bottom", "top"][face] ?? null;
    else if (s.kind == "revolution") f = s.pieces[face]?.name ?? null;
    else if (s.kind == "tube") f = ["tube", "start cap", "end cap"][face] ?? null;
    else if (s.kind == "extrusion") f = face == 0 ? "bottom" : face == 1 ? "top" : s.pieces[face - 2]?.name ?? null;
    else if (s.kind == "polyhedron") f = s.faces[face]?.name ?? null;
    else if (face < 2) f = face == 0 ? "bottom" : "top";
    else {
        const v = Canonical.pack( s ).values, n = s.outline.length, rank = new Map<number, number>();
        let r = 0;
        for (let k = 1; k <= n; k++) {
            const side = k - 1, o = 4 + 12 * side, c = k % n;
            if (Fdlibm.hypot( at( v, o + 2 ) - at( v, o ), at( v, o + 3 ) - at( v, o + 1 ) ) >= DESCRIBE_ZERO) rank.set( 2 + 2 * side, r++ );
            if (at( v, 4 + 12 * c + 10 ) > 0) rank.set( 3 + 2 * c, r++ );
        }
        const k = rank.get( face );
        f = k == null ? null : `outer.${String( k )}`;
    }
    return f == null ? null : `${l.name}.${f}`;
}

/**
 * Turns a preview tree (`Model.previewTree`) into what a drawing adapter draws (#497): the display meshes, their
 * placements, and the fragment shader's membership functions and expression, generated from the same packed numbers
 * `Canonical.insidePacked` reads, so that the shader and the TypeScript formulas cannot drift apart.
 */
export const PreviewPlans = Object.freeze( { GLSL, expression, plan, ofMesh, vertices, kept, faceName } );
