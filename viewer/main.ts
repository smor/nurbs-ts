import { createStage, linearColor } from "@nurbs-ts/draw-three";
import { EXAMPLES } from "./examples.js";
import { frame as frameOf } from "./frame.js";
import { ViewScene } from "../src/view/ViewScene.js";
import type { ViewSceneField, ViewSceneLayer, ViewSceneRead } from "../src/view/ViewScene.js";
import type { Scene } from "../src/scene/Scene.js";

declare const WORKER_SOURCE : string;

// The worker posts a view as a glTF scene (#194, D-13): ViewScene.read turns it back into the arrays drawn here
type Field = ViewSceneField;
type Layer = ViewSceneLayer;
interface ViewReply { id : number; ok : boolean; message? : string; ms : number; solid? : boolean; scene? : Scene }
interface StepMsg { id : number; ok : true; step : string; name : string }

const $ = (id : string) => document.getElementById( id )!;
const GROUPS = ["Curves", "Surfaces", "B-reps", "Meshes"] as const;

// ---------- the 3D view ----------
// drawn by the drawing adapter (#195): a light that follows the camera, damped orbit controls, a frame drawn every frame
let stripes = 12;
const canvas = $( "view" ) as HTMLCanvasElement;
const view3d = createStage( canvas, { maxPixelRatio : 2, fov : 35, near : 0.1, far : 20000, damping : true, light : { kind : "camera", intensity : 1.2 }, stripes } );

// ---------- colour maps ----------
// diverging (blue - white - red) for signed fields such as curvature; sequential (orange - teal) for thickness
const DIVERGING = ["#2f5fb3", "#8fb0e0", "#f3f4f4", "#e8a08a", "#b8322a"];
const SEQUENTIAL = ["#c2410c", "#f59e0b", "#e8e3c8", "#7cc4b8", "#1f6f6a"];
// A colour of the page as three.js reads it (linear sRGB), parsed once: the drawing parses a CSS string with regular
// expressions, and paint() colours every vertex of a mesh, so parsing there cost milliseconds an example (3 ms of the
// sphere's 17 ms, #194)
type RGB = [number, number, number];
const COLOURS = new Map<string, RGB>();
const colour = ( css : string ) : RGB => {
    let c = COLOURS.get( css );
    if (c == null) { c = linearColor( css ); COLOURS.set( css, c ); }
    return c;
};
// copy a colour into `out`, and move `out` towards another by `t` (THREE.Color's copy and lerp, in the same order)
const copy = ( out : RGB, c : RGB ) : RGB => { out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; return out; };
const lerp = ( out : RGB, c : RGB, t : number ) : RGB => {
    out[0] += (c[0] - out[0]) * t; out[1] += (c[1] - out[1]) * t; out[2] += (c[2] - out[2]) * t;
    return out;
};
function ramp( stops : Array<string>, t : number, out : RGB ) {
    t = Math.min( 1, Math.max( 0, t ) ) * (stops.length - 1);
    const i = Math.min( stops.length - 2, Math.floor( t ) );
    return lerp( copy( out, colour( stops[i] ) ), colour( stops[i + 1] ), t - i );
}
function range( f : Field ) : [number, number] {
    const v = Array.from( f.values ).filter( x => isFinite( x ) ).sort( (a, b) => a - b );
    if (v.length == 0) return [0, 1];
    const q = (p : number) => v[Math.min( v.length - 1, Math.floor( p * v.length ) )];
    if (f.symmetric) {
        const m = Math.max( Math.abs( q( 0.02 ) ), Math.abs( q( 0.98 ) ), 1e-12 );
        // constant-sign fields (a sphere) keep their sign on one side of white
        return [-m, m];
    }
    const lo = q( 0.01 ), hi = q( 0.95 );
    return [lo, hi > lo ? hi : lo + 1];
}
const ITEM_COLORS = ["#8fb8c9", "#b9c99a", "#d9b48f", "#a9a3cf", "#9cc9b4", "#cfa3b5", "#c9c28f", "#93b0d6", "#c7b199", "#a6c3c7"];
const FILLET_COLOR = "#e3c15a";

