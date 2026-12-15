// The stage (#195): the viewer's and the playground's 3D view, moved here as they were (viewer/main.ts and
// playground/main.ts at 1247db4): three.js's WebGLRenderer on the app's canvas, the room environment, the camera and its
// damped orbit controls, a light that follows the camera (the viewer's) or a sun that casts soft shadows on a floor (the
// playground's), surfaces with the viewer's shadings or a clear-coated material, lines and points, and the pick. The
// editor's view is `createDrawing` (View.ts). Everything that crosses `createStage`'s interface is plain data.
// Reference: the three.js r187 manual (https://threejs.org/docs/: WebGLRenderer, OrbitControls, DirectionalLightShadow,
// ShadowMaterial, Raycaster, BufferGeometryUtils.toCreasedNormals).
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { shadings } from "./Shading.js";
import type { StageShading } from "./Shading.js";
import type { DrawSphere, DrawVec } from "./Types.js";

export type { StageShading } from "./Shading.js";

/** The light of a stage: a white directional light moved to the camera before every frame, or a sun that casts shadows. */
export type StageLight =
    | { kind : "camera", intensity : number }
    | { kind : "sun", intensity : number, position : DrawVec, shadowMapSize : number, floorOpacity : number };

/** How a stage is made. */
export interface StageOptions {
    /** The largest pixel ratio drawn. */
    maxPixelRatio : number;
    /** The camera's vertical field of view, in degrees, and its first near and far planes, in mm. */
    fov : number;
    near : number;
    far : number;
    /** Whether the orbit controls glide to a stop. */
    damping : boolean;
    light : StageLight;
    /** How many stripes the analysis shadings start with (12 when left out). */
    stripes? : number;
}

/**
 * The triangles of a surface: positions in mm (three per vertex), the triangles' vertex indices (left out: every three
 * vertices are a triangle), the normals per vertex (left out: creased normals, smooth within `crease` radians and sharp
 * across it), and whether each vertex carries a colour (`colors` then sets them; they start black).
 */
export interface StageMesh { position : Float32Array; index? : Uint32Array; normal? : Float32Array; crease? : number; colors? : boolean }

/**
 * What a surface wears: the stage's shading (`shaded`: studio with the per-vertex colours, or zebra, or isophotes), or a
 * physical material with a clear coat, a CSS colour and values from 0 to 1.
 */
export type StageSurface =
    | { kind : "shaded" }
    | { kind : "physical", color : string, roughness : number, metalness : number, clearcoat : number, clearcoatRoughness : number };

/**
 * Points or line segments: positions in mm, the segments' vertex indices (pairs; left out: the vertices are taken two by
 * two, 0-1, 2-3, …), a CSS colour, whether the segments are dashed (dashes need segments without indices: three.js
 * measures no dash along indexed segments and warns), and their opacity (1 when left out).
 */
export interface StageLines { kind : "points" | "segments"; position : Float32Array; index? : Uint32Array; color : string; dashed? : boolean; opacity? : number }

/** The two layers of a stage: what framing counts (`main`) and what is drawn over it (`overlay`). */
export type StageLayer = "main" | "overlay";

/** Where the camera is and the point it turns round; the near and far planes when they change. */
export interface StageCamera { position : DrawVec; target : DrawVec; near? : number; far? : number }

/** What a pick hit: the triangle's index in the surface's triangles, and the point, in mm. */
export interface StageHit { triangle : number; point : DrawVec }

/** A box: its lowest and highest corners, in mm. */
export interface StageBox { min : DrawVec; max : DrawVec }

/** Where the shadows fall: the sphere round what casts them, and the height of the floor under it. */
export interface StageShadows { center : DrawVec; radius : number; floorZ : number }

