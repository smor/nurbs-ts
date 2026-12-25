import { Fdlibm } from "../core/Fdlibm.js";
import { RAY_CULL_PAD_REL, RAY_DATA_WIDTH, RAY_HAIR_ABS, RAY_HAIR_REL, RAY_ISLAND_PAD, RAY_ISLAND_PAD_REL, RAY_PARALLEL, RAY_QUADRATIC_FLAT, RAY_RIM, RAY_SAME_POINT, RAY_UNBOUNDED } from "../core/Constants.js";
import { Canonical, type CanonicalForm, type CanonicalHit, type CanonicalPacked, type CanonicalShape, type Triple } from "./Canonical.js";
import { CanonicalPolyhedron } from "./CanonicalPolyhedron.js";
import { CanonicalRevolution } from "./CanonicalRevolution.js";
import { CanonicalTube } from "./CanonicalTube.js";
import { CanonicalRegion } from "./CanonicalRegion.js";
import { CanonicalSupport } from "./CanonicalSupport.js";
import { RayRoots } from "./RayRoots.js";
import type { ModelPreview, ModelPreviewLeaf } from "./Model.js";
import { PreviewPlans } from "./PreviewPlans.js";

/**
 * A part drawn by rays (#650, slice 2), as plain data for a drawing adapter, which needs no kernel code to draw it:
 *
 * * `key` names the program: while it stays the same (the same kinds of leaves in the same order, prisms with as many
 *   points, the same expression), a change is new numbers in `rows` and `values` alone;
 * * `glsl` is GLSL ES 3.00 for a fragment shader: the uniforms `uPreviewRows` and `uPreviewValues` (arrays of vec4,
 *   `rows.length / 4` and `values.length / 4` long), `const float RAY_UNBOUNDED` (a drawing adapter reads a miss
 *   through it), and `void rayTrace( vec3 o, vec3 d )`, which leaves in the globals
 *   `gT`, `gN`, `gLeaf` and `gFace` the nearest point of the part on the ray o + t d (d of unit length, in the model's
 *   frame): its t (`RAY_UNBOUNDED`, 1e30, when the ray misses), its normal in the model's frame (not of unit length, of
 *   either side), its leaf and the leaf's face (`faces` names it); `bool rayInside( vec3 p )`, whether p is in the
 *   part; and, where the shader defines `RAY_VOLUME`, `float rayLength( vec3 o, vec3 d )`, how much of the ray lies in
 *   the part (`RayPlans.length`), which a grid of parallel rays sums into the part's volume (a picture's shader leaves it
 *   out, and compiles no more for it);
 * * `rows`: for each leaf, the three rows of the map from the model's frame to its formula's frame;
 * * `values`: the leaves' packed values (`CanonicalPacked`), one after the other; `kinds` and `offsets` (in vec4) say
 *   where each leaf's start; `form` is the part's Boolean expression over the leaves;
 * * `hits`: the most crossings a ray's list keeps (the shader's list is this long: the leaves' most, up to
 *   `RAY_MAX_HITS`); `windows`: how many times a ray's crossings may be gathered again beyond the last group a full list
 *   held whole (`RAY_MAX_WINDOWS`);
 * * `faces`: for each leaf, the persistent name of each of its faces as the exact part names them ("base.+z",
 *   "T/hole.tube"), by the face index the ray caster reports (`Canonical.hits`). A face the exact part splits into pieces
 *   ("base.+z#2") is named without its piece;
 * * `facesKey`: the faces' names as one text, the same for the same names, so that a view tells at once whether they
 *   changed (a drag's plans keep them);
 * * `bounds`: a box that holds the part (`RayPlans.bounds`), which the volume's grid of rays spans.
 */
export interface RayPlan {
    key : string, glsl : string, rows : Float32Array, values : Float32Array,
    kinds : Array<CanonicalShape["kind"]>, offsets : Array<number>, form : CanonicalForm, hits : number, windows : number,
    faces : Array<Array<string>>,
    facesKey : string,
    /** A box that holds the part (`RayPlans.bounds`), or null when the tree gives none: the volume's grid spans it. */
    bounds : RayBounds | null,
    /**
     * With `RayPlanOptions.islands` (a shelf): the islands, the top union's operands merged while their boxes meet, each
     * with its leaves and its box (its leaves' exact boxes, grown by `RAY_ISLAND_PAD`). A ray traces only the islands
     * whose boxes it enters, each alone; a point is judged by its island's leaves alone. Undefined for a part.
     */
    islands? : Array<RayIsland>,
    /**
     * Whether `glsl` reads `rows` then `values` from the RGBA float texture `uPreviewData` (`RAY_DATA_WIDTH` texels a
     * row, `rows` first, then `values`) in place of the two uniform arrays: a plan past `maxVectors` made with
     * `dataTexture`. Undefined or false: the uniforms.
     */
    texture? : boolean,
    /** With `texture`: the texels a row of the texture holds (`RAY_DATA_WIDTH`), which the GLSL reads it by. */
    dataWidth? : number,
    /**
     * Where the leaves' culling boxes start in `values`, in vec4 (#650 slice 7b): two vec4 a leaf (its min and its max,
     * each with a 0), the leaf's control-point box placed and grown (`RAY_CULL_PAD_REL`). The shader skips a leaf whose box
     * the ray's line misses and takes a point outside a leaf's box as out of it (in its `fast` program). Undefined when it does not cull:
     * a plan of one leaf, a `reference` plan, or a plan whose boxes would pass `maxVectors`.
     */
    boxAt? : number,
    /**
     * The same plan's faster program, with slice 7b's levers (#650): the leaves culled by their boxes (`boxAt`) and the
     * root solver written for each degree its shapes solve (`RayRoots.glslFor`: a region's cubics, a revolution's
     * sextics). It draws faster but compiles longer; `glsl` is the reference program (`reference`), which reads the same
     * numbers. The view draws `glsl` first, compiles this in the background and swaps it in: the same pictures, byte for
     * byte. Undefined where there is neither a leaf to cull nor a polynomial to solve, and for a `reference` plan.
     */
    fast? : string,
    /**
     * The part's tree for the generic program (`RayPlans.GENERIC`, #650 slice 7c): a header, each leaf's kind, the offset
     * of its numbers and its island, the expression in postfix and the islands' tables, as vec4 (`RAY_DATA_WIDTH` texels a
     * row); the generic program reads this, then `rows`, then `values`, from one float texture (`RayPlans.genericData`).
     * The same for every plan of one key. Undefined where the generic program cannot draw the plan: an expression nested
     * deeper than `RAY_GENERIC_DEPTH`.
     */
    code? : Float32Array,
    unsupported? : undefined,
}

/** An island of a shelf's plan (`RayPlan.islands`): its leaves and the box that holds them. */
export interface RayIsland { leaves : Array<number>, box : RayBounds }

/** An axis-aligned box of the model's frame. */
export interface RayBounds { min : Triple, max : Triple }

/** What a ray plan is made with. */
export interface RayPlanOptions {
    /**
     * How many vec4 of uniforms the plan may take (200 when left out: WebGL 2 promises a fragment shader 224, and the
     * drawing's own take a few). A tree that needs more gives no plan, and says so.
     */
    maxVectors? : number;
    /**
     * Plan the tree's top union in islands (`RayPlan.islands`, #650 slice 6): a shelf's pieces. A part's plan never
     * takes it, so it stays the same program.
     */
    islands? : boolean;
    /**
     * With more vectors than `maxVectors`, read the numbers from a float texture (`RayPlan.texture`) rather than refuse
     * the tree. The drawing must bind `uPreviewData`.
     */
    dataTexture? : boolean;
    /**
     * With `islands`: each leaf's exact box as placed (`RayPlans.leafBoxes`), when the caller keeps them (a shelf's pieces
     * unchanged by an edit); computed here when left out.
     */
    leafBoxes? : ReadonlyArray<RayBounds | null>;
    /**
     * A leaf's packing, its shape's `Canonical.pack`, when the caller keeps it (#650 slice 7e: a shelf's pieces that a
     * value did not change, kept by the preview worker): given the leaf and its index in the tree, it must answer what
     * `Canonical.pack` answers for that leaf's shape, and the answer is only read. Packed here when left out.
     */
    pack? : ( leaf : ModelPreviewLeaf, index : number ) => CanonicalPacked;
    /**
     * Write the program without slice 7b's speed levers (#650): every leaf gathered along every ray and judged at every
     * point, and the generic root solver. The tests hold the fast program's pictures to it, byte for byte; the drawing
     * never asks it.
     */
    reference? : boolean;
}

/** The nearest point of a part on a ray (`RayPlans.trace`): its distance, its leaf, the leaf's face and its outward normal (unit length, model frame). */
export interface RayHit { t : number, leaf : number, face : number, normal : Triple }

// the uniform vectors a plan may take when the caller names no limit: WebGL 2's least MAX_FRAGMENT_UNIFORM_VECTORS
// (224, OpenGL ES 3.0.6 table 6.33) less 24 for the drawing's own uniforms (as PreviewPlans)
const MAX_VECTORS = 200;

/**
 * The most crossings of a ray with a part's leaves the shader keeps (four arrays of this length, in the registers of each
 * pixel's thread): a plan's list is the sum of its leaves' most (`Canonical.maxHits`) up to this. When a ray has more
 * (a curved shape's worst case counts every root a segment's polynomial may have: three per segment of an extrusion,
 * which real rays never all meet), the nearest are kept, and the rest gathered again beyond them (`RAY_MAX_WINDOWS`). 32 since
 * slice 4 (it was 128): the arrays and their sort cost each pixel their length, and the helix tube's picture took 30 ms
 * of a GPU's time at 128 against 14 at 32; every first point, membership and volume `testRaysCoverage.cjs` and
 * `testRayShapes.cjs` print was the same at 32 as at 128.
 */
const RAY_MAX_HITS = 32;

/**
 * The most windows a ray's crossings are gathered in (`RayPlan.windows`): when a ray's list drops crossings (more than
 * `RAY_MAX_HITS`), the walk stops at the last group it holds whole, and the crossings beyond are gathered again, up to
 * this many times. A plan takes as many as its leaves' most crossings need at half a list a window
 * (ceil( sum / (RAY_MAX_HITS / 2) )), at least 1, at most this. A ray that still overflows in its last window is never
 * taken to miss (the shader's `rayResolve`, `trace`), and its length is marked unknown (`rayLength`'s `gOver`, `length`
 * gives NaN): the volume by rays then gives no number.
 */