// ---------- state ----------
// the view on show, with how long the worker took and whether it can be written as STEP
let view : (ViewSceneRead & { ms : number, solid : boolean }) | null = null;
let group : typeof GROUPS[number] = "B-reps";
let example = "mug";
let colourMode = "";
let picked = -1;
const layerVisible = new Map<string, boolean>();
// (each layer is drawn under its name; the picked item's overlay under "overlay <n>")
let pickMesh : { id : string, layer : Layer } | null = null;
let overlays = 0;

// a line or point layer, drawn under this id (the drawing keeps one material per colour, opacity and kind: a material
// disposed with its last object frees its compiled shader program, which cost 9 ms of the sphere's 17 ms, #194)
function drawLines( id : string, l : Layer, layer : "main" | "overlay", opacity = 1 ) {
    view3d.lines( id, layer, { kind : l.kind == "points" ? "points" : "segments", position : l.pos, index : l.idx ?? undefined, color : l.color, dashed : l.dashed, opacity } );
}

// a mesh layer, unwelded so each triangle can take its item's colour. With the surface's exact normals (NURBS and
// B-reps) the shading shows the surface itself; without them (plain meshes), creased normals keep sharp edges sharp.
function drawMesh( id : string, l : Layer ) {
    const idx = l.idx!;
    const n = idx.length;
    const pos = new Float32Array( n * 3 );
    for (let k = 0; k < n; k++) { const i = idx[k]; pos[3 * k] = l.pos[3 * i]; pos[3 * k + 1] = l.pos[3 * i + 1]; pos[3 * k + 2] = l.pos[3 * i + 2]; }
    let nrm : Float32Array | undefined;
    if (l.nrm) {
        nrm = new Float32Array( n * 3 );
        for (let k = 0; k < n; k++) { const i = idx[k]; nrm[3 * k] = l.nrm[3 * i]; nrm[3 * k + 1] = l.nrm[3 * i + 1]; nrm[3 * k + 2] = l.nrm[3 * i + 2]; }
    }
    view3d.mesh( id, "main", { position : pos, normal : nrm, crease : nrm ? undefined : Math.PI / 6, colors : true }, { kind : "shaded" } );
}

// ---------- surface analysis shading ----------
// "studio": physically based shading in a soft room. "zebra": reflection lines, the reflection of an environment
// of parallel stripes; they move with the view, and their continuity across a seam reads off the seam's continuity
// (stripes break: G0, position only; kink: G1, tangent; flow smoothly: G2, curvature). "isophotes": lines of equal
// angle between the normal and a fixed light, fixed to the object, the same test without the view dependence.
// (the shaders are the drawing's, packages/draw-three/src/Shading.ts; every mesh shares the material of its shading)
let shading : "studio" | "zebra" | "isophotes" = "studio";
function applyShading() {
    view3d.shading( shading );
    ($( "colourRow" ) as HTMLElement).style.display = shading == "studio" ? "" : "none";
    ($( "stripesRow" ) as HTMLElement).style.display = shading == "studio" ? "none" : "";
    if (shading == "studio") paint(); else $( "legend" ).style.display = "none";
}

