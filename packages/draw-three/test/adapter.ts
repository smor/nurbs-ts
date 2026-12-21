// The adapter's side of the drawing specs (#195): the same data as legacy/main.ts, drawn through createDrawing and
// framed by the editor's fit (editor/fit.ts). Since #650, as in the editor: the shelf's labels are the overlay layer's
// (editor/overlay/labels.ts), placed from the mesh adapter's camera, and the pick goes through the mesh adapter. Exposes
// `window.view`.
import { createDrawing, meshAdapter } from "../src/index.js";
import type { Drawing } from "../src/index.js";
import { FOV, TAN_HALF_FOV, fitCamera } from "../../../editor/fit.js";
import { revive } from "./revive.js";
import type { Spec, ShelfData } from "./revive.js";
import { reviveShelf } from "./revive.js";
import type { DrawLabel } from "../src/index.js";
import { createLabels } from "../../../editor/overlay/labels.js";

const el = document.getElementById( "host" )!;
// made when the page loads, as the editor makes its view; main's fallback colour for the plain solid (the page sets no --solid)
const draw : Drawing = createDrawing( el, { maxPixelRatio : 2, exposure : 1.05, fov : FOV, tanHalfFov : TAN_HALF_FOV,
    solid : { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 } } );
const adapter = meshAdapter( draw );
const overlayLabels = createLabels( el, adapter, "labels" );
// the programs WebGL links, counted from the page's load (three.js links one for each program it compiles)
let linked = 0;
const link = WebGL2RenderingContext.prototype.linkProgram;
WebGL2RenderingContext.prototype.linkProgram = function ( this : WebGL2RenderingContext, p : WebGLProgram ) { linked++; link.call( this, p ); };
// the last spec drawn (its previews drawn again by `redrawPreviews`)
let last : ReturnType<typeof revive> | null = null;

(window as unknown as { view : unknown }).view = {
    // as the editor does when a result arrives: the solid in its looks, framed, drawn; then the previews, drawn
    draw( raw : Spec ) {
        const s = revive( raw );
        last = s;
        draw.solid( s.part, s.looks, s.plain );
        const sphere = draw.sphere( "solid" );
        if (sphere != null) draw.camera( fitCamera( sphere, draw.aspect(), false ) );
        draw.render();
        if (s.values.length > 0) { draw.previews( s.values, s.tokens ); draw.render(); }
    },
    // as the editor's shelf effect does with every piece new (editor/main.tsx): the pieces put and placed, the labels, the
    // camera framed from the front, drawn
    shelf( raw : ShelfData ) {
        const d = reviveShelf( raw );
        overlayLabels.show( true );
        draw.showShelf( true );
        for (const p of d.pieces) draw.putPiece( p.name, p.part, p.looks, d.plain );
        const L = d.layout;
        for (const name of draw.pieces()) { const m = L.move[name]; if (m != null) draw.placePiece( name, m ); }
        const labels : Array<DrawLabel> = [];
        const pad = Math.max( 10, 0.04 * L.size[0] );
        for (const r of L.rows) if (r.label) labels.push( { text : r.label, ...(r.note ? { note : r.note } : {}), className : "shelf-label row", at : [-pad, 0, r.z + r.height / 2], anchor : "end" } );
        for (const c of L.columns) if (c.label) labels.push( { text : c.label, className : "shelf-label col", at : [c.x + c.width / 2, 0, pad * 0.6], anchor : "center" } );
        overlayLabels.set( labels );
        const sphere = draw.sphere( "shelf" );
        if (sphere != null) draw.camera( fitCamera( sphere, draw.aspect(), true ) );
        draw.render();
    },
    pick( x : number, y : number ) : string | null {
        const h = adapter.pick( x, y );
        return h == null ? null : h.kind == "preview" ? "preview " + h.value.name : h.kind + " " + h.name;
    },
    render() { draw.render(); },
    // the last spec's previews drawn anew `times` times, as the editor does at each build of a dragged value (the same
    // kinds of values, new objects): the programs linked meanwhile
    redrawPreviews( times : number ) : number {
        if (last == null) return -1;
        const before = linked;
        for (let k = 0; k < times; k++) { draw.previews( last.values, last.tokens ); draw.render(); }
        return linked - before;
    },
    // the picture toImage gives, as base64 RGBA bytes
    image() {
        const i = draw.toImage();
        let bin = "";
        for (let k = 0; k < i.data.length; k += 0x8000) bin += String.fromCharCode( ...i.data.subarray( k, k + 0x8000 ) );
        return { width : i.width, height : i.height, data : btoa( bin ) };
    },
};
