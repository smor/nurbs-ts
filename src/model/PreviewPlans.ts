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
 *   `rows.length / 4` and `values.length / 4` long) and the function `int previewKept( int own, vec3 p, vec3 n )`,
 *   which says what becomes of a fragment of leaf `own` at the point p of the model's frame, where n is the leaf's
 *   outward unit normal, as `Canonical.kept` does: 0 dropped, 1 kept, -1 kept with its normal turned over. It asks
 *   the other leaves at `step` to either side of p along n (#557);
 * * `rows`: for each leaf, the three rows of the map from the model's frame to its formula's frame;
 * * `values`: the leaves' packed values, one after the other (`CanonicalPacked`);
 * * `step`: how far from a fragment, in mm, the other leaves are asked (`PreviewPlanOptions.tolerance`).
 */
export interface PreviewPlan { key : string, glsl : string, rows : Float32Array, values : Float32Array, step : number, leaves : Array<PreviewPlanLeaf>, unsupported? : undefined }

/** What a plan is made with. */
export interface PreviewPlanOptions {
    /**
     * How far a prism's display mesh may be from its arcs, in mm (the view's tolerance). It is also the plan's `step`:
     * how far to either side of a fragment the other operands are asked, so that a face two operands share is decided
     * off it (`Canonical.kept`). A distance under the view's tolerance is not drawn anyway, and the step stays far above
     * single precision's rounding of a point near the origin (6e-6 mm at 100 mm: docs/scene.md, "Single precision").
     */
    tolerance : number;
    /** The plan before, whose meshes are kept where their keys are the same. */
    previous? : PreviewPlan;
    /**
     * How many vec4 of uniforms the plan may take (200 when left out: WebGL 2 promises a fragment shader 224, and the
     * drawing's own take a few). A tree that needs more gives no plan, and says so.
     */
    maxVectors? : number;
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

const FUNCTION : { [kind in CanonicalShape["kind"]] : string } = { box : "previewBox", cylinder : "previewCylinder", cone : "previewCone", prism : "previewPrism" };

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
`;

/** A GLSL float literal of a finite number (always with a point or an exponent, as GLSL needs for a float). */
function float( x : number ) : string {
    const s = String( x );
    return /[.e]/.test( s ) ? s : s + ".0";
}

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
    const rows : Array<number> = [], values : Array<number> = [], lines : Array<string> = [], kinds : Array<string> = [];
    const before = new Map( (options.previous?.leaves ?? []).map( l => [l.meshKey, l.mesh] ) ), made = new Map<string, CanonicalMesh>();
    // the uniforms first, which are cheap, so that a plan past the limit is refused before any display mesh is made
    tree.leaves.forEach( (l, j) => {
        const k = Canonical.pack( l.shape ), at = values.length / 4;
        for (const row of Canonical.inverse( Canonical.compose( l.matrix, k.frame ) )) rows.push( row[0], row[1], row[2], row[3] );
        values.push( ...k.values );
        lines.push( `    x[${String( j )}] = own != ${String( j )} && ${FUNCTION[k.kind]}( previewLocal( ${String( j )}, q ), ${String( at )} );` );
        kinds.push( k.kind == "prism" ? `prism${String( l.shape.kind == "prism" ? l.shape.outline.length : 0 )}` : k.kind );
    } );
    const vectors = (rows.length + values.length) / 4, max = options.maxVectors ?? MAX_VECTORS;
    if (vectors > max) return { unsupported : `the part has too many operands for a preview on the GPU (${String( tree.leaves.length )} operands need ${String( vectors )} uniform vectors, the limit is ${String( max )})` };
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
    const expr = expression( tree.form ), n = leaves.length, step = options.tolerance, body = lines.join( "\n" );
    // the other leaves a step inside the fragment's face with its own bit on, then a step outside with it off
    // (`Canonical.kept`, #557)
    const glsl = `uniform vec4 uPreviewRows[${String( rows.length / 4 )}];\nuniform vec4 uPreviewValues[${String( values.length / 4 )}];\n${GLSL}`
        + `int previewKept( int own, vec3 p, vec3 n ) {\n    bool x[${String( n )}];\n    vec3 q = p - ${float( step )} * n;\n${body}\n    x[own] = true;\n    bool on = ${expr};\n`
        + `    q = p + ${float( step )} * n;\n${body}\n    x[own] = false;\n    bool off = ${expr};\n`
        + "    return on == off ? 0 : on ? 1 : -1;\n}\n";
    return { key : `${kinds.join( "," )} ${expr} ${String( step )}`, glsl : glsl, rows : new Float32Array( rows ), values : new Float32Array( values ), step : step, leaves : leaves };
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
    return { key : "mesh", glsl : "uniform vec4 uPreviewRows[1];\nuniform vec4 uPreviewValues[1];\nint previewKept( int own, vec3 p, vec3 n ) { return 1; }\n",
             rows : new Float32Array( 4 ), values : new Float32Array( 4 ), step : 0,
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
 * A leaf's outward normals where it is drawn, three coordinates each, one per vertex of its display mesh, of unit
 * length: the vertex shader's normal (`PreviewPlanLeaf`), by the inverse transpose of the placement's derivative. The
 * software reference of the normal the shader interpolates and gives `previewKept`.
 */
function normals( leaf : PreviewPlanLeaf ) : Float64Array {
    const u = leaf.mesh.positions, v = leaf.mesh.normals, out = new Float64Array( u.length ), m = ( i : number ) => at( leaf.matrix, i );
    const [sx, sy, sz] = leaf.scale, dk = leaf.taper[1] - leaf.taper[0];
    // the inverse transpose of the placement's 3x3 part (columns m0..m2, m4..m6, m8..m10): the cofactor matrix over the
    // determinant, whose sign keeps a mirrored placement's normals outward
    const a = [m( 0 ), m( 1 ), m( 2 )], b = [m( 4 ), m( 5 ), m( 6 )], c = [m( 8 ), m( 9 ), m( 10 )];
    const cross = ( p : Array<number>, q : Array<number> ) => [at( p, 1 ) * at( q, 2 ) - at( p, 2 ) * at( q, 1 ), at( p, 2 ) * at( q, 0 ) - at( p, 0 ) * at( q, 2 ), at( p, 0 ) * at( q, 1 ) - at( p, 1 ) * at( q, 0 )];
    const bc = cross( b, c ), ca = cross( c, a ), ab = cross( a, b ), det = at( a, 0 ) * at( bc, 0 ) + at( a, 1 ) * at( bc, 1 ) + at( a, 2 ) * at( bc, 2 );
    for (let i = 0; i < u.length; i += 3) {
        const k = leaf.taper[0] + dk * at( u, i + 2 );
        const nx = at( v, i ) / sx, ny = at( v, i + 1 ) / sy, nz = (k * at( v, i + 2 ) - dk * (at( u, i ) * at( v, i ) + at( u, i + 1 ) * at( v, i + 1 ))) / sz;
        const w = [0, 1, 2].map( r => (at( bc, r ) * nx + at( ca, r ) * ny + at( ab, r ) * nz) / det ), l = Fdlibm.hypot( at( w, 0 ), at( w, 1 ), at( w, 2 ) );
        for (let r = 0; r < 3; r++) out[i + r] = at( w, r ) / l;
    }
    return out;
}

/**
 * The software reference of the shader's rule: what becomes of a point p (in the model's frame) of leaf `own`'s
 * display mesh, whose outward normal there is n (any length but zero), read from the plan's own numbers (`rows`,
 * `values`, `step`) with `Canonical.insidePacked` and `Canonical.kept`: the other leaves are asked at `step` inside
 * and outside p along n. The tests cast rays with it; a drawing does the same per fragment.
 */
function kept( tree : ModelPreview, plan : PreviewPlan, own : number, p : ArrayLike<number>, n : ArrayLike<number> ) : -1 | 0 | 1 {
    if (tree.unsupported != null) throw new Error( "PreviewPlans: no preview tree" );
    const length = Fdlibm.hypot( at( n, 0 ), at( n, 1 ), at( n, 2 ) );
    if (!(length > 0)) throw new Error( "PreviewPlans: a normal of length zero" );
    const bits = ( side : number ) => {
        const s = side * plan.step / length, x = at( p, 0 ) + s * at( n, 0 ), y = at( p, 1 ) + s * at( n, 1 ), z = at( p, 2 ) + s * at( n, 2 );
        let next = 0;
        return tree.leaves.map( (l, j) => {
            const k = Canonical.pack( l.shape ), start = next;
            next += k.values.length;
            if (j == own) return false;
            const row = ( i : number ) => at( plan.rows, 12 * j + 4 * i ) * x + at( plan.rows, 12 * j + 4 * i + 1 ) * y + at( plan.rows, 12 * j + 4 * i + 2 ) * z + at( plan.rows, 12 * j + 4 * i + 3 );
            return Canonical.insidePacked( k.kind, plan.values, start, [row( 0 ), row( 1 ), row( 2 )] );
        } );
    };
    return Canonical.kept( tree.form, bits( -1 ), bits( 1 ), own );
}

/**
 * Turns a preview tree (`Model.previewTree`) into what a drawing adapter draws (#497): the display meshes, their
 * placements, and the fragment shader's membership functions and expression, generated from the same packed numbers
 * `Canonical.insidePacked` reads, so that the shader and the TypeScript formulas cannot drift apart.
 */
export const PreviewPlans = Object.freeze( { GLSL, expression, plan, ofMesh, vertices, normals, kept } );