function paint() {
    if (!view || !pickMesh) { $( "legend" ).style.display = "none"; return; }
    const l = pickMesh.layer, idx = l.idx!;
    const col = new Float32Array( 3 * idx.length );
    const c : RGB = [0, 0, 0];
    const field = colourMode != "" && colourMode != "items" ? l.fields[colourMode] : null;
    let lo = 0, hi = 1;
    if (field) {
        [lo, hi] = range( field );
        $( "legend" ).style.display = "block";
        $( "legendName" ).textContent = colourMode[0].toUpperCase() + colourMode.slice( 1 ) + (field.unit ? " (" + field.unit + ")" : "");
        ($( "legendBar" ) as HTMLElement).style.background = "linear-gradient(90deg," + (field.symmetric ? DIVERGING : SEQUENTIAL).join( "," ) + ")";
        $( "legendMin" ).textContent = fmt( lo ); $( "legendMax" ).textContent = fmt( hi );
    } else $( "legend" ).style.display = "none";
    const base = linearColor( l.color );
    for (let k = 0; k < idx.length; k++) {
        const tri = Math.floor( k / 3 );
        const item = l.pick ? l.pick[tri] : -1;
        if (field) {
            const v = field.values[idx[k]];
            if (!isFinite( v )) copy( c, colour( "#9aa3a8" ) );
            else ramp( field.symmetric ? DIVERGING : SEQUENTIAL, (v - lo) / (hi - lo), c );
        } else if (colourMode == "items" && item >= 0 && view.items[item]) {
            copy( c, colour( view.items[item].type == "Fillet face" ? FILLET_COLOR : ITEM_COLORS[item % ITEM_COLORS.length] ) );
        } else copy( c, base );
        if (picked >= 0 && item == picked) lerp( c, colour( "#1f6f6a" ), 0.45 );
        col[3 * k] = c[0]; col[3 * k + 1] = c[1]; col[3 * k + 2] = c[2];
    }
    view3d.colors( pickMesh.id, col );
}

function fmt( x : number ) {
    const a = Math.abs( x );
    return a != 0 && (a < 1e-3 || a >= 1e5) ? x.toExponential( 2 ) : String( Math.round( x * 1000 ) / 1000 );
}

function show( v : ViewSceneRead & { ms : number, solid : boolean } ) {
    view = v; picked = -1;
    view3d.clear( "main" ); view3d.clear( "overlay" ); pickMesh = null;
    for (const l of v.layers) {
        if (l.kind == "mesh") drawMesh( l.name, l ); else drawLines( l.name, l, "main" );
        if (l.kind == "mesh" && !pickMesh) pickMesh = { id : l.name, layer : l };
        const key = v.kind + ":" + l.name;
        view3d.show( l.name, layerVisible.has( key ) ? layerVisible.get( key )! : l.visible );
    }
    // colour choices: the mesh's fields, and per-face colours for a B-rep
    const sel = $( "colour" ) as HTMLSelectElement;
    sel.innerHTML = "";
    const opts : Array<[string, string]> = [];
    if (pickMesh) {
        if (pickMesh.layer.itemColors) opts.push( ["items", "By face (fillets in gold)"] );
        for (const k in pickMesh.layer.fields) opts.push( [k, k[0].toUpperCase() + k.slice( 1 )] );
        opts.push( ["", "Plain"] );
    } else opts.push( ["", "Plain"] );
    for (const [k, label] of opts) { const o = document.createElement( "option" ); o.value = k; o.textContent = label; sel.append( o ); }
    colourMode = opts[0][0];
    sel.value = colourMode;
    sel.disabled = opts.length < 2;
    paint();
    renderLayers();
    renderFacts();
    renderPicked();
    frame();
}

function renderLayers() {
    const box = $( "layers" );
    box.innerHTML = "";
    if (!view) return;
    for (const l of view.layers) {
        const lab = document.createElement( "label" );
        const cb = document.createElement( "input" );
        cb.type = "checkbox"; cb.checked = view3d.shown( l.name );
        cb.onchange = () => { view3d.show( l.name, cb.checked ); layerVisible.set( view!.kind + ":" + l.name, cb.checked ); };
        const sw = document.createElement( "span" );
        sw.className = "sw" + (l.dashed ? " dash" : "") + (l.kind == "points" ? " dot" : "");
        sw.style.background = l.color; sw.style.color = l.color;
        const count = l.kind == "points" ? l.pos.length / 3 : l.kind == "lines" ? (l.idx ? l.idx.length / 2 : 0) : (l.idx ? l.idx.length / 3 : 0);
        const name = document.createElement( "span" );
        name.textContent = l.name;
        const n = document.createElement( "span" );
        n.style.cssText = "margin-left:auto;color:var(--soft);font-size:12px;font-variant-numeric:tabular-nums";
        n.textContent = count == 0 ? "none" : String( count );
        lab.append( cb, sw, name, n );
        box.append( lab );
    }
}

