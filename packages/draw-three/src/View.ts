// The drawing (#195): the editor's 3D view, moved here as it was (editor/main.tsx's Viewport at 5fd6d79): three.js's
// WebGLRenderer with the editor's settings, the room environment, the grid, the camera and its orbit controls, the one
// solid, the shelf of pieces with their labels, and the previews. Everything that crosses `createDrawing`'s interface is
// plain data (Types.ts). Reference: the three.js r187 manual (https://threejs.org/docs/, WebGLRenderer, OrbitControls,
// CSS2DRenderer, Raycaster).
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { dress } from "./Looks.js";
import { buildPreviews, dispose as disposePreviews, light as lightPreview, pickPreview, scaleMarks, setResolution, setTanHalfFov } from "./Overlay.js";
import { geometryOf, light, partData } from "./Parts.js";
import { fitSpans } from "./Curves.js";
import type { DrawCamera, DrawImage, DrawingOptions, DrawLabel, DrawLook, DrawMaterial, DrawPart, DrawPick, DrawSphere, DrawTokens, DrawValue, DrawVec } from "./Types.js";

/** The editor's 3D view, drawn by three.js: what `createDrawing` returns. Every argument and result is plain data. */
export interface Drawing {
    /** Draws this part as the one solid (null: an empty solid), dressed in its looks; what a face without a look wears is `plain`. */
    solid( part : DrawPart | null, looks : Array<DrawLook> | undefined, plain : DrawMaterial ) : void;
    /** Puts a piece on the shelf under this name (replacing one of the same name), dressed in its looks. */
    putPiece( name : string, part : DrawPart, looks : Array<DrawLook> | undefined, plain : DrawMaterial ) : void;
    /** Takes a piece off the shelf. */
    removePiece( name : string ) : void;
    /** Moves a piece of the shelf to this place. */
    placePiece( name : string, at : DrawVec ) : void;
    /** The names of the pieces on the shelf, in the order they were put. */
    pieces() : Array<string>;
    /** Replaces the shelf's labels. */
    labels( list : Array<DrawLabel> ) : void;
    /** Shows the shelf (its pieces and labels) instead of the one solid and its previews, or the other way round. */
    showShelf( on : boolean ) : void;
    /** Replaces the previews with these values, drawn in these colours; returns how many values are drawn. */
    previews( values : ReadonlyArray<DrawValue>, tokens : DrawTokens ) : number;
    /** The sphere round the one solid, or round the shelf's pieces, where they are drawn; null when it is empty. */
    sphere( of : "solid" | "shelf" ) : DrawSphere | null;
    /** The width over the height of the view. */
    aspect() : number;
    /** Puts the camera there, turning round the target. */
    camera( view : DrawCamera ) : void;
    /**
     * Where the camera is now (the pointer turns it): its position, the target it turns round, and its near and far
     * planes. A drawing laid over this one (the editor's GPU preview, #497) takes it to draw from the same place.
     */
    currentCamera() : DrawCamera;
    /** What is under the pointer at these client coordinates, lit up (a preview, else a face); null for nothing. */
    pick( x : number, y : number ) : DrawPick | null;
    /** Lights nothing. */
    unlight() : void;
    /** Draws the view now. */
    render() : void;
    /** The picture on the screen: renders, then reads the drawing buffer. */
    toImage() : DrawImage;
    /** Frees the renderer and empties the host. */
    dispose() : void;
}

const vec = ( v : THREE.Vector3 ) : DrawVec => [v.x, v.y, v.z];

/**
 * Creates the editor's 3D view in `host`: a canvas and a labels layer the size of the host, redrawn when the host is
 * resized and when the pointer turns the view.
 *
 * @param host the element to draw in
 * @param options the editor's settings
 */
