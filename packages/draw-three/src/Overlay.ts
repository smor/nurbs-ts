// The 3D drawings of the values a graph previews (#175, D-10; moved from editor/previews.ts by #195, as it was): a point, a
// vector, a plane, a curve, a surface and a mesh, drawn beside the shown solid at the sizes and in the colours of the UI
// spec (04-UI-SPEC.md, "3D preview per type"). three.js only (no DOM), so a Node test builds the objects without a renderer.
//
// Sizes are screen sizes: a line is a Line2 (three's thick line, its width in pixels, set from the view's size by `setResolution`),
// a point and a curve's start dot are points of constant size, and the marks whose shape is not a point (an arrowhead, the
// vector's diamond, the plane's glyph) are built in pixel units and scaled before each render from their distance to the
// camera (`scaleMarks`). Every line is solid (D-06); lines, points and the plane glyph are not tone-mapped, so the colour on
// screen is the token's. What a solid hides is drawn a second time at 30%, with the greater-depth test.
//
// A preview is display output only: the data it is drawn from (`DrawValue.preview`) is never read back into the model.
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { WireframeGeometry2 } from "three/examples/jsm/lines/WireframeGeometry2.js";
import type { DrawTokens, DrawValue } from "./Types.js";
import { CLOSED_TOLERANCE } from "./Tolerances.js";
import { SpanMaterial, spanGeometry, spanLines, spanTextureOf } from "./Curves.js";
import { spansOf } from "./Spans.js";
import type { SpanCurve, SpanSet } from "./Spans.js";

// ---------------------------------------------------------------- sizes (screen pixels unless said) and shades, from the spec
/** A point: the diameter of its disc, the width of the outline round it, and its diameter while lit. */
export const POINT_PX = 8, POINT_OUTLINE_PX = 1.5, POINT_LIT_PX = 12;
/** A vector: the shaft's width, the head's length, the diamond of a zero vector. */
export const VECTOR_SHAFT_PX = 2, VECTOR_HEAD_PX = 10, DIAMOND_PX = 6;
/** A plane's glyph: the side of the square, the width of its outline and the opacity of its fill, then the x, y and normal ticks and the normal's dot. */
export const PLANE_PX = 56, PLANE_OUTLINE_PX = 1.5, PLANE_FILL_OPACITY = 0.18, PLANE_X_TICK_PX = 28, PLANE_Y_TICK_PX = 20, PLANE_N_TICK_PX = 24, PLANE_N_DOT_PX = 6;
/** A curve: its width, the width it takes lit, its start dot and its arrowhead's length. */
export const CURVE_PX = 2, CURVE_LIT_PX = 4, START_DOT_PX = 6, ARROW_PX = 8;
/** A surface's boundary and a mesh's edges: width and opacity; the back of a surface keeps this share of the front's colour (40% darker). */
export const BOUNDARY_PX = 1.5, BOUNDARY_OPACITY = 0.6, EDGE_PX = 1, EDGE_OPACITY = 0.25, BACK_SHARE = 0.6;
/** What a solid hides is drawn again at this opacity. */
export const OCCLUDED_OPACITY = 0.3;
/** The slack, in pixels, added to a line's width and a point's diameter when the pointer picks it. */
export const PICK_SLACK_PX = 4;
// a head's width is this share of its length
const HEAD_WIDTH_SHARE = 0.7;
// where the editor lights a picked thing: the colour it already uses for a lit face
export const LIT = new THREE.Color( 1.25, 0.78, 0.45 );

/** The size of the view the lines are drawn in, in CSS pixels, and the device's pixel ratio. */
export interface Resolution { width : number, height : number, pixelRatio : number }

// ---------------------------------------------------------------- reading a value
const finite = ( x : unknown ) : x is number => typeof x == "number" && isFinite( x );
const vec = ( x : unknown ) : THREE.Vector3 | null => Array.isArray( x ) && x.length == 3 && x.every( finite ) ? new THREE.Vector3( x[0], x[1], x[2] ) : null;
const floats = ( x : unknown, step : number, least : number ) : Float32Array | null =>
    x instanceof Float32Array && x.length % step == 0 && x.length >= least ? x : null;
