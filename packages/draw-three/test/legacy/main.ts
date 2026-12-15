// main's 3D view at 5fd6d79 (editor/main.tsx, Viewport, lines 617-724), as it was: see README.md. Everything is made when
// the page loads, in main's order (the CSS labels renderer included), and the view is sized and drawn once empty, as main's
// effect did; `draw` then does what main's effects did when a result arrived: the solid in its looks, the camera framed, the
// previews. Left out: React, the shelf's layout, the hover readout and the theme listeners. Exposes `window.view`.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { dress } from "./looks.js";
import { geometryOf, light } from "./geometry.js";
import { fit as frozenFit } from "./fit.js";
import { buildPreviews, setResolution, scaleMarks, pickPreview, light as lightPreview } from "./previews.js";
import { revive } from "../revive.js";
import type { Spec, ShelfData } from "../revive.js";
import { reviveShelf } from "../revive.js";

const el = document.getElementById( "host" )!;
const renderer = new THREE.WebGLRenderer( { antialias : true, alpha : true } );
renderer.setPixelRatio( Math.min( devicePixelRatio, 2 ) );
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
el.appendChild( renderer.domElement );
const css = new CSS2DRenderer();
css.domElement.className = "labels";
el.appendChild( css.domElement );
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator( renderer ).fromScene( new RoomEnvironment(), 0.04 ).texture;
const camera = new THREE.PerspectiveCamera( 35, 1, 1, 5000 );
camera.up.set( 0, 0, 1 ); camera.position.set( 110, -150, 110 );
const controls = new OrbitControls( camera, renderer.domElement );
// main read --solid from the page; this page sets none, so main's fallback colour
const colour = getComputedStyle( document.documentElement ).getPropertyValue( "--solid" ).trim() || "#8fa7bf";
const material = new THREE.MeshStandardMaterial( { color : colour, metalness : 0.15, roughness : 0.45, vertexColors : true } );
// The one change since 5fd6d79 (#468): main started the solid on a bare BufferGeometry, so three.js compiled the plain
// material with flat shading and the engine's exact normals were never drawn. Both sides start on a geometry with a
// normal attribute now, as packages/draw-three/src/View.ts does, so the pairs still compare the same drawing.
const start = new THREE.BufferGeometry();
start.setAttribute( "position", new THREE.BufferAttribute( new Float32Array( 0 ), 3 ) );
start.setAttribute( "normal", new THREE.BufferAttribute( new Float32Array( 0 ), 3 ) );
const mesh = new THREE.Mesh( start, material );
const shelf = new THREE.Group(), labels = new THREE.Group();
scene.add( mesh, shelf, labels );
const previews = new THREE.Group();
scene.add( previews );
let drawn : THREE.Group | null = null;
const grid = new THREE.GridHelper( 200, 20, 0x888888, 0x888888 );
grid.rotation.x = Math.PI / 2;
const gm = grid.material as THREE.Material; gm.opacity = 0.18; gm.transparent = true;
scene.add( grid );
const render = () => {
    grid.visible = mesh.visible;
    scaleMarks( previews, camera, el.clientHeight );
    renderer.render( scene, camera );
    css.render( scene, camera );
};
const resize = () => {
    const w = el.clientWidth, h = el.clientHeight;
    renderer.setSize( w, h ); css.setSize( w, h );
    if (drawn != null) setResolution( drawn, w, h, renderer.getPixelRatio() );
    camera.aspect = w / Math.max( h, 1 ); camera.updateProjectionMatrix(); render();
};
const ro = new ResizeObserver( resize ); ro.observe( el );
controls.addEventListener( "change", render );
const fit = ( o : THREE.Object3D, front : boolean ) => frozenFit( camera, controls, o, front );
const ray = new THREE.Raycaster();
const pick = ( x : number, y : number ) : string | null => {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera( new THREE.Vector2( (x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1 ), camera );
    if (shelf.visible) { const hit = ray.intersectObjects( shelf.children, false )[0]; return hit ? "piece " + hit.object.name : null; }
    const hit = ray.intersectObject( mesh, false )[0], g = mesh.geometry, u = g.userData as { face? : Uint32Array, names? : Array<string> };
    const value = drawn == null ? null : pickPreview( drawn, ray, hit?.distance ?? Infinity );
    if (drawn != null) lightPreview( drawn, value );
    const f = value == null && hit?.faceIndex != null && u.face != null ? u.face[hit.faceIndex] : -1;
    light( g, f );
    render();
    return value != null ? "preview " + value.name : f >= 0 ? "face " + u.names![f] : null;
};
// main's shelf effect on mount, with the one solid shown
mesh.visible = true; shelf.visible = false; labels.visible = false; previews.visible = true;
resize();

(window as unknown as { view : unknown }).view = {
    draw( raw : Spec ) {
        const s = revive( raw );
        // main's solid effect: the result's geometry in its looks, framed once, drawn
        const g = geometryOf( s.part as never );
        mesh.geometry.dispose(); mesh.geometry = g;
        mesh.material = dress( g, s.looks, material, s.plain );
        fit( mesh, false );
        render();
        // main's previews effect (setPreviews)
        if (s.values.length > 0) {
            const next = buildPreviews( s.values as never, s.tokens, { width : el.clientWidth, height : el.clientHeight, pixelRatio : renderer.getPixelRatio() } );
            drawn = next; previews.add( next );
            render();
        }
    },
    // main's shelf effect (lines 733-768) with every piece new: the pieces in their looks, moved where the layout puts
    // them, the labels of the rows and columns, framed from the front, drawn
    shelf( raw : ShelfData ) {
        const d = reviveShelf( raw );
        mesh.visible = false; shelf.visible = true; labels.visible = true; previews.visible = false;
        for (const p of d.pieces) {
            const g = geometryOf( p.part as never );
            const piece = new THREE.Mesh( g, dress( g, p.looks, material, d.plain ) );
            piece.name = p.name;
            shelf.add( piece );
        }
        const L = d.layout;
        for (const c of shelf.children) { const m = L.move[c.name]; if (m != null) c.position.set( m[0], m[1], m[2] ); }
        for (const c of [...labels.children]) { labels.remove( c ); (c as CSS2DObject).element.remove(); }
        const label = ( text : string, note : string | undefined, cls : string, x : number, z : number ) => {
            const div = document.createElement( "div" );
            div.className = "shelf-label " + cls;
            div.textContent = text;
            if (note) { const s = document.createElement( "small" ); s.textContent = note; div.appendChild( s ); }
            const o = new CSS2DObject( div );
            if (cls == "row") o.center.set( 1, 0.5 );
            o.position.set( x, 0, z );
            labels.add( o );
        };
        const pad = Math.max( 10, 0.04 * L.size[0] );
        for (const r of L.rows) if (r.label) label( r.label, r.note, "row", -pad, r.z + r.height / 2 );
        for (const c of L.columns) if (c.label) label( c.label, undefined, "col", c.x + c.width / 2, pad * 0.6 );
        fit( shelf, true );
        render();
    },
    pick,
    render,
};