const RAY_MAX_WINDOWS = 64;

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "RayPlans: an index past the end of a list" );
    return x;
}
function at<T>( a : ArrayLike<T>, i : number ) : T { return need( a[i] ); }

// the shader's number of each kind (`rayMember`, `rayHit`)
const KIND : { [kind in CanonicalShape["kind"]] : number } = { box : 0, cylinder : 1, cone : 2, prism : 3, extrusion : 4, polyhedron : 5, revolution : 6, tube : 7 };
const MEMBER : { [kind in CanonicalShape["kind"]] : string } = { box : "previewBox", cylinder : "previewCylinder", cone : "previewCone", prism : "previewPrism",
    extrusion : "rayExtrusion", polyhedron : "rayPolyhedron", revolution : "rayRevolution", tube : "rayTube" };
const HIT : { [kind in CanonicalShape["kind"]] : string } = {
    box : "rayHitBox( j, at, lo, ld );", cylinder : "rayHitRound( j, lo, ld, uPreviewValues[at].x, uPreviewValues[at].x, uPreviewValues[at].y );",
    cone : "rayHitRound( j, lo, ld, uPreviewValues[at].x, uPreviewValues[at].y, uPreviewValues[at].z );", prism : "rayHitPrism( j, at, lo, ld );",
    extrusion : "rayHitExtrusion( j, at, lo, ld );", polyhedron : "rayHitPolyhedron( j, at, lo, ld );", revolution : "rayHitRevolution( j, at, lo, ld );", tube : "rayHitTube( j, at, lo, ld );",
};
// the GLSL each kind needs beyond the ray caster's own (written once however many leaves of the kind the tree has)
const SHAPE_GLSL : { [kind in CanonicalShape["kind"]]? : Array<string> } = {
    extrusion : [RayRoots.GLSL, CanonicalRegion.GLSL], polyhedron : [CanonicalPolyhedron.GLSL], revolution : [RayRoots.GLSL, CanonicalRegion.GLSL, CanonicalRevolution.GLSL], tube : [CanonicalTube.GLSL],
};

const glslFloat = ( x : number ) : string => { const s = String( x ); return /[.e]/.test( s ) ? s : s + ".0"; };

/**
 * The ray caster in GLSL ES 3.00, `Canonical.hits` and `RayPlans.trace` line for line. The crossings are gathered first
 * and judged after, from one place: a call of the membership per crossing site would have the compiler copy the whole
 * expression at each.
 */
const TRACE_GLSL = `
float gT;
vec3 gN;
int gLeaf;
int gFace;
float hT[RAY_HITS];
vec3 hN[RAY_HITS];
int hJ[RAY_HITS];
int hF[RAY_HITS];
int hCount;
int hFrom;
// a window of the ray (RAY_WINDOWS, RayPlans.plan): the crossings beyond hAfter are gathered; hOver, whether one was
// dropped (the list full); hNext, where the next window starts; gOver, a length whose crossings outran every window
bool hOver;
float hAfter;
float hNext;
bool gOver;
vec3 rayLocalDir( int j, vec3 d ) {
return vec3( dot( uPreviewRows[3 * j].xyz, d ), dot( uPreviewRows[3 * j + 1].xyz, d ), dot( uPreviewRows[3 * j + 2].xyz, d ) );
}
void rayConsider( int j, int f, float t, vec3 n ) {
if (!(t > hAfter)) return;
// one crossing found twice by a leaf (the joint of two segments, a double root): kept once
float hair = RAY_HAIR_ABS + RAY_HAIR_REL * t;
for (int m = 0; m < RAY_HITS; m++) { int r = hFrom + m; if (r >= hCount) break; if (hJ[r] == j && hF[r] == f && abs( hT[r] - t ) <= hair) return; }
int k = hCount;
if (hCount >= RAY_HITS) {
    // the list is full: the farthest crossing gives its place to a nearer one (or the new one is left out): one is dropped
    hOver = true;
    k = 0;
    for (int m = 1; m < RAY_HITS; m++) if (hT[m] > hT[k]) k = m;
    if (!(t < hT[k])) return;
} else hCount++;
hT[k] = t; hN[k] = n; hJ[k] = j; hF[k] = f;
}
void rayHitBox( int j, int at, vec3 lo, vec3 ld ) {
vec3 mn = uPreviewValues[at].xyz, mx = uPreviewValues[at + 1].xyz, t0, t1;
for (int i = 0; i < 3; i++) {
    if (abs( ld[i] ) < RAY_PARALLEL) {
        if (lo[i] < mn[i] || lo[i] > mx[i]) return;
        t0[i] = -RAY_UNBOUNDED; t1[i] = RAY_UNBOUNDED;
    } else {
        t0[i] = (mn[i] - lo[i]) / ld[i]; t1[i] = (mx[i] - lo[i]) / ld[i];
    }
}
vec3 tn = min( t0, t1 ), tf = max( t0, t1 );
float a = max( max( tn.x, tn.y ), tn.z ), b = min( min( tf.x, tf.y ), tf.z );
if (a > b) return;
int ia = a == tn.x ? 0 : a == tn.y ? 1 : 2, ib = b == tf.x ? 0 : b == tf.y ? 1 : 2;
rayConsider( j, 2 * ia + (t0[ia] == a ? 0 : 1), a, ia == 0 ? vec3( 1, 0, 0 ) : ia == 1 ? vec3( 0, 1, 0 ) : vec3( 0, 0, 1 ) );
rayConsider( j, 2 * ib + (t0[ib] == b ? 0 : 1), b, ib == 0 ? vec3( 1, 0, 0 ) : ib == 1 ? vec3( 0, 1, 0 ) : vec3( 0, 0, 1 ) );
}
void rayHitRound( int j, vec3 lo, vec3 ld, float r0, float r1, float h ) {
float dd = dot( ld.xy, ld.xy ), d2 = dd + ld.z * ld.z, s0 = -dot( lo - vec3( 0.0, 0.0, 0.5 * h ), ld ) / d2;
vec3 p = lo + s0 * ld;
float k = (r1 - r0) / h, w = r0 + k * p.z;
float a = dd - k * k * ld.z * ld.z, b = dot( p.xy, ld.xy ) - k * w * ld.z, c = dot( p.xy, p.xy ) - w * w;
for (int s = 0; s < 2; s++) {
    float t;
    if (abs( a ) > RAY_QUADRATIC_FLAT * d2) { float disc = b * b - a * c; if (disc < 0.0) break; t = (-b + (s == 0 ? -1.0 : 1.0) * sqrt( disc )) / a; }
    else { if (s == 1 || abs( b ) < RAY_PARALLEL) break; t = -c / (2.0 * b); }
    vec3 q = p + t * ld;
    float rz = r0 + k * q.z;
    if (q.z >= -RAY_RIM * h && q.z <= (1.0 + RAY_RIM) * h && rz >= 0.0) rayConsider( j, 0, t + s0, vec3( q.xy, -k * rz ) );
}
if (abs( ld.z ) > RAY_PARALLEL) for (int s = 0; s < 2; s++) {
    float z = s == 0 ? 0.0 : h, r = s == 0 ? r0 : r1, t = (z - lo.z) / ld.z;
    vec2 q = lo.xy + t * ld.xy;
    if (dot( q, q ) <= r * r * (1.0 + RAY_RIM) * (1.0 + RAY_RIM)) rayConsider( j, 1 + s, t, vec3( 0, 0, 1 ) );
}
}
void rayHitPrism( int j, int at, vec3 lo, vec3 ld ) {
vec4 head = uPreviewValues[at];
float h = head.x;
int n = int( head.y );
if (abs( ld.z ) > RAY_PARALLEL) for (int s = 0; s < 2; s++) {
    float t = ((s == 0 ? 0.0 : h) - lo.z) / ld.z;
    vec3 q = lo + t * ld;
    if (previewPrism( vec3( q.xy, 0.5 * h ), at )) rayConsider( j, s, t, vec3( 0, 0, 1 ) );
}
for (int i = 0; i < n; i++) {
    int ofs = at + 1 + 3 * i;
    vec4 side = uPreviewValues[ofs];
    vec2 e = side.zw - side.xy, w = side.xy - lo.xy;
    float den = ld.x * e.y - ld.y * e.x;
    if (abs( den ) > RAY_PARALLEL) {
        float t = (w.x * e.y - w.y * e.x) / den, u = (w.x * ld.y - w.y * ld.x) / den, z = lo.z + t * ld.z;
        if (u >= -RAY_RIM && u <= 1.0 + RAY_RIM && z >= -RAY_RIM * h && z <= (1.0 + RAY_RIM) * h) rayConsider( j, 2 + 2 * i, t, vec3( e.y, -e.x, 0.0 ) );
    }
    vec4 ch = uPreviewValues[ofs + 1], c = uPreviewValues[ofs + 2];
    if (!(c.z > 0.0)) continue;
    vec2 oc = lo.xy - c.xy;
    float a = dot( ld.xy, ld.xy ), b = dot( oc, ld.xy ), disc = b * b - a * (dot( oc, oc ) - c.z * c.z);
    if (!(a > RAY_PARALLEL && disc >= 0.0)) continue;
    for (int s = 0; s < 2; s++) {
        float t = (-b + (s == 0 ? -1.0 : 1.0) * sqrt( disc )) / a;
        vec2 q = lo.xy + t * ld.xy;
        float z = lo.z + t * ld.z;
        float sq = (ch.z - ch.x) * (q.y - ch.y) - (ch.w - ch.y) * (q.x - ch.x), sc = (ch.z - ch.x) * (c.y - ch.y) - (ch.w - ch.y) * (c.x - ch.x);
        if (z >= -RAY_RIM * h && z <= (1.0 + RAY_RIM) * h && sq * sc < 0.0) rayConsider( j, 3 + 2 * i, t, vec3( q - c.xy, 0.0 ) );
    }
}
}
void raySort() {
for (int i = 1; i < RAY_HITS; i++) {
    if (i >= hCount) break;
    float t = hT[i]; vec3 n = hN[i]; int j = hJ[i], f = hF[i];
    int k = i - 1;
    for (int m = 0; m < RAY_HITS; m++) {
        if (k < 0 || hT[k] <= t) break;
        hT[k + 1] = hT[k]; hN[k + 1] = hN[k]; hJ[k + 1] = hJ[k]; hF[k + 1] = hF[k];
        k--;
    }
    hT[k + 1] = t; hN[k + 1] = n; hJ[k + 1] = j; hF[k + 1] = f;
}
}
bool rayResolve( vec3 o, vec3 d, bool last ) {
raySort();
if (hCount == 0) return true;
bool was = rayInside( o + 0.5 * (hAfter + hT[0]) * d );
int i = 0;
for (int g = 0; g < RAY_HITS; g++) {
    if (i >= hCount) return true;
    float hair = RAY_HAIR_ABS + RAY_HAIR_REL * hT[i];
    int e = i + 1;
    for (int m = 0; m < RAY_HITS; m++) {
        if (e >= hCount || hT[e] - hT[i] > hair) break;
        bool same = false;
        for (int q = 0; q < RAY_HITS; q++) { int r = i + q; if (r >= e) break; if (hJ[r] == hJ[e] && hF[r] != hF[e]) { same = true; break; } }
        if (same) break;
        e++;
    }
    // a list that dropped crossings: they all lie at or beyond its last one, so its last group may lack some, and what
    // follows it is unknown. The next window starts after the group before it; in the last window (or with no group
    // before it) the ray is taken to enter the part there: an overflowed list never gives a miss
    bool open = hOver && e >= hCount;
    if (open && !last && i > 0) { hNext = hT[i - 1]; return false; }
    bool now = open || (e < hCount && rayInside( o + 0.5 * (hT[e - 1] + hT[e]) * d ));
    if (!was && now) {
        int best = -1, some = -1;
        for (int m = 0; m < RAY_HITS; m++) {
            int q = i + m;
            if (q >= e) break;
            int jq = hJ[q];
            vec3 nq = hN[q].x * uPreviewRows[3 * jq].xyz + hN[q].y * uPreviewRows[3 * jq + 1].xyz + hN[q].z * uPreviewRows[3 * jq + 2].xyz;
            if (dot( nq, nq ) > 0.0 && (best < 0 || jq < hJ[best])) best = q;
            if (some < 0) some = q;
        }
        if (best < 0) best = some >= 0 ? some : i;
        int j = hJ[best];
        vec3 n = hN[best];
        gT = hT[best]; gLeaf = j; gFace = hF[best];
        gN = n.x * uPreviewRows[3 * j].xyz + n.y * uPreviewRows[3 * j + 1].xyz + n.z * uPreviewRows[3 * j + 2].xyz;
        if (!(dot( gN, gN ) > 0.0)) gN = -d;
        return true;
    }
    was = now;
    i = e;
}
return true;
}
void rayTrace( vec3 o, vec3 d ) {
gT = RAY_UNBOUNDED; gLeaf = -1; gFace = -1; gN = vec3( 0.0 );
hAfter = 0.0;
for (int w = 0; w < RAY_WINDOWS; w++) {
    hCount = 0; hOver = false;
    for (int j = 0; j < RAY_LEAVES; j++) { hFrom = hCount; rayHit( j, o, d ); }
    if (rayResolve( o, d, w == RAY_WINDOWS - 1 )) return;
    hAfter = hNext;
}
}
#ifdef RAY_VOLUME
float rayLength( vec3 o, vec3 d ) {
float total = 0.0, a = 0.0;
gOver = false; hAfter = 0.0;
for (int w = 0; w < RAY_WINDOWS; w++) {
    hCount = 0; hOver = false;
    for (int j = 0; j < RAY_LEAVES; j++) { hFrom = hCount; rayHit( j, o, d ); }
    raySort();
    for (int i = 0; i < RAY_HITS; i++) {
        if (i >= hCount) break;
        float b = hT[i];
        if (b > a && rayInside( o + 0.5 * (a + b) * d )) total += b - a;
        a = b;
    }
    // the spans up to the last crossing kept are whole (the crossings dropped lie at or beyond it): the next window goes on from it
    if (!hOver) return total;
    hAfter = a;
}
gOver = true;
return total;
}
#endif
`;

