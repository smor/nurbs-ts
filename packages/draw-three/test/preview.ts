// The page of the GPU preview's spec (#497, test/testPreviewDraw.cjs): two previews side by side, each on its own canvas,
// one for the plan of the part's operands and one for the exact part's mesh drawn by the same pass. Exposes `window.preview`.
import { createPreview } from "../src/index.js";
import type { Preview, PreviewCamera, PreviewData, PreviewOutput } from "../src/index.js";

// a plan as JSON: its typed arrays as plain arrays, and each mesh once, by its key
interface RawPlan {
    key : string; glsl : string; rows : Array<number>; values : Array<number>;
    meshes : { [key : string] : { positions : Array<number>, normals : Array<number>, indices : Array<number> } };
    leaves : Array<{ name : string, meshKey : string, matrix : Array<number>, scale : [number, number, number], taper : [number, number] }>;
}

const host = document.getElementById( "host" )!;
const views : { [name : string] : Preview } = {};
// the meshes a view was given, by key: a plan that names a key again sends no mesh for it
const kept : { [name : string] : Map<string, PreviewData["leaves"][number]["mesh"]> } = {};
const canvases : { [name : string] : HTMLCanvasElement } = {};

const revive = ( name : string, raw : RawPlan ) : PreviewData => {
    const meshes = kept[name]!;
    for (const [k, m] of Object.entries( raw.meshes ))
        meshes.set( k, { positions : new Float32Array( m.positions ), normals : new Float32Array( m.normals ), indices : new Uint32Array( m.indices ) } );
    return { key : raw.key, glsl : raw.glsl, rows : new Float32Array( raw.rows ), values : new Float32Array( raw.values ),
             leaves : raw.leaves.map( l => ({ name : l.name, meshKey : l.meshKey, mesh : meshes.get( l.meshKey )!, matrix : new Float32Array( l.matrix ), scale : l.scale, taper : l.taper }) ) };
};

(window as unknown as { preview : unknown }).preview = {
    // a view of `width` by `height` pixels under this name
    make( name : string, width : number, height : number, dim : number ) {
        const canvas = document.createElement( "canvas" );
        canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; canvas.style.display = "block";
        host.appendChild( canvas );
        const v = createPreview( canvas, { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", dim : dim } );
        v.size( width, height );
        views[name] = v;
        kept[name] = new Map();
        canvases[name] = canvas;
        return v.uniformVectors();
    },
    // the view under this name taken off the page, its renderer freed (a fresh view can then be made under the name)
    drop( name : string ) {
        const v = views[name]!;
        v.dispose();
        // the context let go at once, not when the canvas is collected: Chrome keeps 16 at most, and past them loses the oldest
        canvases[name]!.getContext( "webgl2" )?.getExtension( "WEBGL_lose_context" )?.loseContext();
        canvases[name]!.remove();
        delete views[name]; delete kept[name]; delete canvases[name];
    },
    // takes a plan and draws it: what the update cost, and how long the update and the frame took, in ms
    update( name : string, raw : RawPlan ) {
        const v = views[name]!, t0 = performance.now();
        const cost = v.update( revive( name, raw ) );
        v.render();
        return { cost : cost, ms : performance.now() - t0 };
    },
    camera( name : string, c : PreviewCamera ) { views[name]!.camera( c ); views[name]!.render(); },
    // a picture, as its size and its RGBA bytes in base64
    image( name : string, output : PreviewOutput ) {
        const im = views[name]!.image( output );
        let s = "";
        for (let i = 0; i < im.data.length; i += 0x8000) s += String.fromCharCode( ...im.data.subarray( i, i + 0x8000 ) );
        return { width : im.width, height : im.height, data : btoa( s ) };
    },
};
