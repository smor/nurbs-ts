// How the editor frames what it shows (#195; moved out of the 3D view, which now draws through packages/draw-three): the
// camera from the sphere round the solid or the shelf, computed with plain numbers in the order three.js's Vector3 and
// MathUtils did it before (degToRad, normalize, addScaledVector), so the camera is the same to the bit.
import type { DrawCamera, DrawSphere } from "@nurbs-ts/draw-three";

/** The editor's camera: its vertical field of view, in degrees. */
export const FOV = 35;
/** The tangent of half the field of view, which the drawing uses to keep marks at their screen size. */
export const TAN_HALF_FOV = Math.tan( FOV * (Math.PI / 180) / 2 );

/**
 * Where the camera goes to frame a sphere: from the front right and above for one solid, from the front for the shelf, far
 * enough for the sphere to fit the narrower side of the view.
 *
 * @param s the sphere round what is shown
 * @param aspect the view's width over its height
 * @param front true for the shelf
 */
export function fitCamera( s : DrawSphere, aspect : number, front : boolean ) : DrawCamera {
    const half = FOV / 2 * (Math.PI / 180);
    const d = s.radius / Math.sin( Math.min( half, Math.atan( Math.tan( half ) * aspect ) ) ) * (front ? 0.95 : 1.08);
    const dir = front ? [0.1, -1, 0.7] : [0.55, -0.75, 0.42];
    // Vector3.normalize: divideScalar( length() || 1 ), which multiplies by 1 / length
    const k = 1 / (Math.sqrt( dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2] ) || 1);
    const n = [dir[0] * k, dir[1] * k, dir[2] * k];
    const c = s.center;
    return { position : [c[0] + n[0] * d, c[1] + n[1] * d, c[2] + n[2] * d], target : [c[0], c[1], c[2]], near : Math.max( 0.1, d / 200 ), far : d * 20 };
}