/**
 * The persistent names of a leaf's faces by the index the ray caster reports (`Canonical.hits`), as the exact part names
 * them: "<leaf>.<face>" (`Model`): a box's "-x" … "+z"; a cylinder's "tube", "start cap" (at `from`) and "end cap"; a
 * cone's "side", "bottom" and "top"; a prism's "bottom", "top" and "outer.<k>", its profile's segments counted from the
 * first corner's arc on, each side before the arc it reaches, a side of no length not counted (`Model.outlineProfile`);
 * an extrusion's caps and its pieces' own names; a polyhedron's faces' own names; a revolution's pieces' names; a tube's "tube", "start cap" and "end cap". An index with no face (a prism's arc at
 * a sharp corner) is named "".
 */
function faceNames( leaf : ModelPreviewLeaf ) : Array<string> {
    const s = leaf.shape, named = ( list : Array<string> ) => list.map( f => f == "" ? "" : `${leaf.name}.${f}` );
    switch (s.kind) {
        case "box": return named( ["-x", "+x", "-y", "+y", "-z", "+z"] );
        case "cylinder": return named( ["tube", "start cap", "end cap"] );
        case "cone": return named( ["side", "bottom", "top"] );
        case "prism": {
            const v = Canonical.pack( s ).values, n = s.outline.length, faces = ["bottom", "top"];
            for (let i = 0; i < n; i++) faces.push( "", "" );
            let k = 0;
            for (let c = 1; c <= n; c++) {
                const side = c - 1, o = 4 + 12 * side, corner = c % n;
                if (Fdlibm.hypot( at( v, o + 2 ) - at( v, o ), at( v, o + 3 ) - at( v, o + 1 ) ) >= RAY_SAME_POINT) faces[2 + 2 * side] = `outer.${String( k++ )}`;
                if (at( v, 4 + 12 * corner + 10 ) > 0) faces[3 + 2 * corner] = `outer.${String( k++ )}`;
            }
            return named( faces );
        }
        case "extrusion": return named( [s.caps?.[0] ?? "bottom", s.caps?.[1] ?? "top", ...s.pieces.map( p => p.name )] );
        case "polyhedron": return named( s.faces.map( f => f.name ) );
        case "revolution": return named( s.pieces.map( p => p.name ) );
        case "tube": return named( ["tube", "start cap", "end cap"] );
    }
}

// the shapes' code of a plan, by its kinds (in order) and the degrees its solver writes out (`plan`): a few dozen entries at
// most, one per set of kinds met
const SHAPES_KEPT = new Map<string, string>();

/**
 * The ray plan of a preview tree (`Model.previewTree`), or why there is none: the tree's own reason, or that it needs
 * more uniforms than the drawing has (`maxVectors`).
 */
