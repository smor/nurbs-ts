// How the viewer frames what it shows (#195; moved out of its 3D view, which now draws through packages/draw-three): the
// camera from the sphere round the drawn layers, computed with plain numbers in the order three.js's MathUtils and
// Vector3 did it in viewer/main.ts before (degToRad, normalize, multiplyScalar, add), so the camera is the same to the bit.
import type { DrawSphere, StageCamera } from "@nurbs-ts/draw-three";

/**
 * Where the camera goes to frame a sphere: from the front right and above, far enough for the sphere to fit the narrower
 * field of view with 5% to spare; the near and far planes follow the distance.
 *
 * @param s the sphere round what is drawn
 * @param fov the camera's vertical field of view, in degrees
 * @param aspect the view's width over its height
 */
export function frame( s : DrawSphere, fov : number, aspect : number ) : StageCamera {
    // MathUtils.degToRad multiplies by DEG2RAD, Math.PI / 180
    const vfov = fov * (Math.PI / 180);
    const hfov = 2 * Math.atan( Math.tan( vfov / 2 ) * aspect );
    const d = s.radius / Math.sin( Math.min( vfov, hfov ) / 2 ) * 1.05;
    // Vector3.normalize: divideScalar( length() || 1 ), which multiplies by 1 / length
    const k = 1 / (Math.sqrt( 0.55 * 0.55 + -0.75 * -0.75 + 0.42 * 0.42 ) || 1);
    const c = s.center;
    return { position : [c[0] + 0.55 * k * d, c[1] + -0.75 * k * d, c[2] + 0.42 * k * d], target : [c[0], c[1], c[2]], near : d / 100, far : d * 20 };
}
