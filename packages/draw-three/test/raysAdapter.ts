// The page of the Rays adapter's spec (#650, slice 2, testRaysAdapter.cjs): main's mesh drawing (`createDrawing`) with the
// Rays adapter laid over it, as the editor makes them, the software renderer given by the spec (null: draw the rays even
// on SwiftShader, so that the gate can read them; a name: the fallback). Exposes `window.ra`.
import { createDrawing, raysAdapter } from "../src/index.js";
import type { Drawing, RaysAdapter } from "../src/index.js";
import { FOV, TAN_HALF_FOV, fitCamera } from "../../../editor/fit.js";
import { revive } from "./revive.js";
import type { Spec } from "./revive.js";

interface RawRays { key : string; glsl : string; rows : Array<number>; values : Array<number>; faces : Array<Array<string>> }

const host = document.getElementById( "host" )!;
let draw : Drawing | null = null, rays : RaysAdapter | null = null, changes = 0;
const frames = () => new Promise<void>( r => requestAnimationFrame( () => requestAnimationFrame( () => r() ) ) );
// the persistent name a pick gives, without the "#k" of a face the exact part split in pieces (the rays name the face whole)
const whole = ( name : string ) => name.replace( /#\d+$/, "" );

(window as unknown as { ra : unknown }).ra = {
    // the drawing and the adapter, active; how many uniform vectors a plan may take (null: never drawn here)
    make( software : string | null ) {
        draw = createDrawing( host, { maxPixelRatio : 1, exposure : 1.05, fov : FOV, tanHalfFov : TAN_HALF_FOV, solid : { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 } } );
        rays = raysAdapter( draw, host, { software : () => software, maxPixelRatio : 1, fov : FOV, color : "#8fa7bf", background : "#ffffff", onChange : () => { changes++; } } );
        rays.activate( true );
        return rays.maxVectors();
    },
    // the built part's view mesh, framed as the editor frames it, drawn
    solid( raw : Spec ) {
        const s = revive( raw );
        draw!.solid( s.part, s.looks, s.plain );
        const sphere = draw!.sphere( "solid" );
        if (sphere != null) draw!.camera( fitCamera( sphere, draw!.aspect(), false ) );
        draw!.render();
    },
    // a plan, or why there is none, given to the adapter as the editor gives it; what it shows at once
    show( raw : RawRays | { unsupported : string } ) {
        rays!.show( "unsupported" in raw ? raw : { key : raw.key, glsl : raw.glsl, rows : new Float32Array( raw.rows ), values : new Float32Array( raw.values ), faces : raw.faces } );
        return this.state();
    },
    // what the view shows: the rays or the mesh, why the mesh, the rays' canvas's display (null: none made), the changes told
    state() {
        const c = host.querySelector<HTMLCanvasElement>( "canvas.rays-view" );
        return { drawing : rays!.drawing(), fallback : rays!.fallback(), canvas : c == null ? null : c.style.display, changes };
    },
    // waits until the rays are on screen, or their shader failed, or `ms` pass, a frame after; the time it took
    async drawn( ms : number ) {
        const t0 = performance.now();
        while (!rays!.drawing() && !/did not compile/.test( rays!.fallback() ?? "" ) && performance.now() - t0 < ms) await new Promise( r => setTimeout( r, 20 ) );
        await frames();
        return { drawing : rays!.drawing(), ms : performance.now() - t0 };
    },
    // the drawing's frame turned by a camera change: the rays follow it (they paint on the drawing's frames)
    async turn() { draw!.render(); await frames(); },
    // the names the Rays adapter's pick and the mesh's pick give at each of these CSS pixels (null for nothing)
    picks( points : Array<[number, number]> ) {
        const r = host.getBoundingClientRect();
        return points.map( ( [x, y] ) => {
            const a = rays!.pick( r.left + x, r.top + y ), m = draw!.pick( r.left + x, r.top + y );
            return [a == null ? null : a.kind == "face" ? a.name : a.kind, m == null ? null : m.kind == "face" ? whole( m.name ) : m.kind];
        } );
    },
    // the mesh's pick alone (for the outline round a pixel)
    meshPicks( points : Array<[number, number]> ) {
        const r = host.getBoundingClientRect();
        return points.map( ( [x, y] ) => { const m = draw!.pick( r.left + x, r.top + y ); return m == null ? null : m.kind == "face" ? whole( m.name ) : m.kind; } );
    },
    unlight() { rays!.unlight(); },
    // the theme changed: the part's and the background's colours, drawn again
    async colors( color : string, background : string ) { rays!.colors( color, background ); await frames(); },
};
