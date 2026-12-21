// The looks spec's page (#650, slice 5, test/testRayLooks.cjs): one part drawn twice from the same camera, by the mesh view
// (`createDrawing`, as the editor draws its solid, with its exact data and its looks) and by the ray view (`createRayView`
// of the part's plan, in the same looks, placed in the built part's box). Exposes `window.looks`.
import { createDrawing, createRayView, CURVATURE_RANGE } from "../src/index.js";
import type { DrawCamera, DrawExact, DrawLook, DrawPart, DrawShading, Drawing, RayBox, RayOutput, RayView } from "../src/index.js";
import { FOV, TAN_HALF_FOV } from "../../../editor/fit.js";

interface RawPart {
    names : Array<string>; position : Array<number>; normal : Array<number>; face : Array<number>; index : Array<number>;
    exact? : { cornerUV : Array<number>, brepFace : Array<number>, faces : DrawExact["faces"] };
}
interface RawRays { key : string; glsl : string; rows : Array<number>; values : Array<number>; faces : Array<Array<string>>; bounds? : RayBox | null }

// every program the page links, so that a spec can read the ray program's active uniforms
const programs : Array<{ gl : WebGL2RenderingContext, program : WebGLProgram }> = [];
const linkProgram = WebGL2RenderingContext.prototype.linkProgram;
WebGL2RenderingContext.prototype.linkProgram = function ( this : WebGL2RenderingContext, program : WebGLProgram ) {
    programs.push( { gl : this, program } );
    linkProgram.call( this, program );
};

const PLAIN = { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 };
const EXPOSURE = 1.05;
const host = document.getElementById( "host" )!;
const W = host.clientWidth, H = host.clientHeight;
const draw : Drawing = createDrawing( host, { maxPixelRatio : 1, exposure : EXPOSURE, fov : FOV, tanHalfFov : TAN_HALF_FOV, solid : PLAIN } );
// the ray view's canvas, below the host, the same size
const canvas = document.createElement( "canvas" );
canvas.style.cssText = `width:${String( W )}px;height:${String( H )}px;display:block`;
document.body.appendChild( canvas );
const rays : RayView = createRayView( canvas, { maxPixelRatio : 1, fov : FOV, color : PLAIN.color, background : "#ffffff", grid : false, exposure : EXPOSURE, plain : PLAIN } );
rays.size( W, H );

const base64 = ( a : Uint8Array ) : string => {
    let s = "";
    for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode( ...a.subarray( i, i + 0x8000 ) );
    return btoa( s );
};
const picture = ( im : { width : number, height : number, data : Uint8Array } ) => ({ width : im.width, height : im.height, data : base64( im.data ) });

(window as unknown as { looks : unknown }).looks = {
    // the span of the rays' curvature picture, either side of 0 (1/mm)
    curvatureRange : CURVATURE_RANGE,
    // the part drawn by both views: the mesh view's solid (with its exact data) and the ray view's plan, in the looks
    // given, the rays' paint placed in `box` (the built part's); resolves once the ray program is drawn
    async part( raw : RawPart, plan : RawRays, looks : Array<DrawLook>, box : RayBox | null ) {
        const part : DrawPart = { names : raw.names, vertices : { position : Float32Array.from( raw.position ), normal : Float32Array.from( raw.normal ), face : Float32Array.from( raw.face ) },
            index : Uint32Array.from( raw.index ) };
        if (raw.exact != null) part.exact = { cornerUV : Float32Array.from( raw.exact.cornerUV ), brepFace : Uint32Array.from( raw.exact.brepFace ), faces : raw.exact.faces };
        draw.solid( part, looks, PLAIN );
        rays.update( { key : plan.key, glsl : plan.glsl, rows : new Float32Array( plan.rows ), values : new Float32Array( plan.values ), faces : plan.faces, bounds : plan.bounds ?? null } );
        rays.looks( looks, box );
        const drawn = await rays.drawn();
        // (the SVG motifs drawn in both views' atlases)
        const [mesh, byRays] = await Promise.all( [draw.motifs(), rays.motifs()] );
        return { drawn, failure : rays.failure(), motifs : { mesh, rays : byRays } };
    },
    // a later plan of the same part alone (a dragged value's: no looks given, the view keeps the last ones), with the mesh
    // view's solid of the built part at that value; resolves once the plan is drawn
    async drag( raw : RawPart, plan : RawRays, looks : Array<DrawLook> ) {
        const part : DrawPart = { names : raw.names, vertices : { position : Float32Array.from( raw.position ), normal : Float32Array.from( raw.normal ), face : Float32Array.from( raw.face ) },
            index : Uint32Array.from( raw.index ) };
        if (raw.exact != null) part.exact = { cornerUV : Float32Array.from( raw.exact.cornerUV ), brepFace : Uint32Array.from( raw.exact.brepFace ), faces : raw.exact.faces };
        draw.solid( part, looks, PLAIN );
        const cost = rays.update( { key : plan.key, glsl : plan.glsl, rows : new Float32Array( plan.rows ), values : new Float32Array( plan.values ), faces : plan.faces, bounds : plan.bounds ?? null } );
        return { cost, drawn : await rays.drawn() };
    },
    // both views from this camera: the mesh view's lit picture drawn without antialiasing (linear colours, as a render
    // target holds them), the ray view's shaded picture (the same) and its leaf picture
    async pictures( c : DrawCamera, shading : DrawShading = "studio" ) {
        draw.camera( c );
        draw.shading( shading );
        rays.shading( shading == "zebra" || shading == "curvature" ? shading : "studio" );
        // (to or from Curvature, the rays compile the plan's variant with its probes)
        await rays.drawn();
        rays.camera( c );
        const mesh = draw.toImage( { aliased : true } );
        return { mesh : picture( mesh ), rays : picture( rays.image( "shaded" ) ), leaf : picture( rays.image( "leaf" ) ) };
    },
    image( output : RayOutput ) { return picture( rays.image( output ) ); },
    // the vec4 slots the ray programs' active uniforms take besides the plan's (`uPreviewRows`, `uPreviewValues`), the
    // largest over the programs whose fragment shader lights rays (`rayLit`), with their names; samplers take none
    ownVectors() {
        let most = 0, names : Array<string> = [];
        for (const { gl, program } of programs) {
            const shaders = gl.getAttachedShaders( program ) ?? [];
            if (!shaders.some( sh => (gl.getShaderSource( sh ) ?? "").includes( "void rayLit()" ) )) continue;
            const slots : { [type : number] : number } = { [gl.FLOAT_MAT4] : 4, [gl.FLOAT_MAT3] : 3, [gl.FLOAT_MAT2] : 2 };
            let n = 0;
            const these : Array<string> = [];
            const count = gl.getProgramParameter( program, gl.ACTIVE_UNIFORMS ) as number;
            for (let i = 0; i < count; i++) {
                const u = gl.getActiveUniform( program, i );
                if (u == null || /^uPreview(Rows|Values)/.test( u.name ) || u.type == gl.SAMPLER_2D) continue;
                n += (slots[u.type] ?? 1) * u.size;
                these.push( u.name );
            }
            if (n > most) { most = n; names = these; }
        }
        return { vectors : most, names };
    },
};
