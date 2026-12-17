// main's fit at 5fd6d79 (editor/main.tsx, Viewport, lines 661-671), as it was, taking the camera and the orbit controls
// it closed over as arguments: see README.md. main.ts frames its drawing with it; test/testEditorFit.cjs holds
// editor/fit.ts to it, to the bit.
import * as THREE from "three";

export const fit = ( camera : THREE.PerspectiveCamera, controls : { target : THREE.Vector3, update() : unknown }, o : THREE.Object3D, front : boolean ) => {
    const s = new THREE.Box3().setFromObject( o ).getBoundingSphere( new THREE.Sphere() );
    if (!(s.radius > 0)) return;
    const half = THREE.MathUtils.degToRad( camera.fov / 2 );
    const d = s.radius / Math.sin( Math.min( half, Math.atan( Math.tan( half ) * camera.aspect ) ) ) * (front ? 0.95 : 1.08);
    controls.target.copy( s.center );
    const dir = front ? new THREE.Vector3( 0.1, -1, 0.7 ) : new THREE.Vector3( 0.55, -0.75, 0.42 );
    camera.position.copy( s.center ).addScaledVector( dir.normalize(), d );
    camera.near = Math.max( 0.1, d / 200 ); camera.far = d * 20; camera.updateProjectionMatrix();
    controls.update();
};