export function createDrawing( host : HTMLElement, options : DrawingOptions ) : Drawing {
    const el = host;
    const renderer = new THREE.WebGLRenderer( { antialias : true, alpha : true } );
    renderer.setPixelRatio( Math.min( devicePixelRatio, options.maxPixelRatio ) );
    // physical materials (looks) read best through a filmic curve
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = options.exposure;
    el.appendChild( renderer.domElement );
    const css = new CSS2DRenderer();
    css.domElement.className = options.labelsClass;
    el.appendChild( css.domElement );
    const scene = new THREE.Scene();
    scene.environment = new THREE.PMREMGenerator( renderer ).fromScene( new RoomEnvironment(), 0.04 ).texture;
    const camera = new THREE.PerspectiveCamera( options.fov, 1, 1, 5000 );
    setTanHalfFov( camera, options.tanHalfFov );
    camera.up.set( 0, 0, 1 ); camera.position.set( 110, -150, 110 );
    const controls = new OrbitControls( camera, renderer.domElement );
    const material = new THREE.MeshStandardMaterial( { color : options.solid.color, metalness : options.solid.metalness, roughness : options.solid.roughness, vertexColors : true } );
    // The solid starts on an empty part's geometry, which has a normal attribute, never on a bare BufferGeometry: three.js
    // compiles a lit material's program for the first geometry it draws with, turns flat shading on when that geometry has
    // no normal attribute (WebGLPrograms, `flatShading`), and does not compile again when a later geometry brings normals.
    // A bare geometry here drew every solid with one normal per triangle and ignored the engine's exact corner normals.
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material | Array<THREE.Material>>( geometryOf( null ), material );
    const shelf = new THREE.Group(), labelGroup = new THREE.Group();
    scene.add( mesh, shelf, labelGroup );
    // a drawing starts on the one solid: the shelf and its labels show once showShelf( true ) asks
    shelf.visible = false; labelGroup.visible = false;
    // the previewed values, drawn beside the solid (Overlay.ts); the solid, the shelf and the lights are not touched
    const previewGroup = new THREE.Group();
    scene.add( previewGroup );
    let drawn : THREE.Group | null = null;
    const grid = new THREE.GridHelper( 200, 20, 0x888888, 0x888888 );
    grid.rotation.x = Math.PI / 2;
    const gm = grid.material as THREE.Material; gm.opacity = 0.18; gm.transparent = true;
    scene.add( grid );
    const drawingBuffer = new THREE.Vector2();
    const render = () => {
        grid.visible = mesh.visible;
        scaleMarks( previewGroup, camera, el.clientHeight );
        // the exact curves' segments, planned for this camera so no chord sags a quarter of a pixel (#255)
        const size = renderer.getDrawingBufferSize( drawingBuffer );
        fitSpans( previewGroup, camera, size.x, size.y, renderer.getPixelRatio() );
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
    // a geometry and the materials its looks made
    const drop = ( g : THREE.BufferGeometry ) => { for (const m of (g.userData as { looks? : Array<THREE.Material> }).looks ?? []) m.dispose(); g.dispose(); };
    const plainOf = ( m : DrawMaterial ) : DrawMaterial => ({ color : m.color, roughness : m.roughness, metalness : m.metalness });
    const pieces = new Map<string, THREE.Mesh>();
    const ray = new THREE.Raycaster();
    const pick = ( x : number, y : number ) : DrawPick | null => {
        const r = renderer.domElement.getBoundingClientRect();
        ray.setFromCamera( new THREE.Vector2( (x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1 ), camera );
        if (shelf.visible) { const hit = ray.intersectObjects( shelf.children, false )[0]; return hit ? { kind : "piece", name : hit.object.name } : null; }
        const hit = ray.intersectObject( mesh, false )[0], g = mesh.geometry, u = partData( g );
        const value = drawn == null ? null : pickPreview( drawn, ray, hit?.distance ?? Infinity );
        if (drawn != null) lightPreview( drawn, value );
        const f = value == null && hit?.faceIndex != null && u != null ? u.face[hit.faceIndex] ?? -1 : -1;
        light( g, f );
        render();
        return value != null ? { kind : "preview", value } : f >= 0 && u != null ? { kind : "face", name : u.names[f] ?? "" } : null;
    };
    resize();
    return {
        solid( part, looks, plain ) {
            const g = geometryOf( part );
            drop( mesh.geometry ); mesh.geometry = g;
            mesh.material = dress( g, looks, material, plainOf( plain ) );
        },
        putPiece( name, part, looks, plain ) {
            const old = pieces.get( name );
            if (old != null) { drop( old.geometry ); shelf.remove( old ); }
            const g = geometryOf( part );
            const m = new THREE.Mesh( g, dress( g, looks, material, plainOf( plain ) ) );
            m.name = name;
            shelf.add( m );
            pieces.set( name, m );
        },
        removePiece( name ) {
            const m = pieces.get( name );
            if (m == null) return;
            drop( m.geometry ); shelf.remove( m ); pieces.delete( name );
        },
        placePiece( name, at ) { pieces.get( name )?.position.set( at[0], at[1], at[2] ); },
        pieces() { return shelf.children.map( c => c.name ); },
        labels( list ) {
            for (const c of [...labelGroup.children]) { labelGroup.remove( c ); if (c instanceof CSS2DObject) c.element.remove(); }
            for (const l of list) {
                const div = document.createElement( "div" );
                div.className = l.className;
                div.textContent = l.text;
                if (l.note != null && l.note != "") { const s = document.createElement( "small" ); s.textContent = l.note; div.appendChild( s ); }
                const o = new CSS2DObject( div );
                if (l.anchor == "end") o.center.set( 1, 0.5 );
                o.position.set( l.at[0], l.at[1], l.at[2] );
                labelGroup.add( o );
            }
        },
        showShelf( on ) { mesh.visible = !on; shelf.visible = on; labelGroup.visible = on; previewGroup.visible = !on; },
        previews( values, tokens ) {
            const next = buildPreviews( values, tokens, { width : el.clientWidth, height : el.clientHeight, pixelRatio : renderer.getPixelRatio() } );
            if (drawn != null) { previewGroup.remove( drawn ); disposePreviews( drawn ); }
            drawn = next; previewGroup.add( next );
            return (next.userData as { count : number }).count;
        },
        sphere( of ) {
            const s = new THREE.Box3().setFromObject( of == "solid" ? mesh : shelf ).getBoundingSphere( new THREE.Sphere() );
            return s.radius > 0 ? { center : vec( s.center ), radius : s.radius } : null;
        },
        aspect() { return camera.aspect; },
        camera( view ) {
            controls.target.set( view.target[0], view.target[1], view.target[2] );
            camera.position.set( view.position[0], view.position[1], view.position[2] );
            camera.near = view.near; camera.far = view.far; camera.updateProjectionMatrix();
            controls.update();
        },
        currentCamera() { return { position : vec( camera.position ), target : vec( controls.target ), near : camera.near, far : camera.far }; },
        pick,
        unlight() { if (drawn != null) lightPreview( drawn, null ); light( mesh.geometry, -1 ); render(); },
        render,
        toImage() {
            render();
            const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
            const raw = new Uint8Array( 4 * w * h ), data = new Uint8Array( 4 * w * h );
            gl.readPixels( 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw );
            for (let y = 0; y < h; y++) data.set( raw.subarray( 4 * w * (h - 1 - y), 4 * w * (h - y) ), 4 * w * y );
            return { width : w, height : h, data };
        },
        dispose() { ro.disconnect(); if (drawn != null) disposePreviews( drawn ); renderer.dispose(); el.innerHTML = ""; },
    };
}