/** The viewer's and the playground's 3D view, drawn by three.js: what `createStage` returns. Every argument and result is plain data. */
export interface Stage {
    /**
     * Draws a surface under this id in a layer. An id already drawn as a surface keeps its object, its layer and what it
     * wears, and takes the new triangles: `layer` and `surface` are then not read.
     */
    mesh( id : string, layer : StageLayer, data : StageMesh, surface : StageSurface ) : void;
    /** Draws points or segments under this id in a layer. */
    lines( id : string, layer : StageLayer, data : StageLines ) : void;
    /** Takes everything off a layer. */
    clear( layer : StageLayer ) : void;
    /** Shows or hides what is drawn under this id. */
    show( id : string, on : boolean ) : void;
    /** Whether what is drawn under this id is shown. */
    shown( id : string ) : boolean;
    /** Sets a surface's colours per vertex (red, green, blue in the working colour space, linear sRGB, three per vertex). */
    colors( id : string, rgb : Float32Array ) : void;
    /** Shades every `shaded` surface so. */
    shading( mode : StageShading ) : void;
    /** How many stripes the analysis shadings draw. */
    stripes( n : number ) : void;
    /** Whether the zebra's stripes run across the view. */
    across( on : boolean ) : void;
    /** The sphere round a layer's box (null: empty), as framing reads it. */
    layerSphere( layer : StageLayer ) : DrawSphere | null;
    /** The sphere round a surface's vertices and their box (null: no such surface). */
    bounds( id : string ) : { sphere : DrawSphere, box : StageBox } | null;
    /** Places the sun, its shadow camera and the floor round what casts the shadows (a stage with a sun). */
    shadows( s : StageShadows ) : void;
    /** The camera's vertical field of view, in degrees. */
    fov() : number;
    /** The width over the height of the view. */
    aspect() : number;
    /** Puts the camera there, turning round the target. */
    camera( view : StageCamera ) : void;
    /** What of the surface under this id is under the pointer at these client coordinates; null for nothing or a hidden surface. */
    pick( id : string, x : number, y : number ) : StageHit | null;
    /** Stops drawing and frees what the stage made: its objects, materials, environment and renderer. */
    dispose() : void;
}

const vec = ( v : THREE.Vector3 ) : DrawVec => [v.x, v.y, v.z];

/**
 * Creates a stage on this canvas: it draws every frame, sized to the canvas's parent.
 *
 * @param canvas the canvas to draw on
 * @param options how the stage is made
 */
