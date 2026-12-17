// Exact curves on the GPU (#255): a curve's rational Bézier spans (Spans.ts) sit in a float texture, one homogeneous
// control point per texel, and each segment the plan asks for is an instance of three's wide-line quad, whose two ends
// the vertex shader evaluates on the exact span (de Casteljau, Piegl and Tiller, "The NURBS Book", 1997, section 1.4).
// The width, the round caps, the colour, the opacity and the hidden copy are three's `LineMaterial`, as for every other
// line of the previews; only where a segment starts and ends changes: from the curve itself, not from a polyline.
//
// The plan (how many segments, over which part of each span) is made again before each render, from the camera
// (`fitSpans`), so a chord never sags more than a quarter of a pixel, whatever the zoom. A polyline of the planned
// segments, evaluated in double precision on the CPU, is the pick's search aid (a mesh as a search aid, AGENTS.md).
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { planSpans, spanPoint } from "./Spans.js";
import type { SpanPlan, SpanSet } from "./Spans.js";
import { SPAN_MAX_DEGREE, SPAN_SAG_PX } from "./Tolerances.js";

// texels per row of the control points' texture
const TEXTURE_WIDTH = 1024;

// The vertex shader's change: the segment's ends come from the span (texels first .. first + degree) at t0 and t1,
// instead of two attributes. A local array and loops with constant bounds: GLSL ES 3.0 allows both in a vertex shader.
const DECLARATIONS = `
#define SPAN_MAX_DEGREE ${String( SPAN_MAX_DEGREE )}
attribute vec4 instanceSpan; // the span's first texel, its degree, t at the segment's start, t at its end
uniform highp sampler2D spanPoints;
vec3 instanceStart;
vec3 instanceEnd;
vec3 spanPoint( float first, float degree, float t ) {
    vec4 q[ SPAN_MAX_DEGREE + 1 ];
    int d = int( degree + 0.5 ), f = int( first + 0.5 ), width = textureSize( spanPoints, 0 ).x;
    for ( int i = 0; i <= SPAN_MAX_DEGREE; i ++ ) {
        if ( i > d ) break;
        int k = f + i;
        q[ i ] = texelFetch( spanPoints, ivec2( k % width, k / width ), 0 );
    }
    float s = 1.0 - t;
    for ( int r = 1; r <= SPAN_MAX_DEGREE; r ++ ) {
        if ( r > d ) break;
        for ( int i = 0; i < SPAN_MAX_DEGREE; i ++ ) {
            if ( i > d - r ) break;
            q[ i ] = s * q[ i ] + t * q[ i + 1 ];
        }
    }
    return q[ 0 ].xyz / q[ 0 ].w;
}
`;
const ENDS = `
    instanceStart = spanPoint( instanceSpan.x, instanceSpan.y, instanceSpan.z );
    instanceEnd = spanPoint( instanceSpan.x, instanceSpan.y, instanceSpan.w );
`;
const ATTRIBUTES = /attribute vec3 instanceStart;\s*attribute vec3 instanceEnd;/;

/** Three's wide-line material whose segments' ends the shader evaluates on exact spans. */
export class SpanMaterial extends LineMaterial {
    /** @param points the spans' control points (`spanTexture`) */
    constructor( points : THREE.DataTexture ) {
        super();
        this.uniforms["spanPoints"] = { value : points };
        this.onBeforeCompile = shader => {
            if (!ATTRIBUTES.test( shader.vertexShader ) || !shader.vertexShader.includes( "void main() {" ))
                throw new Error( "draw-three: three's LineMaterial shader changed; the exact curves cannot be drawn with it" );
            shader.vertexShader = shader.vertexShader.replace( ATTRIBUTES, DECLARATIONS ).replace( "void main() {", "void main() {" + ENDS );
        };
    }
    /** One program for every exact curve, apart from three's other lines. */
    override customProgramCacheKey() : string { return "nurbs-ts exact spans"; }
}

// the texture of a curve's control points: one RGBA float texel per homogeneous point, rows of 1024
function spanTexture( set : SpanSet ) : THREE.DataTexture {
    const n = set.texels.length / 4, rows = Math.max( 1, Math.ceil( n / TEXTURE_WIDTH ) ), width = Math.min( TEXTURE_WIDTH, Math.max( n, 1 ) );
    const data = new Float32Array( 4 * width * rows );
    data.set( set.texels );
    const t = new THREE.DataTexture( data, width, rows, THREE.RGBAFormat, THREE.FloatType );
    t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
}

/** What the geometry of an exact curve keeps: its spans, its texture, the plan, and the pick's polyline. */
interface Fitted { set : SpanSet; texture : THREE.DataTexture; plan : SpanPlan; attribute : THREE.InstancedBufferAttribute; pick : LineSegmentsGeometry; drawn : Float32Array }

const fittedOf = ( g : THREE.BufferGeometry ) : Fitted | null => (g.userData as { spans? : Fitted }).spans ?? null;

