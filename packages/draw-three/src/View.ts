// The drawing (#195): the editor's 3D view, moved here as it was (editor/main.tsx's Viewport at 5fd6d79): three.js's
// WebGLRenderer with the editor's settings, the room environment, the grid, the camera and its orbit controls, the one
// solid, the shelf of pieces, and the previews. Everything that crosses `createDrawing`'s interface is plain data
// (Types.ts). Since #650 the shelf's labels are the overlay layer's (editor/overlay/labels.ts), which places them from
// `project`, computed as three's CSS2DRenderer computed it. Reference: the three.js r187 manual
// (https://threejs.org/docs/, WebGLRenderer, OrbitControls, CSS2DRenderer, Raycaster).
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { dress } from "./Looks.js";
import { createSvgAtlas, svgsOf } from "./SvgMotifs.js";
import { buildPreviews, dispose as disposePreviews, light as lightPreview, pickPreview, scaleMarks, setResolution, setTanHalfFov } from "./Overlay.js";
import { exactGeometryOf, geometryOf, light, partData } from "./Parts.js";
import { analysisMaterial, analysisMode, exactData, exactLit, exactUniforms } from "./ExactSurface.js";
import type { DrawShading, ExactData } from "./ExactSurface.js";
import { fitSpans } from "./Curves.js";
import type { DrawCamera, DrawImage, DrawingOptions, DrawLook, DrawMaterial, DrawPart, DrawPick, DrawSphere, DrawTokens, DrawValue, DrawVec } from "./Types.js";
import type { ViewPoint } from "./ViewAdapter.js";

/** The editor's 3D view, drawn by three.js: what `createDrawing` returns. Every argument and result is plain data. */
export interface Drawing {
    /** Draws this part as the one solid (null: an empty solid), dressed in its looks; what a face without a look wears is `plain`. */
    solid( part : DrawPart | null, looks : Array<DrawLook> | undefined, plain : DrawMaterial ) : void;
    /**
     * Shades the one solid so (#256): lit (`studio`, the default), zebra, mean curvature, or a data picture (`normals`,
     * `parameters`, see `DrawShading`). Where the part has exact data the shadings read the exact surfaces' normals and
     * curvature; elsewhere the mesh's normals (and no curvature). `stripes` sets the zebra's stripes (12),
     * `curvatureScale` the mean curvature, in 1/mm, drawn at full colour (0.1).
     */
    shading( mode : DrawShading, options? : { stripes? : number, curvatureScale? : number } ) : void;
    /** Puts a piece on the shelf under this name (replacing one of the same name), dressed in its looks. */
    putPiece( name : string, part : DrawPart, looks : Array<DrawLook> | undefined, plain : DrawMaterial ) : void;
    /** Takes a piece off the shelf. */
    removePiece( name : string ) : void;
    /** Moves a piece of the shelf to this place. */
    placePiece( name : string, at : DrawVec ) : void;
    /** The names of the pieces on the shelf, in the order they were put. */
    pieces() : Array<string>;
    /** Shows the shelf (its pieces) instead of the one solid and its previews, or the other way round. */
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
    /**
     * Where a model point falls on the view, in CSS pixels from its top left, by the camera as it is now and the size of
     * the last resize: the numbers three's CSS2DRenderer gave a label at that point (#650: the overlay places the labels
     * from them, on the same subpixel as before).
     */
    project( at : DrawVec ) : ViewPoint;
    /** The view's size in CSS pixels, as it was at the last resize. */
    size() : { width : number, height : number };
    /** Calls `listener` after each frame is drawn; returns the function that stops it. */
    onFrame( listener : () => void ) : () => void;
    /** What is under the pointer at these client coordinates, lit up (a preview, else a face); null for nothing. */
    pick( x : number, y : number ) : DrawPick | null;
    /** Lights nothing. */
    unlight() : void;
    /** Draws the view now. */
    render() : void;
    /**
     * The picture on the screen: renders, then reads the drawing buffer. `aliased` draws it again without antialiasing,
     * as the data pictures always are, so that each pixel shows the one surface point at its centre (the tests measure
     * the analysis views that way: an antialiased pixel can mix in a crack narrower than a pixel). The analysis views
     * and data pictures write their colours as they are; a lit view drawn `aliased` comes out in linear colours.
     */
    toImage( options? : { aliased? : boolean } ) : DrawImage;
    /**
     * Resolves once every SVG motif the looks drawn now wear is drawn, or known unreadable (the view is drawn again then),
     * with the atlas's cells in use, their side in pixels, and why it cannot draw (null when it can).
     */
    motifs() : Promise<{ cells : number, cell : number, failure : string | null }>;
    /** Frees the renderer and empties the host. */
    dispose() : void;
}

const vec = ( v : THREE.Vector3 ) : DrawVec => [v.x, v.y, v.z];
// the shadings whose pictures are numbers (#256)
const isData = ( s : DrawShading ) : boolean => s == "normals" || s == "parameters" || s == "faces";