function dl( el : HTMLElement, facts : Array<[string, string]> ) {
    el.innerHTML = "";
    for (const [k, v] of facts) {
        const dt = document.createElement( "dt" ), dd = document.createElement( "dd" );
        dt.textContent = k; dd.textContent = v;
        el.append( dt, dd );
    }
}

function renderFacts() {
    if (!view) return;
    $( "factsTitle" ).textContent = view.title;
    dl( $( "facts" ), view.facts.concat( [["Built in", Math.round( view.ms ) + " ms"]] ) );
}

function renderPicked() {
    view3d.clear( "overlay" );
    const card = $( "picked" );
    if (!view || picked < 0 || !view.items[picked]) { card.style.display = "none"; return; }
    const it = view.items[picked];
    card.style.display = "block";
    $( "pickedName" ).textContent = it.label;
    $( "pickedType" ).textContent = it.type + (view.kind == "brep" ? ": its whole surface's control net and knot lines are drawn" : "");
    dl( $( "pickedFacts" ), it.facts );
    for (const l of it.overlay) drawLines( "overlay " + String( ++overlays ), l, "overlay", 0.9 );
}

// the camera from the sphere round the drawn layers (viewer/frame.ts)
function frame() {
    const bs = view3d.layerSphere( "main" );
    if (bs == null) return;
    view3d.camera( frameOf( bs, view3d.fov(), view3d.aspect() ) );
}

// ---------- picking ----------
let down : { x : number, y : number } | null = null;
canvas.addEventListener( "pointerdown", e => { down = { x : e.clientX, y : e.clientY }; } );
canvas.addEventListener( "pointerup", e => {
    if (!down || Math.hypot( e.clientX - down.x, e.clientY - down.y ) > 4 || !view || !pickMesh || !pickMesh.layer.pick || view.items.length == 0) return;
    const hit = view3d.pick( pickMesh.id, e.clientX, e.clientY );
    const next = hit ? pickMesh.layer.pick[hit.triangle] : -1;
    picked = next == picked ? -1 : next;
    paint(); renderPicked();
} );

