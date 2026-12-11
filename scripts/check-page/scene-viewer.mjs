// The check page's stand-alone glTF viewer for #194: an off-the-shelf loader (three.js's GLTFLoader) plus a face-name
// lookup written from docs/scene.md alone. It proves that the scene needs no nurbs-ts code: this file imports three.js
// and nothing else (no relative import, no src/ or dist/ path), and scripts/check-page/build.mjs refuses to bundle it
// if that ever changes. build.mjs bundles it with esbuild as an IIFE whose only global is `SceneViewer`, and inlines it
// into the page as a data URL, so the page needs no network.
//
// Limits: it draws materials as glTF says them. The band and motif looks (the mesh's `extras["nurbs-ts"].looks`) are
// not drawn. It reads face names from EXT_mesh_features (the attribute `_FEATURE_ID_0`) and the property table that
// EXT_structural_metadata gives, as docs/scene.md describes them; a file without them is drawn without names.
import { Box3, Color, DirectionalLight, AmbientLight, LoadingManager, PerspectiveCamera, Raycaster, Scene as ThreeScene, Vector2, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const NO_WEBGL = 'This browser cannot draw WebGL; the files can still be downloaded';
const CHUNK_JSON = 0x4E4F534A, CHUNK_BIN = 0x004E4942;

// a Uint8Array of this realm holding the given bytes (an ArrayBuffer made here, whatever realm the bytes come from)
const own = bytes => {
	const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const out = new Uint8Array(view.length);
	out.set(view);
	return out;
};

/**
 * A .gltf and its .bin packed as the bytes of a .glb (docs/scene.md: the 12-byte header, a JSON chunk padded with
 * spaces and a BIN chunk padded with zeros, both to 4 bytes), with `buffers[0].uri` removed, so that no URL is ever
 * fetched. Refuses a .gltf whose first buffer does not name the .bin that was given (`binName`, when given), a data
 * URI, and a file with more than one buffer.
 */
function pack( gltfText, bin, binName ) {
	let json;
	try { json = JSON.parse( gltfText ); } catch ( e ) { throw new Error( 'the .gltf is not JSON: ' + e.message ); }
	if ( ! json || ! Array.isArray( json.buffers ) || json.buffers.length !== 1 ) throw new Error( 'the .gltf must have exactly one buffer' );
	const uri = json.buffers[ 0 ].uri;
	if ( typeof uri !== 'string' ) throw new Error( 'the .gltf\'s buffer names no .bin file (buffers[0].uri)' );
	if ( /^[a-z][a-z0-9+.-]*:/i.test( uri ) || uri.includes( '/' ) || uri.includes( '\\' ) ) throw new Error( 'the .gltf\'s buffer must name a .bin file next to it, not "' + uri.slice( 0, 40 ) + '"' );
	if ( binName !== undefined && binName !== null && decodeURIComponent( uri ) !== binName ) throw new Error( 'the .gltf names the buffer "' + uri + '" but the file given is "' + binName + '"' );
	delete json.buffers[ 0 ].uri;
	const data = own( bin );
	if ( ! ( json.buffers[ 0 ].byteLength <= data.length ) ) throw new Error( 'the .bin holds ' + data.length + ' bytes, the .gltf needs ' + json.buffers[ 0 ].byteLength );
	const text = new TextEncoder().encode( JSON.stringify( json ) );
	const jsonLength = ( text.length + 3 ) & ~3, binLength = ( data.length + 3 ) & ~3;
	const out = new Uint8Array( 12 + 8 + jsonLength + 8 + binLength ), view = new DataView( out.buffer );
	view.setUint32( 0, 0x46546C67, true );
	view.setUint32( 4, 2, true );
	view.setUint32( 8, out.length, true );
	view.setUint32( 12, jsonLength, true );
	view.setUint32( 16, CHUNK_JSON, true );
	out.fill( 0x20, 20 + text.length, 20 + jsonLength );
	out.set( text, 20 );
	view.setUint32( 20 + jsonLength, binLength, true );
	view.setUint32( 24 + jsonLength, CHUNK_BIN, true );
	out.set( data, 28 + jsonLength );
	return out;
}

// the face names of a property table of EXT_structural_metadata: the STRING property `name`, its UTF-8 bytes and offsets
async function readNames( parser, table ) {
	const p = table.properties && table.properties.name;
	if ( ! p || typeof p.values !== 'number' || typeof p.stringOffsets !== 'number' ) throw new Error( 'the property table "' + ( table.name || '' ) + '" has no string property "name"' );
	// the offsets' type is a field of the property table's property (default UINT32), as EXT_structural_metadata has it
	const type = p.stringOffsetType || 'UINT32';
	const Offsets = { UINT8: Uint8Array, UINT16: Uint16Array, UINT32: Uint32Array }[ type ];
	if ( ! Offsets ) throw new Error( 'string offsets of type ' + type + ' are not read by this viewer' );
	const values = new Uint8Array( await parser.getDependency( 'bufferView', p.values ) );
	const offsets = new Offsets( await parser.getDependency( 'bufferView', p.stringOffsets ) );
	if ( offsets.length < table.count + 1 ) throw new Error( 'the property table holds ' + offsets.length + ' offsets for ' + table.count + ' names' );
	const decoder = new TextDecoder( 'utf-8', { fatal: true, ignoreBOM: true } ), names = []; // ignoreBOM: a name may start with U+FEFF
	for ( let i = 0; i < table.count; i++ ) {
		if ( offsets[ i ] > offsets[ i + 1 ] || offsets[ i + 1 ] > values.length ) throw new Error( 'the name ' + i + ' lies outside its bytes' );
		names.push( decoder.decode( values.subarray( offsets[ i ], offsets[ i + 1 ] ) ) );
	}
	return names;
}

// A loading manager that lets the loader reach no network: every resource URL it would fetch (a buffer's or an image's
// `uri`, in a .glb as in a .gltf) must be a blob: URL (the images the loader makes from the file's own bytes) or a data:
// URL. Any other is refused, before any fetch, and listed in `refused`, so that `load` can name it even where the loader
// would swallow the error (an image that does not load is only a missing texture to GLTFLoader).
const closed = refused => {
	const manager = new LoadingManager();
	manager.setURLModifier( url => {
		if ( /^(blob|data):/i.test( url ) ) return url;
		refused.push( url );
		throw new Error( 'this viewer loads nothing from the network: the file names "' + String( url ).slice( 0, 80 ) + '"' );
	} );
	return manager;
};

/**
 * Loads a file. `files` is `{ glb }` (the bytes) or `{ gltf, bin, binName? }` (the JSON text, the bytes of the .bin its
 * `buffers[0].uri` names, and the name of the file the .bin came from, which the uri must equal). Returns a promise of
 * `{ gltf, names, parts }`: `gltf` is the GLTFLoader's result, `names` maps each three Mesh that carries a face
 * feature ID to the list of its part's face names, and `parts` lists, for each glTF mesh with names, `{ name, names,
 * objects }` (the glTF mesh's name, its face names, and its triangle meshes in three.js). Refuses a file that names any
 * resource URL other than blob: and data: (an external buffer or image), fetching nothing.
 */
export async function load( files ) {
	const bytes = files.glb !== undefined ? own( files.glb ) : pack( files.gltf, files.bin, files.binName );
	const refused = [];
	const gltf = await new Promise( ( resolve, reject ) => new GLTFLoader( closed( refused ) ).parse( bytes.buffer, '', resolve, e => reject( e instanceof Error ? e : new Error( String( e && e.message || e ) ) ) ) );
	if ( refused.length > 0 ) {
		release( gltf.scene, null );
		throw new Error( 'this viewer loads nothing from the network: the file names "' + String( refused[ 0 ] ).slice( 0, 80 ) + '"' + ( refused.length > 1 ? ' and ' + ( refused.length - 1 ) + ' more' : '' ) );
	}
	const parser = gltf.parser, json = parser.json, names = new Map(), parts = [];
	const tables = ( json.extensions && json.extensions.EXT_structural_metadata && json.extensions.EXT_structural_metadata.propertyTables ) || [];
	const cache = new Map();
	const objects = [];
	gltf.scene.traverse( o => { if ( o.isMesh ) objects.push( o ); } );
	for ( const o of objects ) {
		const at = parser.associations.get( o );
		if ( ! at || at.meshes === undefined || at.primitives === undefined ) continue;
		const prim = json.meshes[ at.meshes ].primitives[ at.primitives ];
		const feature = prim && prim.extensions && prim.extensions.EXT_mesh_features && prim.extensions.EXT_mesh_features.featureIds && prim.extensions.EXT_mesh_features.featureIds[ 0 ];
		if ( ! feature || ! o.geometry.attributes._feature_id_0 ) continue;
		if ( ! tables[ feature.propertyTable ] ) throw new Error( 'a primitive names the property table ' + feature.propertyTable + ', which the file does not have' );
		let list = cache.get( at.meshes + ':' + feature.propertyTable );
		if ( ! list ) {
			list = { name: json.meshes[ at.meshes ].name || '', names: await readNames( parser, tables[ feature.propertyTable ] ), objects: [] };
			cache.set( at.meshes + ':' + feature.propertyTable, list );
			parts.push( list );
		}
		list.objects.push( o );
		names.set( o, list.names );
	}
	return { gltf, names, parts };
}

const vec = ( v, name ) => {
	if ( v && typeof v.x === 'number' ) return new Vector3( v.x, v.y, v.z );
	if ( v && v.length === 3 && v.every( n => typeof n === 'number' ) ) return new Vector3( v[ 0 ], v[ 1 ], v[ 2 ] );
	throw new Error( name + ' must be [x, y, z]' );
};

/**
 * The nearest triangle under a ray, in glTF's frame (the file's own: the root node's matrix is applied): a three.js
 * Raycaster on the loaded scene, near 0 and far infinity, on the triangle meshes that have a feature ID attribute.
 * Returns `{ name, object, faceIndex, distance }`, the name that of the face of the hit's first vertex (its
 * `_FEATURE_ID_0` value, looked up in the part's names), or null when nothing is hit.
 * @param loaded what `load` gave
 * @param origin the ray's origin, `[x, y, z]` or `{ x, y, z }`
 * @param direction the ray's direction, the same forms
 */
export function nameAt( loaded, origin, direction ) {
	const o = vec( origin, 'origin' ), d = vec( direction, 'direction' );
	if ( ! ( d.length() > 0 ) ) throw new Error( 'direction must not be zero' );
	d.normalize();
	const raycaster = new Raycaster( o, d, 0, Infinity );
	loaded.gltf.scene.updateMatrixWorld( true );
	for ( const hit of raycaster.intersectObjects( [ ...loaded.names.keys() ], false ) ) {
		const feature = hit.object.geometry.attributes._feature_id_0;
		if ( ! hit.face ) continue;
		const name = loaded.names.get( hit.object )[ feature.getX( hit.face.a ) ];
		return { name: name === undefined ? null : name, object: hit.object, faceIndex: hit.faceIndex, distance: hit.distance };
	}
	return null;
}

// the geometries, materials and textures of a three.js tree
const resources = root => {
	const out = new Set();
	if ( ! root ) return out;
	root.traverse( o => {
		if ( o.geometry ) out.add( o.geometry );
		for ( const m of [].concat( o.material || [] ) ) {
			out.add( m );
			for ( const v of Object.values( m ) ) if ( v && v.isTexture ) out.add( v );
		}
	} );
	return out;
};

/**
 * Frees the GPU state of a scene that is replaced: disposes every geometry, material and texture of `old` that `next`
 * does not also use (three.js keeps a geometry's buffers and binding states until it is disposed). Returns how many were
 * disposed.
 * @param old the three.js tree that is no longer drawn, or null
 * @param next the tree drawn instead, or null
 */
export function release( old, next ) {
	if ( ! old || old === next ) return 0;
	const keep = resources( next );
	let n = 0;
	for ( const r of resources( old ) ) if ( ! keep.has( r ) ) { r.dispose(); n++; }
	return n;
}

/**
 * Draws a loaded file on a canvas: a camera framing the scene's bounding box, an ambient and a directional light,
 * OrbitControls (mouse and touch: drag turns, wheel or pinch zooms), the LINES primitives as GLTFLoader gives them (the
 * edges and seams). On hover and on a tap the face under the pointer is written, as text, into `label`. Returns
 * `{ show( loaded ), dispose() }`, or null when the browser cannot draw WebGL (the sentence is then in `label`). `show`
 * releases the scene it replaces (`release`), and `dispose` the one it shows.
 * @param canvas the canvas to draw on
 * @param label an element whose textContent receives the face name
 * @param loaded what `load` gave, or null to show it later
 */
export function mount( canvas, label, loaded ) {
	let renderer;
	try { renderer = new WebGLRenderer( { canvas, antialias: true } ); } catch ( e ) { label.textContent = NO_WEBGL; return null; }
	renderer.setPixelRatio( Math.min( 2, window.devicePixelRatio || 1 ) );
	const scene = new ThreeScene(), camera = new PerspectiveCamera( 35, 1, 0.001, 100 ), box = canvas.parentElement || canvas;
	scene.add( new AmbientLight( 0xffffff, 1.4 ) );
	const sun = new DirectionalLight( 0xffffff, 2.2 );
	camera.add( sun );
	sun.position.set( 1, 2, 3 );
	scene.add( camera );
	const controls = new OrbitControls( camera, canvas );
	controls.enableDamping = false;
	let current = null, drawn = null;
	const draw = () => renderer.render( scene, camera );
	controls.addEventListener( 'change', draw );
	const background = () => {
		const s = getComputedStyle( box ).backgroundColor;
		renderer.setClearColor( new Color( s.startsWith( 'rgb' ) ? s : '#f4f6f9' ) );
	};
	const size = () => {
		const w = Math.max( 1, box.clientWidth ), h = Math.max( 1, box.clientHeight );
		renderer.setSize( w, h, false );
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
		background();
		draw();
	};
	const show = next => {
		const was = drawn;
		if ( was ) scene.remove( was );
		current = next;
		drawn = next ? next.gltf.scene : null;
		release( was, drawn );
		label.textContent = '';
		if ( ! drawn ) { draw(); return; }
		// the faces sit a little behind their edges, so that the edges and seams stay visible
		drawn.traverse( o => {
			if ( o.isMesh && ! o.isLine && o.material ) { o.material.polygonOffset = true; o.material.polygonOffsetFactor = 1; o.material.polygonOffsetUnits = 1; }
		} );
		scene.add( drawn );
		drawn.updateMatrixWorld( true );
		const bounds = new Box3().setFromObject( drawn ), centre = bounds.getCenter( new Vector3() ), radius = Math.max( bounds.getSize( new Vector3() ).length() / 2, 1e-9 );
		const fov = camera.fov * Math.PI / 360, fit = Math.atan( Math.tan( fov ) * camera.aspect ), distance = radius / Math.sin( Math.min( fov, fit ) ) * 1.1;
		camera.near = radius / 100;
		camera.far = radius * 100;
		camera.position.copy( centre ).add( new Vector3( 0.6, 0.45, 1 ).normalize().multiplyScalar( distance ) );
		controls.target.copy( centre );
		camera.updateProjectionMatrix();
		controls.update();
		draw();
	};
	const pick = e => {
		if ( ! current ) return;
		const r = canvas.getBoundingClientRect(), ray = new Raycaster();
		ray.setFromCamera( new Vector2( ( e.clientX - r.left ) / r.width * 2 - 1, -( e.clientY - r.top ) / r.height * 2 + 1 ), camera );
		const hit = nameAt( current, ray.ray.origin, ray.ray.direction );
		label.textContent = hit && hit.name !== null ? 'Face: ' + hit.name : '';
	};
	let down = null;
	canvas.addEventListener( 'pointermove', e => { if ( e.pointerType === 'mouse' && e.buttons === 0 ) pick( e ); } );
	canvas.addEventListener( 'pointerdown', e => { down = [ e.clientX, e.clientY ]; } );
	canvas.addEventListener( 'pointerup', e => { if ( down && Math.hypot( e.clientX - down[ 0 ], e.clientY - down[ 1 ] ) < 6 ) pick( e ); down = null; } );
	const observer = new ResizeObserver( size );
	observer.observe( box );
	size();
	show( loaded || null );
	return {
		show,
		dispose() { observer.disconnect(); controls.dispose(); release( drawn, null ); renderer.dispose(); },
	};
}