function plan( tree : ModelPreview, options : RayPlanOptions = {} ) : RayPlan | { unsupported : string, feature? : string } {
    if (tree.unsupported != null) return tree;
    const rows : Array<number> = [], values : Array<number> = [], kinds : Array<CanonicalShape["kind"]> = [], offsets : Array<number> = [], keys : Array<string> = [];
    let hits = 0;
    for (const [j, l] of tree.leaves.entries()) {
        const k = options.pack != null ? options.pack( l, j ) : Canonical.pack( l.shape ), start = values.length;
        for (const row of Canonical.inverse( Canonical.compose( l.matrix, k.frame ) )) rows.push( row[0], row[1], row[2], row[3] );
        values.push( ...k.values );
        kinds.push( k.kind );
        offsets.push( start / 4 );
        // (the program reads a leaf's counts from its numbers, but the uniform arrays' lengths are written in it)
        keys.push( l.shape.kind == "prism" ? `prism${String( l.shape.outline.length )}` : l.shape.kind == "box" || l.shape.kind == "cylinder" || l.shape.kind == "cone" ? k.kind : `${k.kind}${String( k.values.length )}` );
        hits += Canonical.maxHits( k.kind, k.values, 0 );
    }
    // a shelf's islands: each one's box after the leaves' values, and its own crossings' most (a ray gathers one island at a time)
    const islands = options.islands === true ? islandsOf( tree, options.leafBoxes ) : null;
    const islandAt = values.length / 4;
    if (islands != null) {
        for (const g of islands) values.push( g.box.min[0], g.box.min[1], g.box.min[2], 0, g.box.max[0], g.box.max[1], g.box.max[2], 0 );
        hits = Math.max( 0, ...islands.map( g => g.leaves.reduce( ( n, j ) => n + Canonical.maxHits( at( kinds, j ), values, 4 * at( offsets, j ) ), 0 ) ) );
    }
    const vectors = (rows.length + values.length) / 4, max = options.maxVectors ?? MAX_VECTORS;
    const texture = vectors > max && options.dataTexture === true;
    if (vectors > max && !texture) return { unsupported : `the part has too many operands to be drawn by rays (${String( tree.leaves.length )} operands need ${String( vectors )} uniform vectors, the limit is ${String( max )})` };
    // the leaves' boxes for culling (slice 7b), after the islands' boxes: not for one leaf (nothing to skip), nor for the
    // reference program, nor where they would pass the uniforms (the plan is then written without culling, not refused)
    const n = tree.leaves.length, reference = options.reference === true;
    const cull = !reference && n > 1 && (texture || vectors + 2 * n <= max);
    const boxAt = values.length / 4;
    if (cull) for (const l of tree.leaves) { const b = leafBox( l ); values.push( b.min[0], b.min[1], b.min[2], 0, b.max[0], b.max[1], b.max[2], 0 ); }
    const windows = Math.max( 1, Math.min( RAY_MAX_WINDOWS, Math.ceil( hits / (RAY_MAX_HITS / 2) ) ) );
    hits = Math.min( hits, RAY_MAX_HITS );
    const N = String( n ), expr = PreviewPlans.expression( tree.form );
    const used = [...new Set( kinds )];
    const head = `uniform vec4 uPreviewRows[${String( rows.length / 4 )}];\nuniform vec4 uPreviewValues[${String( values.length / 4 )}];\n`
        + `const int RAY_LEAVES = ${N};\nconst int RAY_HITS = ${String( Math.max( 1, hits ) )};\nconst int RAY_WINDOWS = ${String( windows )};\n`
        + `const float RAY_PARALLEL = ${glslFloat( RAY_PARALLEL )};\nconst float RAY_QUADRATIC_FLAT = ${glslFloat( RAY_QUADRATIC_FLAT )};\nconst float RAY_RIM = ${glslFloat( RAY_RIM )};\n`
        + `const float RAY_UNBOUNDED = ${glslFloat( RAY_UNBOUNDED )};\nconst float RAY_HAIR_ABS = ${glslFloat( RAY_HAIR_ABS )};\nconst float RAY_HAIR_REL = ${glslFloat( RAY_HAIR_REL )};\n`
        + `const int RAY_KIND[${N}] = int[${N}]( ${kinds.map( k => String( KIND[k] ) ).join( ", " )} );\n`
        + `const int RAY_AT[${N}] = int[${N}]( ${offsets.map( String ).join( ", " )} );\n`;
    const culled = `const float RAY_ISLAND_PAD_REL = ${glslFloat( RAY_ISLAND_PAD_REL )};\nconst int RAY_BOX_AT = ${String( boxAt )};\n`;
    // each kind's membership and crossings written once and called from one place, a switch on the leaf's kind (a call per
    // leaf would have the compiler copy a kind's whole code at each); only the kinds the tree has
    // (`c`: with the leaves' culling, the faster program's)
    const memberOf = ( c : boolean ) => (c ? CULL_GLSL : "") + "bool rayMember( int j, vec3 p ) {\n" + (c ? "    if (!rayLeafHolds( j, p )) return false;\n" : "")
        + "    vec3 q = previewLocal( j, p );\n    int k = RAY_KIND[j], at = RAY_AT[j];\n"
        + used.map( k => `    if (k == ${String( KIND[k] )}) return ${MEMBER[k]}( q, at );` ).join( "\n" ) + "\n    return false;\n}\n";
    const member = ( c : boolean ) => islands == null ? memberOf( c ) + `bool rayInside( vec3 p ) {\n    bool x[${N}];\n    for (int j = 0; j < ${N}; j++) x[j] = rayMember( j, p );\n    return ${expr};\n}\n`
        // a shelf: a point is judged by the leaves of the island being traced alone (gIsland); the others' are false, as a
        // point of an island's box lies in no other island's leaves
        : islandHead( islands, islandAt, n ) + memberOf( c )
          + `bool rayInside( vec3 p ) {\n    bool x[${N}];\n    for (int j = 0; j < ${N}; j++) x[j] = false;\n`
          + "    for (int k = RAY_ISLAND_START[gIsland]; k < RAY_ISLAND_START[gIsland + 1]; k++) { int j = RAY_ISLAND_LEAF[k]; x[j] = rayMember( j, p ); }\n"
          + `    return ${expr};\n}\n`;
    const hit = ( c : boolean ) => "void rayHit( int j, vec3 o, vec3 d ) {\n" + (c ? "    if (!rayLeafMet( j, o, d )) return;\n" : "") + "    vec3 lo = previewLocal( j, o ), ld = rayLocalDir( j, d );\n    int k = RAY_KIND[j], at = RAY_AT[j];\n"
        + used.map( k => `    if (k == ${String( KIND[k] )}) { ${HIT[k]} return; }` ).join( "\n" ) + "\n}\n";
    const traced = islands == null ? TRACE_GLSL : TRACE_GLSL.slice( 0, TRACE_GLSL.indexOf( "void rayTrace(" ) ) + ISLAND_TRACE_GLSL;
    const trace = ( c : boolean ) => traced.replace( "void raySort(", `${hit( c )}void raySort(` );
    // slice 7b's levers, in the plan's `fast` program: the leaves culled, and the root solver written for its degree
    // (`RayRoots.glslFor`: the shapes' calls of the generic one go to it). Both make a program that draws faster and
    // compiles longer (culling 2 to 9 % more on a recent laptop GPU, the solver up to twice as long), so the first program
    // is the reference one, which the view draws at once; it compiles `fast` in the background and swaps it in
    const generic = [...new Set( used.flatMap( k => SHAPE_GLSL[k] ?? [] ) )].join( "" ), degrees = reference ? [] : [3, 6].filter( m => generic.includes( `raySolve( ${String( m )}, ` ) );
    // (kept by the kinds and degrees: a drag plans each value, and its shapes' code is the same at each)
    const shapesFor = ( ds : ReadonlyArray<number> ) : string => {
        const k = `${used.join( "," )} ${ds.join( "," )}`, known = SHAPES_KEPT.get( k );
        if (known != null) return known;
        const out = ds.length == 0 ? generic : ds.reduce( ( g, m ) => g.split( `raySolve( ${String( m )}, ` ).join( `raySolve${String( m )}( ` ), generic )
            .replace( RayRoots.GLSL, RayRoots.GLSL + ds.map( RayRoots.glslFor ).join( "" ) );
        SHAPES_KEPT.set( k, out );
        return out;
    };
    const programOf = ( ds : ReadonlyArray<number>, c : boolean ) : string => {
        const shapes = shapesFor( ds ), own = shapes == "" ? "" : "void rayConsider( int j, int f, float t, vec3 n );\n" + shapes;
        const g = head + (c ? culled : "") + PreviewPlans.GLSL + own + member( c ) + trace( c );
        return texture ? textured( g, "", ` + ${String( rows.length / 4 )}` ) : g;
    };
    const glsl = programOf( [], false ), fast = cull || degrees.length > 0 ? programOf( degrees, cull ) : null;
    const key = `rays ${keys.join( "," )} ${expr}` + (islands == null ? "" : ` islands ${islands.map( g => g.leaves.join( "," ) ).join( ";" )}`) + (texture ? " texture" : "")
        + (reference ? " reference" : cull ? " cull" : "");
    const faces = tree.leaves.map( faceNames );
    const code = genericCode( tree.form, kinds, offsets, hits, windows, islands, islandAt, rows.length / 4 );
    const plain = { key, glsl, rows : new Float32Array( rows ), values : new Float32Array( values ),
                    kinds, offsets, form : tree.form, hits, windows, faces, facesKey : JSON.stringify( faces ), ...(cull ? { boxAt } : {}), ...(fast != null ? { fast } : {}),
                    ...(code != null ? { code } : {}) };
    if (islands == null) return { ...plain, bounds : bounds( tree ) };
    // (a shelf's volume grid spans every island; each piece's its own island's box)
    const all = islands.reduce<RayBounds | null>( ( b, g ) => b == null ? { min : [...g.box.min], max : [...g.box.max] } : join( b, g.box ), null );
    return { ...plain, bounds : all, islands, ...(texture ? { texture : true, dataWidth : RAY_DATA_WIDTH } : {}) };
}

// the box round two boxes
const join = ( a : RayBounds, b : RayBounds ) : RayBounds => ({ min : [0, 1, 2].map( i => Math.min( at( a.min, i ), at( b.min, i ) ) ) as Triple, max : [0, 1, 2].map( i => Math.max( at( a.max, i ), at( b.max, i ) ) ) as Triple });
const meet = ( a : RayBounds, b : RayBounds ) : boolean => [0, 1, 2].every( i => at( a.min, i ) <= at( b.max, i ) && at( b.min, i ) <= at( a.max, i ) );

/**
 * The islands of a tree's top union (`RayPlan.islands`): its operands (an operand of a nested union is one too), each
 * with its leaves and the box of their exact boxes (`box`), grown by `RAY_ISLAND_PAD`, merged while two boxes meet (a
 * merge grows a box, which may then meet another). So a ray meets an island's solid only inside its box, and a point of an
 * island's box is in no other island's leaves. The spike's (`PreviewPlans.boxesAndIslands` at `spike/vue-exacte-v1`), on
 * exact boxes rather than control points' hulls.
 */
function islandsOf( tree : Extract<ModelPreview, { leaves : unknown }>, leafBoxes? : ReadonlyArray<RayBounds | null> ) : Array<RayIsland> {
    const leavesOf = ( f : CanonicalForm ) : Array<number> => typeof f == "number" ? [f] : f.of.flatMap( leavesOf );
    const operands = ( f : CanonicalForm ) : Array<CanonicalForm> => typeof f != "number" && f.op == "union" ? f.of.flatMap( operands ) : [f];
    const grown = ( b : RayBounds ) : RayBounds => {
        const pad = RAY_ISLAND_PAD + RAY_ISLAND_PAD_REL * Math.max( ...b.min.map( Math.abs ), ...b.max.map( Math.abs ) );
        return { min : b.min.map( v => v - pad ) as Triple, max : b.max.map( v => v + pad ) as Triple };
    };
    let islands : Array<RayIsland> = operands( tree.form ).map( f => {
        const b = box( { ...tree, form : f }, leafBoxes );
        return { leaves : leavesOf( f ), box : grown( b ?? { min : [-RAY_UNBOUNDED, -RAY_UNBOUNDED, -RAY_UNBOUNDED], max : [RAY_UNBOUNDED, RAY_UNBOUNDED, RAY_UNBOUNDED] } ) };
    } );
    for (let merged = true; merged && islands.length > 1;) {
        merged = false;
        const next : Array<RayIsland> = [];
        for (const g of islands) {
            const k = next.findIndex( h => meet( h.box, g.box ) );
            const h = k >= 0 ? next[k] : undefined;
            if (h != null) { next[k] = { leaves : [...h.leaves, ...g.leaves].sort( ( a, b ) => a - b ), box : join( h.box, g.box ) }; merged = true; } else next.push( g );
        }
        islands = next;
    }
    return islands;
}

// the island tables and globals of a shelf's program: each island's leaves (RAY_ISLAND_START, RAY_ISLAND_LEAF), where the
// boxes are in the values (RAY_ISLAND_AT, two vec4 each), the island being traced and the island a length counts
function islandHead( islands : ReadonlyArray<RayIsland>, boxAt : number, n : number ) : string {
    const I = islands.length, starts = islands.reduce<Array<number>>( ( a, g ) => [...a, (a[a.length - 1] ?? 0) + g.leaves.length], [0] );
    return `#define RAY_ISLANDS\nconst int RAY_ISLAND_COUNT = ${String( I )};\nconst int RAY_ISLAND_AT = ${String( boxAt )};\n`
        + `const int RAY_ISLAND_START[${String( I + 1 )}] = int[${String( I + 1 )}]( ${starts.join( ", " )} );\n`
        + `const int RAY_ISLAND_LEAF[${String( n )}] = int[${String( n )}]( ${islands.flatMap( g => g.leaves ).join( ", " )} );\n`
        + "int gIsland = 0;\n// the island a length counts (-1: every one; a piece's volume counts its own island alone)\nint gLengthIsland = -1;\n";
}

/**
 * A shelf's trace and length in GLSL ES 3.00 (`RayPlans.trace` and `length` with islands, line for line): each island
 * whose box the ray enters before the nearest point found so far is gathered and resolved alone, in windows of its own;
 * the nearest wins. The length sums its islands', or only island `gLengthIsland` when it is set. Replaces `TRACE_GLSL`'s own.
 */
