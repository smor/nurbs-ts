// main's frame of the viewer (viewer/main.ts, lines 326-336) and of the playground (playground/main.ts, lines 253-272) at
// 1247db4, as they were, taking what they closed over (the camera, the orbit controls, the drawn root or the model's
// geometry, the sun and the floor) as arguments: see README.md. test/testAppsFrame.cjs holds viewer/frame.ts and
// playground/frame.ts to them, to the bit.
import * as THREE from "three";

export function frameViewer( camera : THREE.PerspectiveCamera, controls : { target : THREE.Vector3 }, root : THREE.Object3D ) {
    const box = new THREE.Box3().setFromObject( root );
    if (box.isEmpty()) return;
    const bs = box.getBoundingSphere( new THREE.Sphere() );
    controls.target.copy( bs.center );
    const vfov = THREE.MathUtils.degToRad( camera.fov );
    const hfov = 2 * Math.atan( Math.tan( vfov / 2 ) * camera.aspect );
    const d = bs.radius / Math.sin( Math.min( vfov, hfov ) / 2 ) * 1.05;
    camera.position.copy( bs.center ).add( new THREE.Vector3( 0.55, -0.75, 0.42 ).normalize().multiplyScalar( d ) );
    camera.near = d / 100; camera.far = d * 20; camera.updateProjectionMatrix();
}

export function framePlayground( camera : THREE.PerspectiveCamera, controls : { target : THREE.Vector3 }, mesh : THREE.Mesh, sun : THREE.DirectionalLight, floor : THREE.Mesh ) {
    const g = mesh.geometry;
    g.computeBoundingSphere();
    const bs = g.boundingSphere!;
    g.computeBoundingBox();
    floor.position.set( bs.center.x, bs.center.y, g.boundingBox!.min.z - 0.01 );
    floor.scale.setScalar( bs.radius * 3 );
    sun.target.position.copy( bs.center );
    sun.position.copy( bs.center ).add( new THREE.Vector3( 0.25, -0.35, 1 ).normalize().multiplyScalar( bs.radius * 4 ) );
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -bs.radius * 1.5; sc.right = sc.top = bs.radius * 1.5; sc.near = 1; sc.far = bs.radius * 8;
    sc.updateProjectionMatrix();
    controls.target.copy( bs.center );
    const vfov = THREE.MathUtils.degToRad( camera.fov );
    const hfov = 2 * Math.atan( Math.tan( vfov / 2 ) * camera.aspect );
    const d = bs.radius / Math.sin( Math.min( vfov, hfov ) / 2 ) * 1.05;
    camera.position.copy( bs.center ).add( new THREE.Vector3( 0.55, -0.75, 0.42 ).normalize().multiplyScalar( d ) );
}