// ---------- worker ----------
const worker = new Worker( URL.createObjectURL( new Blob( [WORKER_SOURCE], { type : "text/javascript" } ) ) );
let seq = 0;
function status( text : string, state : string ) { $( "status" ).textContent = text; $( "status" ).dataset.state = state; }
function load( ex : string ) {
    example = ex;
    const e = EXAMPLES.find( x => x.id == ex )!;
    $( "note" ).textContent = e.note;
    status( "Building " + e.name.toLowerCase() + "…", "busy" );
    worker.postMessage( { id : ++seq, example : ex } );
    try { localStorage.setItem( "verb-viewer", JSON.stringify( { example : ex } ) ); } catch (err) { /* ignore */ }
}
function loadFile( f : File ) {
    status( "Reading " + f.name + "…", "busy" );
    $( "note" ).textContent = "Your file " + f.name + ", read in this browser.";
    f.arrayBuffer().then( data => worker.postMessage( { id : ++seq, file : { name : f.name, data } }, [data] ) );
}
let stepSeq = -1;
function downloadStep() {
    if (!view || !view.solid) return;
    stepSeq = ++seq;
    status( "Writing STEP…", "busy" );
    worker.postMessage( { id : stepSeq, step : true } );
}
worker.onmessage = (e : MessageEvent) => {
    if (e.data.id == stepSeq) {
        stepSeq = -1;
        if (!e.data.ok) { status( "Can't write STEP: " + e.data.message, "bad" ); return; }
        const s = e.data as StepMsg;
        const a = document.createElement( "a" );
        a.href = URL.createObjectURL( new Blob( [s.step], { type : "application/step" } ) );
        a.download = s.name.toLowerCase().replace( /[^a-z0-9]+/g, "-" ).replace( /^-|-$/g, "" ) + ".step";
        a.click();
        setTimeout( () => URL.revokeObjectURL( a.href ), 1000 );
        status( "Saved " + a.download + ": a closed solid of trimmed NURBS faces.", "good" );
        return;
    }
    const r = e.data as ViewReply;
    if (r.id != seq) return;
    $( "stepRow" ).style.display = r.ok && r.solid ? "" : "none";
    if (!r.ok) { status( "Can't show this: " + r.message, "bad" ); return; }
    let v : ViewSceneRead;
    try {
        if (r.scene == null) throw new Error( "the worker sent no scene" );
        v = ViewScene.read( r.scene );
    } catch (err) { status( "Can't show this: " + String( (err as Error).message ?? err ), "bad" ); return; }
    show( { ...v, ms : r.ms, solid : r.solid === true } );
    const hint = v.items.length > 0 ? " Click a face to inspect it." : "";
    status( v.title + "." + hint, "good" );
};

// ---------- controls ----------
function renderGroups() {
    const nav = $( "groups" );
    nav.innerHTML = "";
    for (const g of GROUPS) {
        const b = document.createElement( "button" );
        b.textContent = g; b.setAttribute( "aria-pressed", String( g == group ) );
        b.onclick = () => { group = g; renderGroups(); renderExamples(); load( EXAMPLES.find( x => x.group == g )!.id ); };
        nav.append( b );
    }
}
function renderExamples() {
    const sel = $( "example" ) as HTMLSelectElement;
    sel.innerHTML = "";
    for (const e of EXAMPLES.filter( x => x.group == group )) {
        const o = document.createElement( "option" ); o.value = e.id; o.textContent = e.name; sel.append( o );
    }
    sel.value = example;
}
($( "example" ) as HTMLSelectElement).onchange = e => load( (e.target as HTMLSelectElement).value );
($( "shading" ) as HTMLSelectElement).onchange = e => { shading = (e.target as HTMLSelectElement).value as typeof shading; applyShading(); };
($( "across" ) as HTMLSelectElement).onchange = e => { view3d.across( (e.target as HTMLSelectElement).value == "horizontal" ); };
($( "stripes" ) as HTMLInputElement).oninput = e => { stripes = +(e.target as HTMLInputElement).value; view3d.stripes( stripes ); };
($( "colour" ) as HTMLSelectElement).onchange = e => { colourMode = (e.target as HTMLSelectElement).value; paint(); };
$( "recenter" ).onclick = () => frame();
$( "step" ).onclick = () => downloadStep();
$( "open" ).onclick = () => ($( "file" ) as HTMLInputElement).click();
($( "file" ) as HTMLInputElement).onchange = e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) loadFile( f ); };
const stage = $( "stage" );
stage.addEventListener( "dragover", e => { e.preventDefault(); stage.classList.add( "drag" ); } );
stage.addEventListener( "dragleave", () => stage.classList.remove( "drag" ) );
stage.addEventListener( "drop", e => { e.preventDefault(); stage.classList.remove( "drag" ); const f = e.dataTransfer?.files[0]; if (f) loadFile( f ); } );

try {
    const saved = JSON.parse( localStorage.getItem( "verb-viewer" ) ?? "null" );
    if (saved && EXAMPLES.some( x => x.id == saved.example )) example = saved.example;
} catch (err) { /* storage unavailable */ }
group = EXAMPLES.find( x => x.id == example )!.group;
renderGroups(); renderExamples(); load( example );