const ISLAND_TRACE_GLSL = `
// where the ray o + t d (t >= 0) enters island i's box, RAY_UNBOUNDED when it misses it
float rayIslandEnter( int i, vec3 o, vec3 d ) {
vec3 mn = uPreviewValues[RAY_ISLAND_AT + 2 * i].xyz, mx = uPreviewValues[RAY_ISLAND_AT + 2 * i + 1].xyz;
vec3 dd = mix( d, vec3( RAY_PARALLEL ), lessThan( abs( d ), vec3( RAY_PARALLEL ) ) );
vec3 t0 = (mn - o) / dd, t1 = (mx - o) / dd, tn = min( t0, t1 ), tf = max( t0, t1 );
float a = max( max( tn.x, tn.y ), tn.z ), e = min( min( tf.x, tf.y ), tf.z );
return a > e || e < 0.0 ? RAY_UNBOUNDED : max( a, 0.0 );
}
void rayIslandGather( int i, vec3 o, vec3 d ) {
hCount = 0; hOver = false;
for (int k = RAY_ISLAND_START[i]; k < RAY_ISLAND_START[i + 1]; k++) { hFrom = hCount; rayHit( RAY_ISLAND_LEAF[k], o, d ); }
}
void rayTrace( vec3 o, vec3 d ) {
float bT = RAY_UNBOUNDED; int bL = -1, bF = -1; vec3 bN = vec3( 0.0 );
for (int i = 0; i < RAY_ISLAND_COUNT; i++) {
    if (rayIslandEnter( i, o, d ) >= bT) continue;
    gIsland = i; gT = RAY_UNBOUNDED; gLeaf = -1; gFace = -1; gN = vec3( 0.0 ); hAfter = 0.0;
    for (int w = 0; w < RAY_WINDOWS; w++) {
        rayIslandGather( i, o, d );
        if (rayResolve( o, d, w == RAY_WINDOWS - 1 )) break;
        hAfter = hNext;
    }
    if (gT < bT) { bT = gT; bL = gLeaf; bF = gFace; bN = gN; }
}
gT = bT; gLeaf = bL; gFace = bF; gN = bN;
}
#ifdef RAY_VOLUME
float rayLength( vec3 o, vec3 d ) {
float total = 0.0;
gOver = false;
for (int i = 0; i < RAY_ISLAND_COUNT; i++) {
    if ((gLengthIsland >= 0 && i != gLengthIsland) || rayIslandEnter( i, o, d ) >= RAY_UNBOUNDED) continue;
    gIsland = i;
    float a = 0.0;
    bool whole = false;
    hAfter = 0.0;
    for (int w = 0; w < RAY_WINDOWS; w++) {
        rayIslandGather( i, o, d );
        raySort();
        for (int k = 0; k < RAY_HITS; k++) {
            if (k >= hCount) break;
            float b = hT[k];
            if (b > a && rayInside( o + 0.5 * (a + b) * d )) total += b - a;
            a = b;
        }
        if (!hOver) { whole = true; break; }
        hAfter = a;
    }
    if (!whole) gOver = true;
}
return total;
}
#endif
`;

/**
 * The culling of a plan's leaves (#650 slice 7b), in GLSL ES 3.00: each leaf's box (`leafBox`, two vec4 from
 * `RAY_BOX_AT`). `rayLeafMet` says whether the ray's line meets leaf j's box (the slabs of T. L. Kay and J. T. Kajiya,
 * "Ray tracing complex scenes", SIGGRAPH 1986), its box grown by float32's step at the ray's origin; a component of d too
 * small to divide by leaves its slab unbounded, so that culling is only ever too cautious (A. Williams et al., "An
 * efficient and robust ray-box intersection algorithm", JGT 10(1), 2005, handle the same case). `rayLeafHolds` says
 * whether a point is in leaf j's box, grown by float32's step at the point. A leaf whose box the line misses has no
 * crossing with it, and a point outside its box is out of it (every membership is exact, with no tolerance of its own):
 * S. D. Roth's box enclosures ("Ray casting for modeling solids", CGIP 18(2), 1982). Only the line's miss culls: not a box
 * behind the eye nor one before a window's start, as a crossing's t is found to `RAY_HAIR_REL` of the distance only.
 */
const CULL_GLSL = `
bool rayLeafMet( int j, vec3 o, vec3 d ) {
vec3 mn = uPreviewValues[RAY_BOX_AT + 2 * j].xyz, mx = uPreviewValues[RAY_BOX_AT + 2 * j + 1].xyz;
float e = RAY_ISLAND_PAD_REL * max( max( abs( o.x ), abs( o.y ) ), abs( o.z ) ), a = -RAY_UNBOUNDED, b = RAY_UNBOUNDED;
for (int c = 0; c < 3; c++) {
    if (!(abs( d[c] ) > RAY_PARALLEL)) continue;
    float t0 = (mn[c] - e - o[c]) / d[c], t1 = (mx[c] + e - o[c]) / d[c];
    a = max( a, min( t0, t1 ) ); b = min( b, max( t0, t1 ) );
}
return a <= b;
}
bool rayLeafHolds( int j, vec3 p ) {
float e = RAY_ISLAND_PAD_REL * max( max( abs( p.x ), abs( p.y ) ), abs( p.z ) );
return all( greaterThanEqual( p, uPreviewValues[RAY_BOX_AT + 2 * j].xyz - e ) ) && all( lessThanEqual( p, uPreviewValues[RAY_BOX_AT + 2 * j + 1].xyz + e ) );
}
`;

/**
 * A leaf's box for culling (#650 slice 7b): its control-point box placed by its matrix (`bounds`'s), grown by
 * `RAY_CULL_PAD_REL` of its diagonal and by the islands' pad. Never smaller than the leaf's solid; 0.025 ms for the TV
 * stand's 16 leaves, where their exact boxes (`leafBoxes`) take 2 ms, which a drag would pay on every value.
 */
function leafBox( l : ModelPreviewLeaf ) : RayBounds {
    const b = placedHull( l );
    const pad = RAY_CULL_PAD_REL * Fdlibm.hypot( b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2] )
        + RAY_ISLAND_PAD + RAY_ISLAND_PAD_REL * Math.max( ...b.min.map( Math.abs ), ...b.max.map( Math.abs ) );
    return { min : b.min.map( v => v - pad ) as Triple, max : b.max.map( v => v + pad ) as Triple };
}

/**
 * The most bits the generic program's expression keeps at once (#650 slice 7c): its stack of bits is a uint, one bit an
 * operand waiting, and one bit is left spare. Written as postfix with each operator folded from the left (a ∪ b ∪ c as
 * a b ∪ c ∪), a form nested k deep keeps at most k + 1 bits; a plan whose postfix keeps more has no `code`, and is drawn
 * by its own program alone.
 */
const RAY_GENERIC_DEPTH = 31;
/** The generic program's header, in vec4 (`genericCode`). */
const GENERIC_HEADER = 3;
// the postfix operators of the generic program's expression (a leaf is pushed by GENERIC_LEAF)
const GENERIC_LEAF = 0, GENERIC_OP : { [op in "union" | "intersection" | "difference"] : number } = { union : 1, intersection : 2, difference : 3 };

/**
 * A form's expression in postfix, each n-ary operator folded from the left (a − b − c is a − (b ∪ c)), and the depth of
 * its stack: pairs of (operator, leaf).
 */
function postfix( form : CanonicalForm, out : Array<[number, number]> ) : number {
    if (typeof form == "number") { out.push( [GENERIC_LEAF, form] ); return 1; }
    let deepest = postfix( need( form.of[0] ), out );
    for (const f of form.of.slice( 1 )) { deepest = Math.max( deepest, 1 + postfix( f, out ) ); out.push( [GENERIC_OP[form.op], 0] ); }
    return deepest;
}

/**
 * The generic program's tree for a plan (`RayPlan.code`), or null when its expression nests past `RAY_GENERIC_DEPTH`. The
 * header: (leaves, hits, windows, islands), (where the rows, values, leaves and postfix start), (the postfix's length,
 * where the islands' starts and leaves are, where their boxes start counted from the values); then each leaf's (kind,
 * offset in values, island), the postfix's (operator, leaf), each island's first leaf in the islands' list and the list.
 * A part is one island whose box holds every ray (±`RAY_UNBOUNDED`, after the list): its rays and points are judged as a
 * part's are, the same crossings in the same order.
 */
function genericCode( form : CanonicalForm, kinds : ReadonlyArray<CanonicalShape["kind"]>, offsets : ReadonlyArray<number>, hits : number, windows : number,
    islands : ReadonlyArray<RayIsland> | null, islandAt : number, rowVectors : number ) : Float32Array | null {
    const ops : Array<[number, number]> = [];
    if (postfix( form, ops ) > RAY_GENERIC_DEPTH) return null;
    const n = kinds.length, groups = islands ?? [{ leaves : kinds.map( ( _, j ) => j ) }];
    const island = new Array<number>( n ).fill( 0 );
    groups.forEach( ( g, i ) => { for (const j of g.leaves) island[j] = i; } );
    const leafAt = GENERIC_HEADER, codeAt = leafAt + n, startAt = codeAt + ops.length, listAt = startAt + groups.length + 1, boxAt = listAt + n;
    const rowsAt = boxAt + (islands == null ? 2 : 0), valuesAt = rowsAt + rowVectors;
    const out : Array<number> = [n, Math.max( 1, hits ), windows, groups.length, rowsAt, valuesAt, leafAt, codeAt, ops.length, startAt, listAt, islands == null ? boxAt - valuesAt : islandAt];
    kinds.forEach( ( k, j ) => { out.push( KIND[k], at( offsets, j ), at( island, j ), 0 ); } );
    for (const [op, leaf] of ops) out.push( op, leaf, 0, 0 );
    let first = 0;
    out.push( 0, 0, 0, 0 );
    for (const g of groups) { first += g.leaves.length; out.push( first, 0, 0, 0 ); }
    for (const g of groups) for (const j of g.leaves) out.push( j, 0, 0, 0 );
    if (islands == null) out.push( -RAY_UNBOUNDED, -RAY_UNBOUNDED, -RAY_UNBOUNDED, 0, RAY_UNBOUNDED, RAY_UNBOUNDED, RAY_UNBOUNDED, 0 );
    return new Float32Array( out );
}

/**
 * The texels the generic program reads for a plan (#650 slice 7c): its tree (`code`), then its rows, then its values, in
 * one float texture `RAY_DATA_WIDTH` texels wide (rows past the last texel left 0). Null for a plan with no `code`.
 */
function genericData( plan : Pick<RayPlan, "code" | "rows" | "values"> ) : { data : Float32Array, width : number, height : number } | null {
    if (plan.code == null) return null;
    const n = (plan.code.length + plan.rows.length + plan.values.length) / 4, height = Math.max( 1, Math.ceil( n / RAY_DATA_WIDTH ) );
    const data = new Float32Array( 4 * RAY_DATA_WIDTH * height );
    data.set( plan.code, 0 );
    data.set( plan.rows, plan.code.length );
    data.set( plan.values, plan.code.length + plan.rows.length );
    return { data, width : RAY_DATA_WIDTH, height };
}