/** The control points' texture of an exact curve's geometry (null for another geometry): the previews' `dispose` frees it. */
export const spanTextureOf = ( g : THREE.BufferGeometry ) : THREE.DataTexture | null => fittedOf( g )?.texture ?? null;

/**
 * The geometry of an exact curve: three's wide-line quad, one instance per planned segment, placed about the spans'
 * origin (its object must sit at `set.origin`), with its box and sphere from the control points (the curve lies in
 * their hull). `pick` is the pick's polyline geometry, in the model frame, refreshed with the plan.
 *
 * @param set the curve's spans
 * @param pick the polyline geometry the pick reads (the curve's preview polyline until the first plan)
 */
export function spanGeometry( set : SpanSet, pick : LineSegmentsGeometry ) : { geometry : LineSegmentsGeometry, texture : THREE.DataTexture } {
    const g = new LineSegmentsGeometry();
    const plan : SpanPlan = { segments : new Float32Array( 64 ), count : 0 };
    const attribute = new THREE.InstancedBufferAttribute( plan.segments, 4 );
    g.setAttribute( "instanceSpan", attribute );
    g.instanceCount = 0;
    g.boundingBox = new THREE.Box3( new THREE.Vector3( ...set.min ), new THREE.Vector3( ...set.max ) );
    g.boundingSphere = g.boundingBox.getBoundingSphere( new THREE.Sphere() );
    const texture = spanTexture( set );
    const fitted : Fitted = { set, texture, plan, attribute, pick, drawn : new Float32Array( 0 ) };
    g.userData = { spans : fitted };
    return { geometry : g, texture };
}

/** A drawn exact curve: three's wide-line object on a `spanGeometry`, at the spans' origin; it is never picked itself. */
export function spanLines( set : SpanSet, geometry : LineSegmentsGeometry, material : SpanMaterial ) : LineSegments2 {
    const o = new LineSegments2( geometry, material );
    o.position.set( ...set.origin );
    o.raycast = () => {};
    return o;
}

const clip = new THREE.Matrix4();

/**
 * Before each render: every exact curve under `group` is planned again for this camera and viewport (device pixels),
 * and its pick polyline follows. A geometry shared by two objects (a line and its hidden copy) is planned once.
 *
 * When a plan outgrows its buffer, the buffer is replaced and the geometry's GPU state freed (`dispose`): three keeps the
 * number of instances a geometry's first instanced buffer held as a cap until the geometry is disposed, so without it a
 * larger plan, after a zoom, would be drawn cut short. The geometry is uploaded again at the next draw.
 *
 * @param group the previews
 * @param camera the camera about to draw them
 * @param width the viewport's width in device pixels
 * @param height its height
 * @param pixelRatio device pixels per CSS pixel (a line's width is in CSS pixels)
 */
export function fitSpans( group : THREE.Object3D, camera : THREE.Camera, width : number, height : number, pixelRatio : number ) : void {
    camera.updateMatrixWorld();
    group.updateMatrixWorld( true );
    const done = new Set<THREE.BufferGeometry>();
    group.traverse( o => {
        if (!(o instanceof LineSegments2) || done.has( o.geometry )) return;
        const f = fittedOf( o.geometry );
        if (f == null) return;
        done.add( o.geometry );
        clip.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse ).multiply( o.matrixWorld );
        // the widest a line of this curve is drawn (lit), and two pixels more, round the viewport
        const m = o.material, px = (m instanceof LineMaterial ? m.linewidth : 1) * pixelRatio;
        planSpans( f.set, { clip : clip.elements, width, height, sag : SPAN_SAG_PX, margin : px + 2 }, f.plan );
        const used = f.plan.segments.subarray( 0, 4 * f.plan.count );
        if (same( used, f.drawn )) return;
        f.drawn = used.slice();
        if (f.attribute.array !== f.plan.segments) {
            o.geometry.dispose();
            f.attribute = new THREE.InstancedBufferAttribute( f.plan.segments, 4 );
            o.geometry.setAttribute( "instanceSpan", f.attribute );
        }
        f.attribute.needsUpdate = true;
        o.geometry.instanceCount = f.plan.count;
        // the pick's polyline: the planned segments' ends, evaluated in double precision, in the model frame
        const ends : Array<number> = [], n = f.set.degree + 1, [ox, oy, oz] = f.set.origin;
        for (let i = 0; i < f.plan.count; i++) {
            const s = Math.round( (used[4 * i] ?? 0) / n );
            for (const t of [used[4 * i + 2] ?? 0, used[4 * i + 3] ?? 0]) { const p = spanPoint( f.set, s, t ); ends.push( p[0] + ox, p[1] + oy, p[2] + oz ); }
        }
        if (ends.length > 0) f.pick.setPositions( ends );
    } );
}

// whether two plans are the same numbers
const same = ( a : Float32Array, b : Float32Array ) : boolean => {
    if (a.length != b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};