const indices = ( x : unknown, count : number ) : Uint32Array | null => {
    if (!(x instanceof Uint32Array) || x.length == 0 || x.length % 3 != 0) return null;
    for (const i of x) if (i >= count) return null;
    return x;
};
const color = ( css : string ) : THREE.Color => new THREE.Color( css );

// ---------------------------------------------------------------- materials
// the occluded copy: where a solid is in front, at 30%; drawn after the solid and writing no depth
const setOpacity = ( m : THREE.Material, o : number ) => {
    m.opacity = o;
    if (o < 1) m.transparent = true;
    const u = m instanceof THREE.ShaderMaterial ? m.uniforms as { uOpacity? : { value : number } } : undefined;
    if (u?.uOpacity != null) u.uOpacity.value = o;
};
const ghostly = ( m : THREE.Material, ghost : boolean, opacity : number ) => {
    if (ghost) { m.depthFunc = THREE.GreaterDepth; m.depthWrite = false; m.transparent = true; setOpacity( m, opacity * OCCLUDED_OPACITY ); }
    else setOpacity( m, opacity );
};
const lineMaterial = ( c : THREE.Color, px : number, opacity : number, ghost : boolean, res : Resolution ) : LineMaterial => {
    const m = new LineMaterial( { linewidth : px, dashed : false, toneMapped : false } );
    m.color.copy( c ); m.resolution.set( res.width, res.height );
    ghostly( m, ghost, opacity );
    m.userData.base = { color : c.clone(), px : px };
    return m;
};
const flatMaterial = ( c : THREE.Color, opacity : number, ghost : boolean ) : THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial( { color : c, toneMapped : false, side : THREE.DoubleSide } );
    ghostly( m, ghost, opacity );
    m.userData.base = { color : c.clone() };
    return m;
};
// the round sprite: its disc, a rim of `outline` pixels outside it, constant screen size, a lit one drawn larger and in the lit colour
const POINT_VERTEX = `
uniform float uSize; uniform float uLitSize; uniform float uRatio; attribute float aLit; varying float vLit;
void main() { vLit = aLit; gl_PointSize = mix( uSize, uLitSize, aLit ) * uRatio; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;
const POINT_FRAGMENT = `
uniform vec3 uColor; uniform vec3 uLitColor; uniform vec3 uRim; uniform float uSize; uniform float uLitSize; uniform float uRimWidth; uniform float uOpacity; varying float vLit;
void main() {
    float r = length( gl_PointCoord * 2.0 - 1.0 );
    if (r > 1.0) discard;
    float size = mix( uSize, uLitSize, vLit );
    vec3 body = mix( uColor, uLitColor, vLit );
    gl_FragColor = vec4( r > 1.0 - 2.0 * uRimWidth / size ? uRim : body, uOpacity );
    #include <colorspace_fragment>
}`;
const pointMaterial = ( c : THREE.Color, disc : number, lit : number, rim : number, rimColour : THREE.Color, ghost : boolean ) : THREE.ShaderMaterial => {
    const m = new THREE.ShaderMaterial( { toneMapped : false, uniforms : {
        uColor : { value : c.clone() }, uLitColor : { value : LIT.clone() }, uRim : { value : rimColour.clone() }, uSize : { value : disc + 2 * rim },
        uLitSize : { value : lit + 2 * rim }, uRimWidth : { value : rim }, uRatio : { value : 1 }, uOpacity : { value : 1 } },
        vertexShader : POINT_VERTEX, fragmentShader : POINT_FRAGMENT } );
    ghostly( m, ghost, 1 );
    return m;
};

/** A drawn value: what the pointer found, and the lit state of a preview (set by `light`). */
interface Preview { value : DrawValue, on : boolean, set : ( on : boolean ) => void }
// one set of points (all the point values of a call, one draw call): the value of each vertex and where it is
interface PointSet { values : Array<DrawValue>, at : Float32Array, lit : THREE.BufferAttribute, on : number }
interface Pickable { object : THREE.Object3D, value : DrawValue }
interface Parts { previews : Array<Preview>, pickables : Array<Pickable>, sets : Array<PointSet> }

// ---------------------------------------------------------------- builders
// every builder draws its object twice: where nothing hides it, and where a solid does (the ghost)
const both = ( parent : THREE.Object3D, make : ( ghost : boolean ) => THREE.Object3D, grab? : ( o : THREE.Object3D ) => void ) => {
    for (const ghost of [false, true]) { const o = make( ghost ); o.userData.ghost = ghost; parent.add( o ); if (!ghost && grab) grab( o ); }
};
const polyline = ( parent : THREE.Object3D, pts : ArrayLike<number>, c : THREE.Color, px : number, opacity : number, res : Resolution, pickable? : ( o : THREE.Object3D ) => void ) : Array<LineMaterial> => {
    const g = new LineGeometry(); g.setPositions( pts as Array<number> );
    const out : Array<LineMaterial> = [];
    both( parent, ghost => { const m = lineMaterial( c, px, opacity, ghost, res ); out.push( m ); return new Line2( g, m ); }, pickable );
    return out;
};
// a mark built in pixel units: scaled before each render so it keeps its screen size
const mark = ( at : THREE.Vector3, facing? : THREE.Quaternion ) : THREE.Group => {
    const g = new THREE.Group(); g.userData.mark = true; g.position.copy( at );
    if (facing) g.quaternion.copy( facing );
    return g;
};
// a cone whose apex is the origin and whose axis runs back along +z: `long` pixels long
const headGeometry = ( long : number ) : THREE.BufferGeometry => {
    const g = new THREE.ConeGeometry( long * HEAD_WIDTH_SHARE / 2, long, 16 );
    g.rotateX( Math.PI / 2 ); g.translate( 0, 0, -long / 2 );
    return g;
};
const pointing = ( dir : THREE.Vector3 ) : THREE.Quaternion => new THREE.Quaternion().setFromUnitVectors( new THREE.Vector3( 0, 0, 1 ), dir.clone().normalize() );
// a cone head at `at` pointing along `dir` (its apex at `at`)
const head = ( parent : THREE.Object3D, at : THREE.Vector3, dir : THREE.Vector3, long : number, c : THREE.Color ) : Array<THREE.MeshBasicMaterial> => {
    const g = headGeometry( long ), out : Array<THREE.MeshBasicMaterial> = [];
    both( parent, ghost => { const m = flatMaterial( c, 1, ghost ); out.push( m ); const o = mark( at, pointing( dir ) ); o.add( new THREE.Mesh( g, m ) ); return o; } );
    return out;
};
// a single round dot of constant screen size
const dot = ( parent : THREE.Object3D, at : ArrayLike<number>, c : THREE.Color, px : number, rim : number, rimColour : THREE.Color ) : Array<THREE.ShaderMaterial> => {
    const g = new THREE.BufferGeometry();
    g.setAttribute( "position", new THREE.Float32BufferAttribute( Array.from( at ), 3 ) );
    g.setAttribute( "aLit", new THREE.Float32BufferAttribute( [0], 1 ) );
    const out : Array<THREE.ShaderMaterial> = [];
    both( parent, ghost => { const m = pointMaterial( c, px, px, rim, rimColour, ghost ); out.push( m ); const p = new THREE.Points( g, m ); p.raycast = () => {}; return p; } );
    return out;
};
const colourSetters = ( lines : Array<LineMaterial>, flats : Array<THREE.MeshBasicMaterial>, widen? : number ) => ( on : boolean ) => {
    for (const m of lines) { const b = m.userData.base as { color : THREE.Color, px : number }; m.color.copy( on ? LIT : b.color ); m.linewidth = on && widen != null ? widen : b.px; }
    for (const m of flats) m.color.copy( on ? LIT : (m.userData.base as { color : THREE.Color }).color );
};

// a point value joins the call's set of points; the set is made once all its points are known
const addPoints = ( parent : THREE.Group, values : Array<DrawValue>, at : Array<number>, t : DrawTokens, parts : Parts ) => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array( at );
    g.setAttribute( "position", new THREE.BufferAttribute( pos, 3 ) );
    const lit = new THREE.BufferAttribute( new Float32Array( values.length ), 1 );
    g.setAttribute( "aLit", lit );
    const set : PointSet = { values : values, at : pos, lit : lit, on : -1 };
    parts.sets.push( set );
    both( parent, ghost => {
        const p = new THREE.Points( g, pointMaterial( color( t.placement ), POINT_PX, POINT_LIT_PX, POINT_OUTLINE_PX, color( t.panel ), ghost ) );
        p.frustumCulled = false; p.raycast = () => {};
        return p;
    } );
};

const buildVector = ( v : DrawValue, tip : THREE.Vector3, t : DrawTokens, res : Resolution, parts : Parts ) : THREE.Group => {
    const g = new THREE.Group(), c = color( t.placement );
    if (tip.lengthSq() == 0) {
        const m = [] as Array<THREE.MeshBasicMaterial>;
        both( g, ghost => { const mat = flatMaterial( c, 1, ghost ); m.push( mat ); const o = mark( new THREE.Vector3() ); o.add( new THREE.Mesh( new THREE.OctahedronGeometry( DIAMOND_PX / 2 ), mat ) ); return o; } );
        parts.previews.push( { value : v, on : false, set : colourSetters( [], m ) } );
        return g;
    }
    const shaft = polyline( g, [0, 0, 0, tip.x, tip.y, tip.z], c, VECTOR_SHAFT_PX, 1, res, o => parts.pickables.push( { object : o, value : v } ) );
    const heads = head( g, tip, tip, VECTOR_HEAD_PX, c );
    parts.previews.push( { value : v, on : false, set : colourSetters( shaft, heads ) } );
    return g;
};

const buildPlane = ( v : DrawValue, p : { origin : THREE.Vector3, x : THREE.Vector3, y : THREE.Vector3, z : THREE.Vector3 }, t : DrawTokens, res : Resolution, parts : Parts ) : THREE.Group => {
    const g = new THREE.Group(), c = color( t.placement ), half = PLANE_PX / 2;
    const facing = new THREE.Quaternion().setFromRotationMatrix( new THREE.Matrix4().makeBasis( p.x.clone().normalize(), p.y.clone().normalize(), p.z.clone().normalize() ) );
    const lines : Array<LineMaterial> = [], flats : Array<THREE.MeshBasicMaterial> = [], dots : Array<THREE.ShaderMaterial> = [];
    const fill = new THREE.PlaneGeometry( PLANE_PX, PLANE_PX );
    const square = new LineGeometry(); square.setPositions( [-half, -half, 0, half, -half, 0, half, half, 0, -half, half, 0, -half, -half, 0] );
    const ticks = [[PLANE_X_TICK_PX, 0, 0], [0, PLANE_Y_TICK_PX, 0], [0, 0, PLANE_N_TICK_PX]].map( end => { const l = new LineGeometry(); l.setPositions( [0, 0, 0, ...end] ); return l; } );
    const dotAt = new THREE.BufferGeometry();
    dotAt.setAttribute( "position", new THREE.Float32BufferAttribute( [0, 0, PLANE_N_TICK_PX], 3 ) );
    dotAt.setAttribute( "aLit", new THREE.Float32BufferAttribute( [0], 1 ) );
    both( g, ghost => {
        // one glyph: at the plane's origin, in pixel units, scaled to screen size before each render
        const glyph = mark( p.origin, facing );
        const f = flatMaterial( c, PLANE_FILL_OPACITY, ghost ); f.depthWrite = false; f.transparent = true; flats.push( f );
        glyph.add( new THREE.Mesh( fill, f ) );
        const o = lineMaterial( c, PLANE_OUTLINE_PX, 1, ghost, res ); lines.push( o );
        glyph.add( new Line2( square, o ) );
        for (const l of ticks) { const m = lineMaterial( c, PLANE_OUTLINE_PX, 1, ghost, res ); lines.push( m ); glyph.add( new Line2( l, m ) ); }
        const d = pointMaterial( c, PLANE_N_DOT_PX, PLANE_N_DOT_PX, 0, c, ghost ); dots.push( d );
        const dp = new THREE.Points( dotAt, d ); dp.raycast = () => {}; glyph.add( dp );
        return glyph;
    }, o => { const fill = o.children[0]; if (fill != null) parts.pickables.push( { object : fill, value : v } ); } );
    parts.previews.push( { value : v, on : false, set : on => {
        colourSetters( lines, flats )( on );
        for (const d of dots) { (d.uniforms.uColor?.value as THREE.Color | undefined)?.copy( on ? LIT : c ); }
    } } );
    return g;
};

// the exact spans of a curve value (`WireNurbs`: degree, knots, points, weights), or null for a value that is not one (a
// function curve) or cannot be drawn exactly: it is then drawn by its polyline, as before
const exactOf = ( value : unknown ) : SpanSet | null => {
    const c = value as Partial<SpanCurve> | null;
    if (c == null || typeof c.degree != "number" || !Array.isArray( c.knots ) || !Array.isArray( c.points ) || !Array.isArray( c.weights )) return null;
    if (!c.points.every( q => Array.isArray( q ) )) return null;
    return spansOf( c as SpanCurve );
};

// a curve drawn exactly (#255): the line and its hidden copy evaluated on the GPU from the spans, and an invisible wide line
// on the planned segments that the pointer picks (Curves.ts); the materials' list holds all three, so lighting the curve
// widens what is picked as it did
const exactCurve = ( parent : THREE.Object3D, set : SpanSet, pts : Float32Array, c : THREE.Color, res : Resolution, pickable : ( o : THREE.Object3D ) => void ) : Array<LineMaterial> => {
    const segs : Array<number> = [];
    for (let i = 0; i + 1 < pts.length / 3; i++) for (let j = 0; j < 6; j++) segs.push( pts[3 * i + j] ?? 0 );
    const pick = new LineSegmentsGeometry(); pick.setPositions( segs );
    const proxy = lineMaterial( c, CURVE_PX, 1, false, res ); proxy.visible = false;
    const picked = new LineSegments2( pick, proxy );
    parent.add( picked ); pickable( picked );
    const { geometry, texture } = spanGeometry( set, pick );
    const out : Array<LineMaterial> = [proxy];
    both( parent, ghost => {
        const m = new SpanMaterial( texture );
        m.linewidth = CURVE_PX; m.toneMapped = false; m.color.copy( c ); m.resolution.set( res.width, res.height );
        ghostly( m, ghost, 1 );
        m.userData.base = { color : c.clone(), px : CURVE_PX };
        out.push( m );
        return spanLines( set, geometry, m );
    } );
    return out;
};

const buildCurve = ( v : DrawValue, pts : Float32Array, t : DrawTokens, res : Resolution, parts : Parts ) : THREE.Group => {
    const g = new THREE.Group(), c = color( t.curve ), n = pts.length / 3;
    const exact = exactOf( v.value );
    const first = exact != null ? new THREE.Vector3( ...exact.first ) : new THREE.Vector3( pts[0], pts[1], pts[2] );
    const last = exact != null ? new THREE.Vector3( ...exact.last ) : new THREE.Vector3( pts[3 * n - 3], pts[3 * n - 2], pts[3 * n - 1] );
    const grab = ( o : THREE.Object3D ) => parts.pickables.push( { object : o, value : v } );
    const lines = exact != null ? exactCurve( g, exact, pts, c, res, grab ) : polyline( g, pts, c, CURVE_PX, 1, res, grab );
    const dots = dot( g, [first.x, first.y, first.z], c, START_DOT_PX, 0, c );
    const closed = first.distanceTo( last ) <= CLOSED_TOLERANCE;
    let heads : Array<THREE.MeshBasicMaterial> = [];
    if (!closed) {
        // the end's direction: the curve's own tangent at its end, else the last segment of the polyline that has a length
        let dir = exact != null ? new THREE.Vector3( ...exact.endTangent ) : new THREE.Vector3();
        if (dir.lengthSq() == 0) {
            let k = n - 2;
            while (k > 0 && new THREE.Vector3( pts[3 * k], pts[3 * k + 1], pts[3 * k + 2] ).distanceToSquared( last ) == 0) k--;
            dir = last.clone().sub( new THREE.Vector3( pts[3 * k], pts[3 * k + 1], pts[3 * k + 2] ) );
        }
        if (dir.lengthSq() > 0) heads = head( g, last, dir, ARROW_PX, c );
    }
    parts.previews.push( { value : v, on : false, set : on => {
        colourSetters( lines, heads, CURVE_LIT_PX )( on );
        for (const d of dots) (d.uniforms.uColor?.value as THREE.Color | undefined)?.copy( on ? LIT : c );
    } } );
    return g;
};

const sheetMaterial = ( c : THREE.Color, side : THREE.Side, flat : boolean, ghost : boolean ) : THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial( { color : c, metalness : 0.15, roughness : 0.45, side : side, flatShading : flat, polygonOffset : true, polygonOffsetFactor : 1, polygonOffsetUnits : 1 } );
    ghostly( m, ghost, 1 );
    m.userData.base = { color : c.clone() };
    return m;
};

const buildSurface = ( v : DrawValue, pos : Float32Array, idx : Uint32Array, loops : Array<Float32Array>, t : DrawTokens, res : Resolution, parts : Parts ) : THREE.Group => {
    const g = new THREE.Group(), front = color( t.solid ), back = front.clone().multiplyScalar( BACK_SHARE );
    const geo = new THREE.BufferGeometry();
    geo.setAttribute( "position", new THREE.BufferAttribute( pos, 3 ) ); geo.setIndex( new THREE.BufferAttribute( idx, 1 ) );
    geo.computeVertexNormals();
    const sheets : Array<THREE.MeshStandardMaterial> = [];
    for (const [c, side] of [[front, THREE.FrontSide], [back, THREE.BackSide]] as const) {
        both( g, ghost => { const m = sheetMaterial( c, side, false, ghost ); sheets.push( m ); return new THREE.Mesh( geo, m ); }, o => parts.pickables.push( { object : o, value : v } ) );
    }
    const lines : Array<LineMaterial> = [];
    for (const loop of loops) lines.push( ...polyline( g, loop, color( t.ink ), BOUNDARY_PX, BOUNDARY_OPACITY, res ) );
    parts.previews.push( { value : v, on : false, set : on => { for (const m of sheets) m.color.copy( on ? (m.userData.base as { color : THREE.Color }).color.clone().multiply( LIT ) : (m.userData.base as { color : THREE.Color }).color ); } } );
    return g;
};

const buildMesh = ( v : DrawValue, pos : Float32Array, idx : Uint32Array, t : DrawTokens, res : Resolution, parts : Parts ) : THREE.Group => {
    const g = new THREE.Group(), c = color( t.solid );
    const indexed = new THREE.BufferGeometry();
    indexed.setAttribute( "position", new THREE.BufferAttribute( pos, 3 ) ); indexed.setIndex( new THREE.BufferAttribute( idx, 1 ) );
    // faceted, never smoothed: each triangle has its own vertices and its own normal
    const faces = indexed.toNonIndexed(); faces.computeVertexNormals();
    const sheets : Array<THREE.MeshStandardMaterial> = [];
    both( g, ghost => { const m = sheetMaterial( c, THREE.DoubleSide, true, ghost ); sheets.push( m ); return new THREE.Mesh( faces, m ); }, o => parts.pickables.push( { object : o, value : v } ) );
    const edges = new WireframeGeometry2( indexed );
    const lines : Array<LineMaterial> = [];
    both( g, ghost => { const m = lineMaterial( color( t.ink ), EDGE_PX, EDGE_OPACITY, ghost, res ); lines.push( m ); return new LineSegments2( edges, m ); } );
    indexed.dispose();
    parts.previews.push( { value : v, on : false, set : on => { for (const m of sheets) m.color.copy( on ? (m.userData.base as { color : THREE.Color }).color.clone().multiply( LIT ) : (m.userData.base as { color : THREE.Color }).color ); } } );
    return g;
};

/**
 * Draws the values: for each of type point, vector, plane, curve, surface or mesh that holds a value (and, for a curve, a surface and a
 * mesh, the data to draw it, `preview`), a group that holds the drawing and its copy for the parts a solid hides. All the points
 * are one Points object. A value without what it needs (no value, an error, none asked for, a shape that is not its type's) draws
 * nothing. The result holds `userData.count`, the number of values drawn. `resolution` is the size of the view, for the lines.
 */
export function buildPreviews( values : ReadonlyArray<DrawValue>, t : DrawTokens, resolution : Resolution = { width : 1, height : 1, pixelRatio : 1 } ) : THREE.Group {
    const root = new THREE.Group(), parts : Parts = { previews : [], pickables : [], sets : [] };
    const pointValues : Array<DrawValue> = [], pointAt : Array<number> = [];
    let count = 0;
    for (const v of values) {
        if (v.error != null || v.value === undefined || v.value === null) continue;
        let drawn : THREE.Group | null = null;
        switch (v.type) {
            case "point": { const p = vec( v.value ); if (p != null) { pointValues.push( v ); pointAt.push( p.x, p.y, p.z ); count++; } break; }
            case "vector": { const p = vec( v.value ); if (p != null) drawn = buildVector( v, p, t, resolution, parts ); break; }
            case "plane": {
                const o = v.value as { origin? : unknown, x? : unknown, y? : unknown, z? : unknown }, origin = vec( o.origin ), x = vec( o.x ), y = vec( o.y ), z = vec( o.z );
                if (origin != null && x != null && y != null && z != null && x.lengthSq() > 0 && y.lengthSq() > 0 && z.lengthSq() > 0) drawn = buildPlane( v, { origin, x, y, z }, t, resolution, parts );
                break;
            }
            case "curve": {
                const pl = (v.preview as { polyline? : unknown } | undefined)?.polyline, pts = floats( pl, 3, 6 );
                if (pts != null) drawn = buildCurve( v, pts, t, resolution, parts );
                break;
            }
            case "surface": case "mesh": {
                const pr = v.preview as { pos? : unknown, idx? : unknown, loops? : unknown } | undefined;
                const pos = floats( pr?.pos, 3, 9 ), idx = pos == null ? null : indices( pr?.idx, pos.length / 3 );
                if (pos == null || idx == null) break;
                if (v.type == "mesh") drawn = buildMesh( v, pos, idx, t, resolution, parts );
                else drawn = buildSurface( v, pos, idx, Array.isArray( pr?.loops ) ? (pr.loops as Array<unknown>).map( l => floats( l, 3, 6 ) ).filter( ( l ) : l is Float32Array => l != null ) : [], t, resolution, parts );
                break;
            }
            default: break;
        }
        if (drawn != null) { root.add( drawn ); count++; }
    }
    if (pointValues.length > 0) addPoints( root, pointValues, pointAt, t, parts );
    root.userData = { count : count, previews : parts.previews, pickables : parts.pickables, sets : parts.sets, resolution : resolution };
    setResolution( root, resolution.width, resolution.height, resolution.pixelRatio );
    return root;
}

/** The size of the view changed: every line is drawn in it, and a point's size follows the device's pixel ratio. */
export function setResolution( group : THREE.Object3D, width : number, height : number, pixelRatio : number = 1 ) : void {
    group.userData.resolution = { width : width, height : height, pixelRatio : pixelRatio };
    group.traverse( o => {
        const m = (o as { material? : THREE.Material | Array<THREE.Material> }).material;
        if (m == null || Array.isArray( m )) return;
        if (m instanceof LineMaterial) m.resolution.set( width, height );
        const u = m instanceof THREE.ShaderMaterial ? m.uniforms as { uRatio? : { value : number } } : undefined;
        if (u?.uRatio != null) u.uRatio.value = pixelRatio;
    } );
}

/** Sets the tangent of half a camera's vertical field of view, which `scaleMarks` and `pickPreview` read. */
export const setTanHalfFov = ( camera : THREE.PerspectiveCamera, tanHalfFov : number ) : void => { (camera.userData as { tanHalfFov? : number }).tanHalfFov = tanHalfFov; };
const tanHalfFovOf = ( camera : THREE.PerspectiveCamera ) : number => {
    const t = (camera.userData as { tanHalfFov? : number }).tanHalfFov;
    if (t == null) throw new Error( "draw-three: the camera has no tanHalfFov (setTanHalfFov)" );
    return t;
};
// how far a pixel reaches in the world at a depth in front of the camera
const worldPerPixel = ( camera : THREE.Camera, depth : number, height : number ) : number => {
    const h = Math.max( height, 1 );
    // the tangent of half the field of view is the caller's, computed once (`tanHalfFov`): the elementary functions are not
    // the same bits on every engine (#270), so the adapter computes none
    if (camera instanceof THREE.PerspectiveCamera) return 2 * Math.max( depth, camera.near ) * tanHalfFovOf( camera ) / h / (camera.zoom || 1);
    if (camera instanceof THREE.OrthographicCamera) return (camera.top - camera.bottom) / (camera.zoom || 1) / h;
    return 1;
};
// the depth of a world point in front of the camera, from the camera's position and direction taken once (a thousand points are measured per pointer move)
const depthFrom = ( camera : THREE.Camera ) : ( at : THREE.Vector3 ) => number => {
    const forward = camera.getWorldDirection( new THREE.Vector3() ), from = camera.getWorldPosition( new THREE.Vector3() ), d = new THREE.Vector3();
    return at => d.copy( at ).sub( from ).dot( forward );
};

/** Before each render: every mark (arrowhead, diamond, plane glyph), built in pixels, is scaled to its screen size from its depth in front of the camera. */
export function scaleMarks( group : THREE.Object3D, camera : THREE.Camera, height : number ) : void {
    camera.updateMatrixWorld();
    const depth = depthFrom( camera ), at = new THREE.Vector3();
    group.traverse( o => { if (o.userData.mark === true) o.scale.setScalar( worldPerPixel( camera, depth( o.getWorldPosition( at ) ), height ) ); } );
}

/**
 * What the pointer is on: the value of the nearest drawn line, point, sheet or glyph under the ray, or null (the solid's own face picking then
 * runs). Only what lies nearer than `before` counts (the distance of the solid's own hit, so a part hidden by the solid is not picked). The
 * ray must come from `Raycaster.setFromCamera` (a line is picked in screen space), and `setResolution` must have been called.
 */
export function pickPreview( group : THREE.Object3D, raycaster : THREE.Raycaster, before : number = Infinity ) : DrawValue | null {
    group.updateMatrixWorld( true );
    const camera = raycaster.camera as THREE.Camera | null, height = (group.userData.resolution as Resolution | undefined)?.height ?? 1;
    const kept = raycaster.params.Line2;
    raycaster.params.Line2 = { threshold : PICK_SLACK_PX };
    let best : { distance : number, value : DrawValue } | null = null;
    const nearer = ( d : number ) => d < before && (best == null || d < best.distance);
    try {
        for (const p of (group.userData.pickables ?? []) as Array<Pickable>) {
            const hit = raycaster.intersectObject( p.object, false )[0];
            if (hit != null && nearer( hit.distance )) best = { distance : hit.distance, value : p.value };
        }
        // a point is picked within its sprite and a slack, in pixels; of the points in reach, the one nearest the ray
        if (camera != null) for (const s of (group.userData.sets ?? []) as Array<PointSet>) {
            const here = new THREE.Vector3(), depth = depthFrom( camera );
            let near = -1, nearPx = Infinity;
            for (let i = 0; i < s.values.length; i++) {
                here.fromArray( s.at, 3 * i );
                const px = raycaster.ray.distanceToPoint( here ) / worldPerPixel( camera, depth( here ), height );
                if (px <= POINT_PX / 2 + POINT_OUTLINE_PX + PICK_SLACK_PX && px < nearPx) { near = i; nearPx = px; }
            }
            if (near < 0) continue;
            const d = raycaster.ray.origin.distanceTo( here.fromArray( s.at, 3 * near ) );
            const v = s.values[near];
            if (v != null && nearer( d )) best = { distance : d, value : v };
        }
    } finally { if (kept == null) delete raycaster.params.Line2; else raycaster.params.Line2 = kept; }
    return best == null ? null : best.value;
}

/** Lights the drawing of one value in the editor's lit colour (a curve at 4 px, a point at 12 px) and puts every other back; null lights none. Returns whether anything changed. */
export function light( group : THREE.Object3D, value : DrawValue | null ) : boolean {
    let changed = false;
    for (const p of (group.userData.previews ?? []) as Array<Preview>) {
        const on = p.value === value;
        if (on != p.on) { p.on = on; p.set( on ); changed = true; }
    }
    for (const s of (group.userData.sets ?? []) as Array<PointSet>) {
        const at = value == null ? -1 : s.values.indexOf( value );
        if (at == s.on) continue;
        if (s.on >= 0) s.lit.setX( s.on, 0 );
        if (at >= 0) s.lit.setX( at, 1 );
        s.on = at; s.lit.needsUpdate = true; changed = true;
    }
    return changed;
}

/** Frees the geometries, materials and exact curves' textures of a group of previews (once each, whichever objects share them). */
export function dispose( group : THREE.Object3D ) : void {
    const seen = new Set<{ dispose : () => void }>();
    group.traverse( o => {
        const m = o as { geometry? : THREE.BufferGeometry, material? : THREE.Material | Array<THREE.Material> };
        if (m.geometry != null) { seen.add( m.geometry ); const t = spanTextureOf( m.geometry ); if (t != null) seen.add( t ); }
        for (const mat of Array.isArray( m.material ) ? m.material : m.material != null ? [m.material] : []) seen.add( mat );
    } );
    for (const x of seen) x.dispose();
}