/**
 * The generic program (#650 slice 7c): one GLSL for every plan, which reads the plan's tree, rows and values from the float
 * texture `uPreviewData` (`genericData`), so that it is compiled once and every part's first picture by rays waits on no
 * compile. It is the reference program (no culling, the generic root solver) of every kind at once, the tree's numbers
 * read where a plan's own program has them written in: its leaves, hits and windows, each leaf's kind and offset, its
 * expression (a postfix of bits, `postfix`) and its islands (a part is one island that holds every ray, `genericCode`).
 * Each pixel computes what the plan's own `glsl` computes, the same operations on the same numbers in the same order, so
 * the pictures are the same, byte for byte (testRayDraw). Defines `RAY_ISLANDS`, as a shelf's program does: the volume's
 * `gLengthIsland` and a leaf's own paint box are read the same way, -1 and none for a part.
 */
function genericGlsl( kinds : ReadonlyArray<CanonicalShape["kind"]> = Object.keys( KIND ) as Array<CanonicalShape["kind"]> ) : string {
    const all = kinds;
    const shapes = [...new Set( all.flatMap( k => SHAPE_GLSL[k] ?? [] ) )].join( "" );
    const head = "uniform vec4 uPreviewRows[1];\nuniform vec4 uPreviewValues[1];\n#define RAY_ISLANDS\n#define RAY_GENERIC\n"
        + `const int RAY_LIST = ${String( RAY_MAX_HITS )};\nint RAY_LEAVES;\nint RAY_HITS;\nint RAY_WINDOWS;\nint RAY_ISLAND_COUNT;\nint RAY_ISLAND_AT;\n`
        + "int gRowsAt;\nint gValuesAt;\nint gLeafAt;\nint gCodeAt;\nint gCodeLength;\nint gStartAt;\nint gListAt;\n"
        + `const float RAY_PARALLEL = ${glslFloat( RAY_PARALLEL )};\nconst float RAY_QUADRATIC_FLAT = ${glslFloat( RAY_QUADRATIC_FLAT )};\nconst float RAY_RIM = ${glslFloat( RAY_RIM )};\n`
        + `const float RAY_UNBOUNDED = ${glslFloat( RAY_UNBOUNDED )};\nconst float RAY_HAIR_ABS = ${glslFloat( RAY_HAIR_ABS )};\nconst float RAY_HAIR_REL = ${glslFloat( RAY_HAIR_REL )};\n`
        + "int gIsland = 0;\n// the island a length counts (-1: every one; a piece's volume counts its own island alone)\nint gLengthIsland = -1;\n";
    // the header read before a trace or a length (texels 0 to 2 of the texture, `genericCode`)
    const read = "void rayGeneric() {\n    vec4 a = previewDatum( 0 ), b = previewDatum( 1 ), c = previewDatum( 2 );\n"
        + "    RAY_LEAVES = int( a.x ); RAY_HITS = int( a.y ); RAY_WINDOWS = int( a.z ); RAY_ISLAND_COUNT = int( a.w );\n"
        + "    gRowsAt = int( b.x ); gValuesAt = int( b.y ); gLeafAt = int( b.z ); gCodeAt = int( b.w );\n"
        + "    gCodeLength = int( c.x ); gStartAt = int( c.y ); gListAt = int( c.z ); RAY_ISLAND_AT = int( c.w );\n}\n"
        + "int rayIslandStart( int i ) { return int( previewDatum( gStartAt + i ).x ); }\nint rayIslandLeaf( int k ) { return int( previewDatum( gListAt + k ).x ); }\n";
    const member = "bool rayMember( int j, vec3 p ) {\n    vec3 q = previewLocal( j, p );\n    vec4 l = previewDatum( gLeafAt + j );\n    int k = int( l.x ), at = int( l.y );\n"
        + all.map( k => `    if (k == ${String( KIND[k] )}) return ${MEMBER[k]}( q, at );` ).join( "\n" ) + "\n    return false;\n}\n"
        // the expression, a postfix of bits: a leaf of the island traced pushes its membership (another island's, false),
        // an operator takes the two bits on top
        + "bool rayInside( vec3 p ) {\n    uint s = 0u;\n    for (int i = 0; i < gCodeLength; i++) {\n        vec4 c = previewDatum( gCodeAt + i );\n        int op = int( c.x );\n"
        + `        if (op == ${String( GENERIC_LEAF )}) { int j = int( c.y ); bool b = int( previewDatum( gLeafAt + j ).z ) == gIsland && rayMember( j, p ); s = (s << 1u) | (b ? 1u : 0u); continue; }\n`
        + "        uint b = s & 1u, a = (s >> 1u) & 1u;\n"
        + `        s = ((s >> 2u) << 1u) | (op == ${String( GENERIC_OP.union )} ? a | b : op == ${String( GENERIC_OP.intersection )} ? a & b : a & (1u - b));\n`
        + "    }\n    return (s & 1u) == 1u;\n}\n";
    const hit = "void rayHit( int j, vec3 o, vec3 d ) {\n    vec3 lo = previewLocal( j, o ), ld = rayLocalDir( j, d );\n    vec4 l = previewDatum( gLeafAt + j );\n    int k = int( l.x ), at = int( l.y );\n"
        + all.map( k => `    if (k == ${String( KIND[k] )}) { ${HIT[k]} return; }` ).join( "\n" ) + "\n}\n";
    // the islands' trace, its tables read from the texture, the header read first; the hit lists as long as any plan's
    const trace = (TRACE_GLSL.slice( 0, TRACE_GLSL.indexOf( "void rayTrace(" ) ) + ISLAND_TRACE_GLSL)
        .replace( /\[RAY_HITS\];/g, "[RAY_LIST];" )
        .replace( /RAY_ISLAND_START\[([^\]]+)\]/g, "rayIslandStart( $1 )" ).replace( /RAY_ISLAND_LEAF\[([^\]]+)\]/g, "rayIslandLeaf( $1 )" )
        .replace( "void rayTrace( vec3 o, vec3 d ) {\n", "void rayTrace( vec3 o, vec3 d ) {\nrayGeneric();\n" )
        .replace( "float rayLength( vec3 o, vec3 d ) {\n", "float rayLength( vec3 o, vec3 d ) {\nrayGeneric();\n" )
        .replace( "void raySort(", `${hit}void raySort(` );
    const g = head + read + PreviewPlans.GLSL + "void rayConsider( int j, int f, float t, vec3 n );\n" + shapes + member + trace;
    return textured( g, " + gRowsAt", " + gValuesAt" );
}
let genericKept : string | null = null;

/**
 * A plan's GLSL with its numbers read from a texture (`RayPlan.texture`): each read of the two uniform arrays,
 * `uPreviewRows[i]` and `uPreviewValues[i]`, becomes a texel fetch of `uPreviewData` (`rows` first, then `values`), the
 * brackets matched so that an index may itself index an array. The spike's (`PreviewPlans.textured` at the tag).
 */
// (`rowsAdd` and `valuesAdd`: what each index is moved by, as GLSL: the shelf's values follow its rows; the generic
// program's rows and values follow its tree, where its header says)
function textured( glsl : string, rowsAdd : string, valuesAdd : string ) : string {
    const decl = /uniform vec4 uPreviewRows\[\d+\];\nuniform vec4 uPreviewValues\[\d+\];\n/;
    if (!decl.test( glsl )) throw new Error( "RayPlans: a plan's GLSL has no uniform arrays to read from a texture" );
    let out = glsl.replace( decl, `uniform highp sampler2D uPreviewData;\nvec4 previewDatum( int i ) { return texelFetch( uPreviewData, ivec2( i % ${String( RAY_DATA_WIDTH )}, i / ${String( RAY_DATA_WIDTH )} ), 0 ); }\n` );
    for (const [name, add] of [["uPreviewRows", rowsAdd], ["uPreviewValues", valuesAdd]] as const) {
        let from = out.indexOf( name + "[" );
        while (from >= 0) {
            let depth = 0, end = from + name.length;
            for (; end < out.length; end++) {
                if (out[end] == "[") depth++;
                else if (out[end] == "]" && --depth == 0) break;
            }
            out = `${out.slice( 0, from )}previewDatum( (${out.slice( from + name.length + 1, end )})${add} )${out.slice( end + 1 )}`;
            from = out.indexOf( name + "[", from );
        }
    }
    return out;
}

/**
 * A part's exact box from its preview tree (#650 slice 6, XV-21): each leaf's box from its shape's support function
 * through its placement (`CanonicalSupport.placedBox`), combined as the expression combines the leaves (`bounds`'s
 * rule). Exact for a leaf and a union; a difference keeps its first operand's box and an intersection crosses its
 * operands', which may be larger than the part, never smaller. Null for an empty intersection or a refused tree.
 */
function box( tree : ModelPreview, leafBoxes? : ReadonlyArray<RayBounds | null> ) : RayBounds | null {
    if (tree.unsupported != null) return null;
    const of = ( f : CanonicalForm ) : RayBounds | null => {
        if (typeof f == "number") {
            if (leafBoxes != null && f < leafBoxes.length) return leafBoxes[f] ?? null;
            const l = at( tree.leaves, f );
            return CanonicalSupport.placedBox( l.shape, l.matrix );
        }
        const bs = (f.op == "difference" ? f.of.slice( 0, 1 ) : f.of).map( of );
        if (bs.some( b => b == null )) return null;
        const ok = bs as Array<RayBounds>, cross = f.op == "intersection";
        const min = [0, 1, 2].map( i => (cross ? Math.max : Math.min)( ...ok.map( b => at( b.min, i ) ) ) ) as Triple;
        const max = [0, 1, 2].map( i => (cross ? Math.min : Math.max)( ...ok.map( b => at( b.max, i ) ) ) ) as Triple;
        return min.every( (v, i) => v <= at( max, i ) ) ? { min, max } : null;
    };
    return of( tree.form );
}

/**
 * Each leaf's exact box as placed (`CanonicalSupport.placedBox`), in the tree's frame: what `box` combines, and what a
 * caller may keep and give `box` and `plan` again (`RayPlanOptions.leafBoxes`). Empty for a refused tree.
 */
function leafBoxes( tree : ModelPreview ) : Array<RayBounds | null> {
    if (tree.unsupported != null) return [];
    return tree.leaves.map( l => CanonicalSupport.placedBox( l.shape, l.matrix ) );
}