/**
 * Creates the editor's 3D view in `host`: a canvas the size of the host, redrawn when the host is resized and when the
 * pointer turns the view.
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
    // the solid's shading (#256): its lit materials and the exact data on the GPU. The uniforms, the analysis material and
    // the exact copy of the plain material live as long as the view, so that a new part only changes the uniforms' values
    // and three.js never compiles their shaders again (disposing a material frees its program when no other uses it)
    const uniforms = exactUniforms(), analysis = analysisMaterial( uniforms );
    let studio : THREE.Material | Array<THREE.Material> = material, exact : ExactData | null = null, exactPlain : THREE.MeshStandardMaterial | null = null;
    let shadingMode : DrawShading = "studio";
    const shadingOptions = { stripes : 12, curvatureScale : 0.1 };
    const applyShading = () => {
        if (shadingMode == "studio") { mesh.material = studio; return; }
        const u = analysis.uniforms;
        if (u.mode != null) u.mode.value = analysisMode( shadingMode );
        if (u.stripes != null) u.stripes.value = shadingOptions.stripes;
        if (u.curvatureScale != null) u.curvatureScale.value = shadingOptions.curvatureScale;
        mesh.material = analysis;
    };
    const modelView = new THREE.Matrix4();
    // the exact normals are in the part's frame: the matrix that turns them into the camera's, before each draw
    mesh.onBeforeRender = ( _r, _s, cam ) => {
        const m = uniforms.exactNormalMatrix?.value as THREE.Matrix3 | undefined;
        if (exact != null && m != null) m.getNormalMatrix( modelView.multiplyMatrices( cam.matrixWorldInverse, mesh.matrixWorld ) );
    };
    const shelf = new THREE.Group();
    scene.add( mesh, shelf );
    // a drawing starts on the one solid: the shelf shows once showShelf( true ) asks
    shelf.visible = false;
    // the previewed values, drawn beside the solid (Overlay.ts); the solid, the shelf and the lights are not touched
    const previewGroup = new THREE.Group();
    scene.add( previewGroup );
    let drawn : THREE.Group | null = null;
    const grid = new THREE.GridHelper( 200, 20, 0x888888, 0x888888 );
    grid.rotation.x = Math.PI / 2;
    const gm = grid.material as THREE.Material; gm.opacity = 0.18; gm.transparent = true;
    scene.add( grid );
    const drawingBuffer = new THREE.Vector2();
    // what is told after each frame (the overlay layer places its labels then), and the view's size at the last resize
    const frameListeners = new Set<() => void>();
    let width = 0, height = 0;
    // the previews just replaced, until the next frame (`render`)
    let retired : THREE.Object3D | null = null;
    const render = () => {
        // (a data picture holds numbers: no grid is blended over them)
        grid.visible = mesh.visible && !isData( shadingMode );
        scaleMarks( previewGroup, camera, el.clientHeight );
        // the exact curves' segments, planned for this camera so no chord sags a quarter of a pixel (#255)
        const size = renderer.getDrawingBufferSize( drawingBuffer );
        fitSpans( previewGroup, camera, size.x, size.y, renderer.getPixelRatio() );
        renderer.render( scene, camera );
        // the previews replaced, freed once the new ones are drawn: their programs are then in use again, and three.js
        // keeps them (freed first, a program's last user gone, each build compiled the same programs anew: 30 to 100 ms
        // a build while a quick part's value is dragged, #650)
        if (retired != null) { disposePreviews( retired ); retired = null; }
        for (const f of [...frameListeners]) f();
    };
    const resize = () => {
        const w = el.clientWidth, h = el.clientHeight;
        renderer.setSize( w, h ); width = w; height = h;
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
    const viewProjection = new THREE.Matrix4(), projected = new THREE.Vector3();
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
    // the SVG motifs the looks draw, in this renderer's atlas; a motif read later draws the view again
    const svgAtlas = createSvgAtlas( renderer.capabilities.maxTextureSize, () => { render(); } );
    // the looks the solid and each piece of the shelf wear, whose SVG motifs alone the atlas holds
    let solidLooks : Array<DrawLook> | undefined;
    const pieceLooks = new Map<string, Array<DrawLook> | undefined>();
    const keepMotifs = () => { svgAtlas.keep( [solidLooks, ...pieceLooks.values()].flatMap( l => svgsOf( l ) ) ); };
    resize();
    return {
        solid( part, looks, plain ) {
            solidLooks = looks;
            keepMotifs();
            // the geometry first: it checks the exact data, so a part that does not fit leaves the view as it was
            const g = part?.exact != null ? exactGeometryOf( { ...part, exact : part.exact } ) : geometryOf( part );
            exact?.dispose();
            exact = part?.exact != null ? exactData( part.exact, uniforms ) : null;
            drop( mesh.geometry ); mesh.geometry = g;
            let dressed = dress( g, looks, material, plainOf( plain ), svgAtlas );
            if (exact != null) {
                // the exact normal in every lit material of this solid: the plain material's exact copy (made once, given
                // the plain material's values each time) and the looks' own materials, made for this geometry
                const lit = ( m : THREE.Material ) : THREE.Material => {
                    if (m === material) {
                        if (exactPlain == null) { exactPlain = material.clone(); exactLit( exactPlain, uniforms ); }
                        else exactPlain.copy( material );
                        return exactPlain;
                    }
                    if (m instanceof THREE.MeshStandardMaterial) exactLit( m, uniforms );
                    return m;
                };
                dressed = Array.isArray( dressed ) ? dressed.map( lit ) : lit( dressed );
            }
            studio = dressed;
            applyShading();
        },
        shading( mode, options ) {
            shadingMode = mode;
            if (options?.stripes != null) shadingOptions.stripes = options.stripes;
            if (options?.curvatureScale != null) shadingOptions.curvatureScale = options.curvatureScale;
            applyShading();
        },
        putPiece( name, part, looks, plain ) {
            pieceLooks.set( name, looks );
            keepMotifs();
            const old = pieces.get( name );
            if (old != null) { drop( old.geometry ); shelf.remove( old ); }
            const g = geometryOf( part );
            const m = new THREE.Mesh( g, dress( g, looks, material, plainOf( plain ), svgAtlas ) );
            m.name = name;
            shelf.add( m );
            pieces.set( name, m );
        },
        removePiece( name ) {
            const m = pieces.get( name );
            if (m == null) return;
            drop( m.geometry ); shelf.remove( m ); pieces.delete( name );
            pieceLooks.delete( name );
            keepMotifs();
        },
        placePiece( name, at ) { pieces.get( name )?.position.set( at[0], at[1], at[2] ); },
        pieces() { return shelf.children.map( c => c.name ); },
        showShelf( on ) { mesh.visible = !on; shelf.visible = on; previewGroup.visible = !on; },
        previews( values, tokens ) {
            const next = buildPreviews( values, tokens, { width : el.clientWidth, height : el.clientHeight, pixelRatio : renderer.getPixelRatio() } );
            if (retired != null) disposePreviews( retired );
            if (drawn != null) previewGroup.remove( drawn );
            retired = drawn; drawn = next; previewGroup.add( next );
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
        project( at ) {
            // CSS2DRenderer's steps, in its order and precision: the camera's world matrix brought up to date, the
            // projection times the view matrix, applied to the point (a label's world position is its point: its group
            // has no transform), then the clip coordinates to the host's pixels with the size of the last resize
            if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
            viewProjection.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse );
            projected.set( at[0], at[1], at[2] ).applyMatrix4( viewProjection );
            const wHalf = width / 2, hHalf = height / 2;
            return { x : projected.x * wHalf + wHalf, y : -projected.y * hHalf + hHalf, depth : projected.z, visible : projected.z >= -1 && projected.z <= 1 };
        },
        size() { return { width, height }; },
        onFrame( listener ) { frameListeners.add( listener ); return () => { frameListeners.delete( listener ); }; },
        pick,
        unlight() { if (drawn != null) lightPreview( drawn, null ); light( mesh.geometry, -1 ); render(); },
        render,
        toImage( options ) {
            render();
            const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
            const raw = new Uint8Array( 4 * w * h ), data = new Uint8Array( 4 * w * h );
            const dataPicture = isData( shadingMode );
            if (dataPicture || options?.aliased === true) {
                // a data picture is drawn again without antialiasing: the screen's samples, averaged byte by byte where two
                // triangles share a pixel, would mix the high and low bytes of the numbers
                const target = new THREE.WebGLRenderTarget( w, h );
                renderer.setRenderTarget( target );
                const clear = renderer.getClearColor( new THREE.Color() ), alpha = renderer.getClearAlpha();
                if (dataPicture) renderer.setClearColor( 0x000000, 0 );
                renderer.clear();
                // a data picture holds the solid's numbers only: the previews and the shelf are left out of it
                const shown = [previewGroup, shelf].map( o => o.visible );
                if (dataPicture) for (const o of [previewGroup, shelf]) o.visible = false;
                renderer.render( scene, camera );
                [previewGroup, shelf].forEach( ( o, i ) => { o.visible = shown[i] ?? o.visible; } );
                renderer.readRenderTargetPixels( target, 0, 0, w, h, raw );
                renderer.setRenderTarget( null ); renderer.setClearColor( clear, alpha );
                target.dispose();
            } else gl.readPixels( 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw );
            for (let y = 0; y < h; y++) data.set( raw.subarray( 4 * w * (h - 1 - y), 4 * w * (h - y) ), 4 * w * y );
            return { width : w, height : h, data };
        },
        async motifs() { await svgAtlas.ready(); return svgAtlas.state(); },
        dispose() { svgAtlas.dispose(); frameListeners.clear(); exact?.dispose(); analysis.dispose(); exactPlain?.dispose(); ro.disconnect(); if (drawn != null) disposePreviews( drawn ); if (retired != null) disposePreviews( retired ); renderer.dispose(); el.innerHTML = ""; },
    };
}