export function createStage( canvas : HTMLCanvasElement, options : StageOptions ) : Stage {
    const renderer = new THREE.WebGLRenderer( { canvas, antialias : true, alpha : true } );
    renderer.setPixelRatio( Math.min( window.devicePixelRatio, options.maxPixelRatio ) );
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const sunLight = options.light.kind == "sun" ? options.light : null;
    // (the playground asked for PCFSoftShadowMap, which three.js r187 replaces by PCFShadowMap at the first frame, with a
    // warning: PCFShadowMap is what it drew with)
    if (sunLight != null) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; }
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator( renderer ), environment = pmrem.fromScene( new RoomEnvironment(), 0.04 ).texture;
    scene.environment = environment;
    const camera = new THREE.PerspectiveCamera( options.fov, 1, options.near, options.far );
    camera.up.set( 0, 0, 1 );
    const controls = new OrbitControls( camera, canvas );
    controls.enableDamping = options.damping;
    const sun = new THREE.DirectionalLight( 0xffffff, options.light.intensity );
    let floor : THREE.Mesh<THREE.CircleGeometry, THREE.ShadowMaterial> | null = null;
    if (sunLight != null) {
        sun.position.set( sunLight.position[0], sunLight.position[1], sunLight.position[2] );
        sun.castShadow = true;
        sun.shadow.mapSize.set( sunLight.shadowMapSize, sunLight.shadowMapSize );
        scene.add( sun, sun.target );
        floor = new THREE.Mesh( new THREE.CircleGeometry( 1, 64 ), new THREE.ShadowMaterial( { opacity : sunLight.floorOpacity } ) );
        floor.receiveShadow = true;
    } else scene.add( sun );
    const layers : { [k in StageLayer] : THREE.Group } = { main : new THREE.Group(), overlay : new THREE.Group() };
    scene.add( layers.main, layers.overlay );
    if (floor != null) scene.add( floor );
    const shades = shadings( options.stripes ?? 12 );
    let mode : StageShading = "studio";
    // the line materials, made once for each colour, opacity and kind and kept: a material disposed with its last object
    // frees its compiled shader program, and three.js compiled the programs again for the next example (#194)
    const kept = new Map<string, THREE.Material>();
    const keep = <M extends THREE.Material>( key : string, make : () => M ) : M => {
        let m = kept.get( key );
        if (m == null) { m = make(); kept.set( key, m ); }
        return m as M;
    };
    const isKept = ( m : THREE.Material ) => shades.owns( m ) || [...kept.values()].includes( m );
    type Drawn = THREE.Mesh | THREE.Points | THREE.LineSegments;
    const objects = new Map<string, Drawn>(), meshes = new Map<string, THREE.Mesh>();
    const inLayer : { [k in StageLayer] : Set<Drawn> } = { main : new Set(), overlay : new Set() };
    const shaded = new Set<THREE.Mesh>();

    const resize = () => {
        const parent = canvas.parentElement;
        if (parent == null) return;
        const r = parent.getBoundingClientRect();
        renderer.setSize( r.width, r.height, false );
        camera.aspect = r.width / Math.max( r.height, 1 );
        camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver( resize );
    if (canvas.parentElement != null) ro.observe( canvas.parentElement );
    renderer.setAnimationLoop( () => {
        controls.update();
        if (sunLight == null) sun.position.copy( camera.position );
        renderer.render( scene, camera );
    } );

    const geometryOf = ( d : StageMesh ) : THREE.BufferGeometry => {
        let g = new THREE.BufferGeometry();
        g.setAttribute( "position", new THREE.BufferAttribute( d.position, 3 ) );
        if (d.index != null) g.setIndex( new THREE.BufferAttribute( d.index, 1 ) );
        if (d.colors === true) g.setAttribute( "color", new THREE.BufferAttribute( new Float32Array( d.position.length ), 3 ) );
        if (d.normal != null) g.setAttribute( "normal", new THREE.BufferAttribute( d.normal, 3 ) );
        else if (d.crease != null) {
            const creased = toCreasedNormals( g, d.crease );
            if (creased !== g) g.dispose();
            g = creased;
        }
        return g;
    };
    const drop = ( o : Drawn ) => {
        o.geometry.dispose();
        for (const x of Array.isArray( o.material ) ? o.material : [o.material]) if (!isKept( x )) x.dispose();
    };
    // adds an object under its id to a layer, taking off what was drawn under that id before
    const add = ( id : string, layer : StageLayer, o : Drawn ) => {
        const old = objects.get( id );
        if (old != null) for (const l of ["main", "overlay"] as const) if (inLayer[l].delete( old )) { layers[l].remove( old ); drop( old ); }
        o.name = id;
        objects.set( id, o ); inLayer[layer].add( o );
        layers[layer].add( o );
    };
    const meshOf = ( id : string ) : THREE.Mesh | null => meshes.get( id ) ?? null;
    const ray = new THREE.Raycaster();
    resize();

    return {
        mesh( id, layer, data, surface ) {
            const old = meshOf( id );
            const g = geometryOf( data );
            if (old != null) { old.geometry.dispose(); old.geometry = g; return; }
            const material = surface.kind == "shaded" ? shades.material( mode )
                : new THREE.MeshPhysicalMaterial( { color : surface.color, roughness : surface.roughness, metalness : surface.metalness, clearcoat : surface.clearcoat,
                    clearcoatRoughness : surface.clearcoatRoughness, side : THREE.DoubleSide } );
            const m = new THREE.Mesh( g, material );
            if (surface.kind == "shaded") shaded.add( m );
            if (sunLight != null) m.castShadow = true;
            add( id, layer, m ); meshes.set( id, m );
        },
        lines( id, layer, l ) {
            const g = new THREE.BufferGeometry();
            g.setAttribute( "position", new THREE.BufferAttribute( l.position, 3 ) );
            let o : Drawn;
            if (l.kind == "points") {
                o = new THREE.Points( g, keep( `points ${l.color}`, () => new THREE.PointsMaterial( { color : l.color, size : 7, sizeAttenuation : false, depthTest : true } ) ) );
            } else {
                const opacity = l.opacity ?? 1;
                if (l.index != null) g.setIndex( new THREE.BufferAttribute( l.index, 1 ) );
                const seg = new THREE.LineSegments( g, l.dashed === true
                    ? keep( `dashed ${l.color} ${String( opacity )}`, () => new THREE.LineDashedMaterial( { color : l.color, dashSize : 3, gapSize : 2, transparent : opacity < 1, opacity } ) )
                    : keep( `line ${l.color} ${String( opacity )}`, () => new THREE.LineBasicMaterial( { color : l.color, transparent : opacity < 1, opacity } ) ) );
                if (l.dashed === true) seg.computeLineDistances();
                o = seg;
            }
            const was = meshes.get( id );
            if (was != null) { meshes.delete( id ); shaded.delete( was ); }
            add( id, layer, o );
        },
        clear( layer ) {
            const g = layers[layer];
            for (const o of inLayer[layer]) {
                g.remove( o ); drop( o );
                if (objects.get( o.name ) === o) objects.delete( o.name );
                const m = meshes.get( o.name );
                if (m === o) { meshes.delete( o.name ); shaded.delete( m ); }
            }
            inLayer[layer].clear();
        },
        show( id, on ) { const o = objects.get( id ); if (o != null) o.visible = on; },
        shown( id ) { return objects.get( id )?.visible === true; },
        colors( id, rgb ) {
            const col = meshOf( id )?.geometry.getAttribute( "color" ) as THREE.BufferAttribute | undefined;
            if (col == null) return;
            (col.array as Float32Array).set( rgb.subarray( 0, col.array.length ) );
            col.needsUpdate = true;
        },
        shading( next ) {
            mode = next;
            const m = shades.material( mode );
            for (const o of shaded) o.material = m;
        },
        stripes( n ) { shades.stripes( n ); },
        across( on ) { shades.across( on ); },
        layerSphere( layer ) {
            const box = new THREE.Box3().setFromObject( layers[layer] );
            if (box.isEmpty()) return null;
            const s = box.getBoundingSphere( new THREE.Sphere() );
            return { center : vec( s.center ), radius : s.radius };
        },
        bounds( id ) {
            const g = meshOf( id )?.geometry;
            // (a surface with no vertex has no sphere: three.js would give a radius of 0 at the origin, and a camera framed
            // on it would sit on its target, where the orbit controls cannot zoom out)
            if (g == null || g.getAttribute( "position" ).count == 0) return null;
            g.computeBoundingSphere(); g.computeBoundingBox();
            const s = g.boundingSphere, b = g.boundingBox;
            if (s == null || b == null) return null;
            return { sphere : { center : vec( s.center ), radius : s.radius }, box : { min : vec( b.min ), max : vec( b.max ) } };
        },
        shadows( s ) {
            if (floor == null) return;
            const center = new THREE.Vector3( s.center[0], s.center[1], s.center[2] );
            floor.position.set( center.x, center.y, s.floorZ - 0.01 );
            floor.scale.setScalar( s.radius * 3 );
            sun.target.position.copy( center );
            sun.position.copy( center ).add( new THREE.Vector3( 0.25, -0.35, 1 ).normalize().multiplyScalar( s.radius * 4 ) );
            const sc = sun.shadow.camera;
            sc.left = sc.bottom = -s.radius * 1.5; sc.right = sc.top = s.radius * 1.5; sc.near = 1; sc.far = s.radius * 8;
            sc.updateProjectionMatrix();
        },
        fov() { return camera.fov; },
        aspect() { return camera.aspect; },
        camera( view ) {
            controls.target.set( view.target[0], view.target[1], view.target[2] );
            camera.position.set( view.position[0], view.position[1], view.position[2] );
            if (view.near != null) camera.near = view.near;
            if (view.far != null) camera.far = view.far;
            if (view.near != null || view.far != null) camera.updateProjectionMatrix();
        },
        pick( id, x, y ) {
            const m = meshOf( id );
            if (m == null || !m.visible) return null;
            const r = canvas.getBoundingClientRect();
            ray.setFromCamera( new THREE.Vector2( (x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1 ), camera );
            const hit = ray.intersectObject( m )[0];
            return hit != null && hit.faceIndex != null ? { triangle : hit.faceIndex, point : vec( hit.point ) } : null;
        },
        dispose() {
            renderer.setAnimationLoop( null ); ro.disconnect(); controls.dispose();
            for (const l of ["main", "overlay"] as const) { for (const o of inLayer[l]) { layers[l].remove( o ); drop( o ); } inLayer[l].clear(); }
            objects.clear(); meshes.clear(); shaded.clear();
            for (const m of kept.values()) m.dispose();
            kept.clear();
            if (floor != null) { floor.geometry.dispose(); floor.material.dispose(); }
            shades.dispose(); environment.dispose(); pmrem.dispose(); renderer.dispose();
        },
    };
}

/**
 * A CSS colour in three's working colour space (linear sRGB), as `THREE.Color` parses it: red, green and blue from 0 to 1.
 * The apps mix and ramp colours with these numbers and hand them to `colors`.
 *
 * @param css a CSS colour
 */
export function linearColor( css : string ) : [number, number, number] {
    const c = new THREE.Color( css );
    return [c.r, c.g, c.b];
}