/**
 * A shelf's pieces as one preview tree (#650 slice 6, XV-20): each piece's leaves moved by its move (the shelf's layout,
 * `Shelf.layout`, which the caller runs on the pieces' exact boxes, `box`), one after the other, their forms under one
 * union; and for each leaf the index of its piece. A refused piece refuses the shelf, naming it.
 *
 * @param pieces each piece's name, preview tree and move (mm)
 */
function shelf( pieces : ReadonlyArray<{ name : string, tree : ModelPreview, move : Triple }> ) : { tree : ModelPreview, piece : Array<number> } {
    const leaves : Array<ModelPreviewLeaf> = [], forms : Array<CanonicalForm> = [], piece : Array<number> = [];
    let parameters : { [name : string] : number } = {};
    const shift = ( f : CanonicalForm, by : number ) : CanonicalForm => typeof f == "number" ? f + by : { op : f.op, of : f.of.map( g => shift( g, by ) ) };
    for (const [k, p] of pieces.entries()) {
        const t = p.tree;
        if (t.unsupported != null) return { tree : { unsupported : `${p.name}: ${t.unsupported}`, feature : t.feature }, piece : [] };
        const first = leaves.length;
        for (const l of t.leaves) {
            const m = l.matrix;
            leaves.push( { ...l, matrix : [[m[0][0], m[0][1], m[0][2], m[0][3] + p.move[0]], [m[1][0], m[1][1], m[1][2], m[1][3] + p.move[1]], [m[2][0], m[2][1], m[2][2], m[2][3] + p.move[2]]] } );
            piece.push( k );
        }
        forms.push( shift( t.form, first ) );
        parameters = { ...parameters, ...t.parameters };
    }
    const only = forms.length == 1 ? forms[0] : undefined;
    if (forms.length == 0) return { tree : { unsupported : "the shelf has no piece to draw", feature : "" }, piece };
    return { tree : { leaves, form : only ?? { op : "union", of : forms }, parameters }, piece };
}

// the control points of a curve, divided by their weights (they bound the curve: its weights are positive)
const points = ( c : { controlPoints : ReadonlyArray<ReadonlyArray<number>> } ) : Array<Triple> => c.controlPoints.map( hp => {
    const w = at( hp, hp.length - 1 );
    return hp.length == 4 ? [at( hp, 0 ) / w, at( hp, 1 ) / w, at( hp, 2 ) / w] : [at( hp, 0 ) / w, at( hp, 1 ) / w, 0];
} );
// the box of points, widened by `r` on every side
const boxOf = ( ps : ReadonlyArray<ArrayLike<number>>, r = 0 ) : RayBounds => {
    const min : Triple = [Infinity, Infinity, Infinity], max : Triple = [-Infinity, -Infinity, -Infinity];
    for (const p of ps) for (let i = 0; i < 3; i++) { min[i] = Math.min( at( min, i ), at( p, i ) - r ); max[i] = Math.max( at( max, i ), at( p, i ) + r ); }
    return { min, max };
};
// a shape's box in its own frame; every kind is held by the box of its defining points (the convex hull property of
// curves with positive weights), widened where a radius sweeps round them
function shapeBounds( s : CanonicalShape ) : RayBounds {
    switch (s.kind) {
        case "box": return { min : [...s.min], max : [...s.max] };
        case "cylinder": return boxOf( [s.from, s.to], s.radius );
        case "cone": { const r = Math.max( s.radius, s.top ); return { min : [-r, -r, 0], max : [r, r, s.height] }; }
        case "prism": { const b = boxOf( s.outline ); return { min : [b.min[0], b.min[1], 0], max : [b.max[0], b.max[1], s.height] }; }
        case "extrusion": { const b = boxOf( s.pieces.flatMap( p => points( p.curve ) ) ); return { min : [b.min[0], b.min[1], s.z0], max : [b.max[0], b.max[1], s.z1] }; }
        case "revolution": {
            // the profile's x is the radius turned round z, its y the height
            const ps = s.pieces.flatMap( p => points( p.curve ) ), r = Math.max( ...ps.map( p => Math.abs( p[0] ) ) );
            return { min : [-r, -r, Math.min( ...ps.map( p => p[1] ) )], max : [r, r, Math.max( ...ps.map( p => p[1] ) )] };
        }
        case "tube": return boxOf( points( s.rail ), s.radius );
        case "polyhedron": return boxOf( s.faces.flatMap( f => f.points ) );
    }
}

// a leaf's control-point box placed by its matrix (its eight corners)
function placedHull( l : ModelPreviewLeaf ) : RayBounds {
    const b = shapeBounds( l.shape ), m = l.matrix, corners : Array<Triple> = [];
    for (let c = 0; c < 8; c++) {
        const p : Triple = [c & 1 ? b.max[0] : b.min[0], c & 2 ? b.max[1] : b.min[1], c & 4 ? b.max[2] : b.min[2]];
        corners.push( m.map( row => row[0] * p[0] + row[1] * p[1] + row[2] * p[2] + row[3] ) as Triple );
    }
    return boxOf( corners );
}

/**
 * A box that holds the part, from its preview tree alone (no mesh, no solid): each leaf's box placed by its matrix (its
 * eight corners), then combined as the expression combines the leaves: a union's boxes joined, an intersection's crossed,
 * a difference's first box kept (a cut only removes). It may be larger than the part, never smaller; null when the
 * intersection is empty.
 */
function bounds( tree : ModelPreview ) : RayBounds | null {
    if (tree.unsupported != null) return null;
    const leaf = ( j : number ) : RayBounds => placedHull( at( tree.leaves, j ) );
    const of = ( f : CanonicalForm ) : RayBounds | null => {
        if (typeof f == "number") return leaf( f );
        const bs = (f.op == "difference" ? f.of.slice( 0, 1 ) : f.of).map( of );
        if (bs.some( b => b == null )) return null;
        const ok = bs as Array<RayBounds>, cross = f.op == "intersection";
        const min = [0, 1, 2].map( i => (cross ? Math.max : Math.min)( ...ok.map( b => at( b.min, i ) ) ) ) as Triple;
        const max = [0, 1, 2].map( i => (cross ? Math.min : Math.max)( ...ok.map( b => at( b.max, i ) ) ) ) as Triple;
        return min.every( (v, i) => v <= at( max, i ) ) ? { min, max } : null;
    };
    return of( tree.form );
}

// a leaf's rows applied to a point (with its translation) or a direction (without), from the plan's float32 numbers
function local( plan : RayPlan, j : number, p : ArrayLike<number>, point : boolean ) : Triple {
    const row = ( i : number ) => at( plan.rows, 12 * j + 4 * i ) * at( p, 0 ) + at( plan.rows, 12 * j + 4 * i + 1 ) * at( p, 1 ) + at( plan.rows, 12 * j + 4 * i + 2 ) * at( p, 2 )
        + (point ? at( plan.rows, 12 * j + 4 * i + 3 ) : 0);
    return [row( 0 ), row( 1 ), row( 2 )];
}

/**
 * Whether a point of the model's frame is in the part, read from the plan's own numbers: the shader's `rayInside`. On a
 * shelf (`islands`), the point is judged by the leaves of the island whose box holds it, the others' false (outside every
 * island's box, it is outside the part).
 */
function inside( plan : RayPlan, p : ArrayLike<number> ) : boolean {
    if (plan.islands == null) {
        const bits = plan.kinds.map( (k, j) => Canonical.insidePacked( k, plan.values, 4 * at( plan.offsets, j ), local( plan, j, p, true ) ) );
        return Canonical.evaluate( plan.form, bits );
    }
    const i = plan.islands.findIndex( g => [0, 1, 2].every( c => at( p, c ) >= at( g.box.min, c ) && at( p, c ) <= at( g.box.max, c ) ) );
    return i >= 0 && insideIsland( plan, i, p );
}

// a point judged by one island's leaves (the shader's rayInside while gIsland is i)
function insideIsland( plan : RayPlan, i : number, p : ArrayLike<number> ) : boolean {
    const bits = plan.kinds.map( () => false );
    for (const j of at( need( plan.islands ), i ).leaves) bits[j] = Canonical.insidePacked( at( plan.kinds, j ), plan.values, 4 * at( plan.offsets, j ), local( plan, j, p, true ) );
    return Canonical.evaluate( plan.form, bits );
}

/**
 * Where the ray o + t d (t >= 0) enters an island's box, Infinity when it misses it (the shader's `rayIslandEnter`).
 */
function islandEnter( g : RayIsland, o : ArrayLike<number>, d : ArrayLike<number> ) : number {
    let a = -Infinity, e = Infinity;
    for (let c = 0; c < 3; c++) {
        const dc = Math.abs( at( d, c ) ) < RAY_PARALLEL ? RAY_PARALLEL : at( d, c );
        const t0 = (at( g.box.min, c ) - at( o, c )) / dc, t1 = (at( g.box.max, c ) - at( o, c )) / dc;
        a = Math.max( a, Math.min( t0, t1 ) ); e = Math.min( e, Math.max( t0, t1 ) );
    }
    return a > e || e < 0 ? Infinity : Math.max( a, 0 );
}

/** A crossing of a ray with a leaf of a plan: its t, its leaf, its face, its normal (the leaf's formula frame). */
export interface RayCrossing { t : number, leaf : number, face : number, normal : Triple }

/**
 * Every crossing of the ray o + t d (the model's frame) with the plan's leaves, t > 0, sorted by t (an insertion sort,
 * stable, as the shader's): the list the shader's `rayConsider` fills. At most `plan.hits`: when there are more, the
 * farthest kept so far gives its place to a nearer one. A leaf's crossing of a face within a hair (`RAY_HAIR_ABS`,
 * `RAY_HAIR_REL`) of one the same leaf gave on the same face is left out: it is the same crossing found twice, at the
 * joint of two segments of a profile or as the two roots of a near-level pair. Two different faces, a thin plate's entry
 * and exit, always stay.
 */
function crossings( plan : RayPlan, o : ArrayLike<number>, d : ArrayLike<number> ) : Array<RayCrossing> {
    return gather( plan, o, d, 0 ).list;
}

