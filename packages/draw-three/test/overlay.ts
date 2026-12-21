// The page of testViewAdapter.cjs (#650, slice 1): the overlay layer's labels and hover (editor/overlay/), driven once by a
// stub adapter written here with plain numbers, and once by main's mesh view as an adapter (`meshAdapter` of
// `createDrawing`). Exposes `window.t`.
import { createDrawing, meshAdapter } from "../src/index.js";
import type { DrawCamera, DrawLabel, DrawPick, DrawVec, ViewAdapter, ViewPoint } from "../src/index.js";
import { FOV, TAN_HALF_FOV } from "../../../editor/fit.js";
import { createLabels } from "../../../editor/overlay/labels.js";
import { watchHover } from "../../../editor/overlay/hover.js";

const el = document.getElementById( "host" )!;
const draw = createDrawing( el, { maxPixelRatio : 2, exposure : 1.05, fov : FOV, tanHalfFov : TAN_HALF_FOV, solid : { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 } } );
const mesh = meshAdapter( draw );
const meshLabels = createLabels( el, mesh, "labels" );

// the stub: a view of 400 by 300 CSS pixels whose projection is a table the spec fills, keyed by the point's coordinates
const stubHost = document.createElement( "div" );
stubHost.style.cssText = "position:absolute;left:0;top:0;width:400px;height:300px";
document.body.appendChild( stubHost );
let table : { [key : string] : ViewPoint } = {};
const frames = new Set<() => void>();
const calls : Array<string> = [];
let stubPick : DrawPick | null = null;
const stub : ViewAdapter = {
    id : "stub",
    label : "Stub",
    capabilities : () => ({ shadings : ["studio"], picks : ["face"], shelf : false, previews : false }),
    camera : () : DrawCamera => ({ position : [0, -100, 0], target : [0, 0, 0], near : 1, far : 1000 }),
    project : ( at : DrawVec ) : ViewPoint => { calls.push( "project" ); return table[at.join( "," )] ?? { x : 0, y : 0, depth : 2, visible : false }; },
    size : () => ({ width : 400, height : 300 }),
    pick : ( x, y ) => { calls.push( `pick ${String( x )} ${String( y )}` ); return stubPick; },
    unlight : () => { calls.push( "unlight" ); },
    onFrame : listener => { frames.add( listener ); return () => { frames.delete( listener ); }; },
    fallback : () => null,
};
const stubLabels = createLabels( stubHost, stub, "labels" );
const hovered : Array<{ pick : DrawPick | null, x : number, y : number }> = [];
let blocked = false;
watchHover( stubHost, stub, { blocked : () => blocked, onHover : ( pick, x, y ) => { hovered.push( { pick, x, y } ); } } );

// each label of a layer: its text, its box relative to the layer's box, its display and stacking
const read = ( layer : HTMLElement ) => {
    const L = layer.getBoundingClientRect();
    return [...layer.querySelectorAll<HTMLElement>( "div" )].map( e => {
        const r = e.getBoundingClientRect();
        return { text : e.firstChild?.textContent ?? "", left : r.left - L.left, right : r.right - L.left, top : r.top - L.top, bottom : r.bottom - L.top,
            display : e.style.display, zIndex : e.style.zIndex };
    } );
};

(window as unknown as { t : unknown }).t = {
    // the stub's table, the labels, and frames drawn
    stub( points : { [key : string] : ViewPoint }, labels : Array<DrawLabel>, show : boolean, frameCount : number ) {
        table = points;
        stubLabels.set( labels );
        stubLabels.show( show );
        for (let i = 0; i < frameCount; i++) for (const f of [...frames]) f();
        return { labels : read( stubLabels.element ), layer : { width : stubLabels.element.style.width, height : stubLabels.element.style.height }, calls : calls.splice( 0 ) };
    },
    stubTable( points : { [key : string] : ViewPoint } ) { table = points; for (const f of [...frames]) f(); return read( stubLabels.element ); },
    // the pointer over the stub's view, as a person moves it: moves (one with a button held), a leave
    hover( pick : DrawPick | null, block : boolean ) {
        stubPick = pick; blocked = block; hovered.length = 0;
        const r = stubHost.getBoundingClientRect();
        stubHost.dispatchEvent( new PointerEvent( "pointermove", { bubbles : true, clientX : r.left + 120, clientY : r.top + 80, buttons : 0 } ) );
        stubHost.dispatchEvent( new PointerEvent( "pointermove", { bubbles : true, clientX : r.left + 130, clientY : r.top + 90, buttons : 1 } ) );
        stubHost.dispatchEvent( new PointerEvent( "pointerleave", { bubbles : false } ) );
        return { hovered : hovered.slice(), calls : calls.splice( 0 ), origin : [r.left, r.top] };
    },
    // the mesh view: the camera put there, the labels shown, a frame drawn; each label's box, and the adapter's projection
    // of each label's point
    mesh( camera : DrawCamera, labels : Array<DrawLabel> ) {
        draw.camera( camera );
        meshLabels.set( labels );
        meshLabels.show( true );
        draw.render();
        return { labels : read( meshLabels.element ), projected : labels.map( l => mesh.project( l.at ) ), size : mesh.size(), camera : mesh.camera(),
            capabilities : mesh.capabilities(), frozen : Object.isFrozen( mesh.capabilities() ) && Object.isFrozen( mesh.capabilities().shadings ), id : mesh.id, label : mesh.label };
    },
};