// the crossings beyond `after` (a window, the shader's hAfter), and whether one was dropped (the shader's hOver); on a
// shelf, of one island's leaves (the shader's rayIslandGather)
function gather( plan : RayPlan, o : ArrayLike<number>, d : ArrayLike<number>, after : number, island = -1 ) : { list : Array<RayCrossing>, over : boolean } {
    const all : Array<RayCrossing> = [], found : Array<CanonicalHit> = [];
    let over = false;
    const leaves = island < 0 ? plan.kinds.map( (_, j) => j ) : at( need( plan.islands ), island ).leaves;
    leaves.forEach( j => {
        const k = at( plan.kinds, j );
        found.length = 0;
        Canonical.hits( k, plan.values, 4 * at( plan.offsets, j ), local( plan, j, o, true ), local( plan, j, d, false ), found );
        const from = all.length;
        for (const h of found) {
            if (!(h.t > after)) continue;
            // one crossing found twice by a leaf (the joint of two segments, a double root): kept once
            const hair = RAY_HAIR_ABS + RAY_HAIR_REL * h.t;
            if (all.slice( from ).some( x => x.leaf == j && x.face == h.face && Math.abs( x.t - h.t ) <= hair )) continue;
            const x = { t : h.t, leaf : j, face : h.face, normal : h.normal };
            if (all.length < plan.hits) { all.push( x ); continue; }
            over = true;
            let far = 0;
            for (let m = 1; m < all.length; m++) if (at( all, m ).t > at( all, far ).t) far = m;
            if (h.t < at( all, far ).t) all[far] = x;
        }
    } );
    for (let i = 1; i < all.length; i++) {
        const x = at( all, i );
        let k = i - 1;
        while (k >= 0 && at( all, k ).t > x.t) { all[k + 1] = at( all, k ); k--; }
        all[k + 1] = x;
    }
    return { list : all, over };
}

// a leaf's normal (formula frame) in the model's frame: by the transpose of the leaf's rows (the inverse map's)
function modelNormal( plan : RayPlan, j : number, n : Triple ) : Triple {
    const r = ( i : number, c : number ) => at( plan.rows, 12 * j + 4 * i + c );
    const c = ( k : number ) => n[0] * r( 0, k ) + n[1] * r( 1, k ) + n[2] * r( 2, k );
    return [c( 0 ), c( 1 ), c( 2 )];
}

/**
 * The nearest point of the part on the ray o + t d (d of unit length, the model's frame), or null when the ray misses it,
 * read from the plan's own numbers: the software reference of the shader's `rayTrace`. Roth's ray casting: every
 * crossing of every leaf's boundary along the ray, sorted; then grouped by one rule: crossings within a hair of the
 * group's first (`RAY_HAIR_ABS` + `RAY_HAIR_REL` t) are one when they come from different leaves (a face two leaves
 * share, which float32 cannot tell from a gap thinner than the hair) or from the same face of one leaf (a root found
 * twice), and never when they are two different faces of one leaf (they bound that leaf's own interior, however thin);
 * the part's membership read between groups, never on one; the first group where the ray passes from outside the part
 * to inside is its point. Its face is the crossing of that group of the earliest leaf whose formula normal does not
 * vanish (not a cone's apex), else the group's first, the point then taking the normal that faces the eye. Where faces
 * of two leaves coincide at the point where the ray enters the part, each either enters its leaf or leaves one that is
 * taken away, and the leaves come in the order of the part's expression, a minuend before what it loses: the earliest is
 * the face that stays, and the built part names the face after it (seen on the TV support's façade, its support and the
 * six windows, #650: 100 % of the names agree, against 97.5 % by the normal's sign): a heuristic, measured on these
 * parts. No normal's sign is read:
 * `Canonical.hits` gives a box's faces and the caps one normal whatever their side. The shader's `rayResolve` does the
 * same.
 * (S. D. Roth, "Ray casting for modeling solids", Computer Graphics and Image Processing 18(2), 1982.)
 */
function trace( plan : RayPlan, o : ArrayLike<number>, d : ArrayLike<number> ) : RayHit | null {
    if (plan.islands == null) return traceIn( plan, o, d, -1 );
    // a shelf: each island the ray enters before the nearest point so far, alone (the shader's island rayTrace)
    let best : RayHit | null = null;
    plan.islands.forEach( ( g, i ) => {
        if (islandEnter( g, o, d ) >= (best?.t ?? Infinity)) return;
        const h = traceIn( plan, o, d, i );
        if (h != null && h.t < (best?.t ?? Infinity)) best = h;
    } );
    return best;
}

// the windows of `trace` over every leaf (island -1) or one island's
function traceIn( plan : RayPlan, o : ArrayLike<number>, d : ArrayLike<number>, island : number ) : RayHit | null {
    let after = 0;
    for (let w = 0; w < plan.windows; w++) {
        const r = resolve( plan, o, d, after, w == plan.windows - 1, island );
        if (typeof r != "number") return r;
        after = r;
    }
    return null;
}

// a window of `trace` (the shader's `rayResolve`): the hit, null for a miss, or where the next window starts
function resolve( plan : RayPlan, o : ArrayLike<number>, d : ArrayLike<number>, after : number, last : boolean, island = -1 ) : RayHit | null | number {
    const { list : h, over } = gather( plan, o, d, after, island );
    if (h.length == 0) return null;
    const along = ( t : number ) : Triple => [at( o, 0 ) + t * at( d, 0 ), at( o, 1 ) + t * at( d, 1 ), at( o, 2 ) + t * at( d, 2 )];
    const judged = ( p : Triple ) : boolean => island < 0 ? inside( plan, p ) : insideIsland( plan, island, p );
    let was = judged( along( 0.5 * (after + at( h, 0 ).t) ) ), i = 0;
    while (i < h.length) {
        const hair = RAY_HAIR_ABS + RAY_HAIR_REL * at( h, i ).t;
        let e = i + 1;
        while (e < h.length && at( h, e ).t - at( h, i ).t <= hair && !h.slice( i, e ).some( x => x.leaf == at( h, e ).leaf && x.face != at( h, e ).face )) e++;
        // an overflowed list: its last group may lack crossings, and what follows is unknown (the shader's `open`)
        const open = over && e >= h.length;
        if (open && !last && i > 0) return at( h, i - 1 ).t;
        const now = open || (e < h.length && judged( along( 0.5 * (at( h, e - 1 ).t + at( h, e ).t) ) ));
        if (!was && now) {
            let best : RayCrossing | null = null;
            for (let q = i; q < e; q++) {
                const x = at( h, q ), n = modelNormal( plan, x.leaf, x.normal );
                if (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] > 0 && (best == null || x.leaf < best.leaf)) best = x;
            }
            const b = best ?? at( h, i ), n = modelNormal( plan, b.leaf, b.normal ), l = Fdlibm.hypot( n[0], n[1], n[2] );
            // a point where the formula's normal vanishes (a cone's apex), alone in its group: the normal facing the eye
            if (!(l > 0)) return { t : b.t, leaf : b.leaf, face : b.face, normal : [-at( d, 0 ), -at( d, 1 ), -at( d, 2 )] };
            const s = n[0] * at( d, 0 ) + n[1] * at( d, 1 ) + n[2] * at( d, 2 ) > 0 ? -1 / l : 1 / l;
            return { t : b.t, leaf : b.leaf, face : b.face, normal : [n[0] * s, n[1] * s, n[2] * s] };
        }
        was = now;
        i = e;
    }
    return null;
}

/**
 * How much of the ray o + t d (t > 0, d of unit length) lies in the part, in mm: its crossings in order, from the origin
 * on, each span between two (the first from t = 0) kept when its middle is in the part, so that an origin inside the part
 * counts the span to its first crossing. Summed over a grid of rays, it is the part's volume by rays.
 * Its crossings are gathered in windows (`RayPlan.windows`) when a list overflows; NaN when they outrun the last one
 * (the shader's `gOver`): the length is then not known.
 */
function length( plan : RayPlan, o : ArrayLike<number>, d : ArrayLike<number>, island = -1 ) : number {
    if (plan.islands == null) return lengthIn( plan, o, d, -1 );
    // a shelf: the islands the ray enters, each alone (their solids are apart), or island `island` alone (the shader's
    // gLengthIsland: one piece's volume)
    let total = 0;
    plan.islands.forEach( ( g, i ) => { if ((island < 0 || i == island) && islandEnter( g, o, d ) < Infinity) total += lengthIn( plan, o, d, i ); } );
    return total;
}

// `length` over every leaf (island -1) or one island's
function lengthIn( plan : RayPlan, o : ArrayLike<number>, d : ArrayLike<number>, island : number ) : number {
    let total = 0, a = 0;
    for (let w = 0; w < plan.windows; w++) {
        const { list, over } = gather( plan, o, d, a, island );
        for (const x of list) {
            const b = x.t, m = 0.5 * (a + b), p : Triple = [at( o, 0 ) + m * at( d, 0 ), at( o, 1 ) + m * at( d, 1 ), at( o, 2 ) + m * at( d, 2 )];
            if (b > a && (island < 0 ? inside( plan, p ) : insideIsland( plan, island, p ))) total += b - a;
            a = b;
        }
        if (!over) return total;
    }
    // the crossings outran every window: the length is not known (the shader's gOver)
    return NaN;
}

/**
 * The exact view by rays (#650, slice 2): a part's preview tree turned into a ray caster's program and numbers, generated
 * from the same packed numbers `Canonical.insidePacked` and `Canonical.hits` read, and the software reference of what the
 * shader computes (`trace`, `inside`, `length`, the shader's `rayTrace`, `rayInside` and `rayLength`), so that the tests can cast its rays without a GPU. No mesh is made: the
 * surfaces drawn are the formulas'. (S. D. Roth, "Ray casting for modeling solids", Computer Graphics and Image
 * Processing 18(2), 1982.)
 */
export const RayPlans = Object.freeze( { TRACE_GLSL, plan, faceNames, crossings, trace, inside, length, bounds, box, leafBoxes, shelf, genericData,
    /** The generic program (`genericGlsl`, #650 slice 7c): one GLSL for every plan with a `code`, read from `genericData`'s texture. */
    get GENERIC() : string { genericKept ??= genericGlsl(); return genericKept; },
    /** The texels a row of the generic program's texture holds (`genericData`). */
    GENERIC_WIDTH : RAY_DATA_WIDTH,
    /**
     * The generic program of some kinds only (`genericGlsl`): a plan with a leaf of another kind is drawn without it. For
     * the specs of a view's own working, which compile it in seconds on a software GPU where `GENERIC` takes minutes.
     */
    genericOf( kinds : ReadonlyArray<CanonicalShape["kind"]> ) : string { return genericGlsl( kinds ); },
    /** The postfix of a plan's expression (`RayPlan.code`), and its stack's depth; for the tests. */
    postfix( form : CanonicalForm ) : { ops : Array<[number, number]>, depth : number } { const ops : Array<[number, number]> = []; return { depth : postfix( form, ops ), ops }; } } );
