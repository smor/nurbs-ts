import { Fdlibm } from "./Fdlibm.js";
// Angles in degrees, turned into sines and cosines exactly where the result is a double (#231).

/** A sine and a cosine. */
export interface SinCos { sin : number, cos : number }

/** Radians in one degree, π / 180: applied only to what is left of an angle after the exact reduction. */
const RADIANS_PER_DEGREE = Math.PI / 180;

/**
 * Sines and cosines of angles in degrees, exact at every multiple of 90° (0 and ±1) and at ±30° from a quarter turn
 * (±0.5), where `Math.cos( d * Math.PI / 180 )` leaves residue (cos 90° would be 6.1e-17, sin 180° 1.2e-16), so that a
 * quarter turn maps a point on a grid exactly onto the grid.
 *
 * Method: the angle is reduced exactly to r in [-45°, 45°] about the nearest quarter turn q (`d % 360` is exact, and so is
 * `d - 90 q` by Sterbenz's lemma, since the two are within a factor of 2), then `Fdlibm.sin` and `Fdlibm.cos` are taken of r
 * only, and the quadrant swaps and signs them. This is the reduction of `sinpi`/`cospi` in IEEE 754-2008 (section 9.2) and
 * C23 (7.12.4), with the period in degrees.
 */
export class Degrees {

    /**
     * The sine and the cosine of an angle in degrees.
     *
     * @param degrees the angle (any finite number)
     * @returns `{ sin, cos }`, never -0
     */
    public static sinCos( degrees : number ) : SinCos {
        if (!isFinite( degrees )) return { sin : Number.NaN, cos : Number.NaN };
        const d = degrees % 360;
        const q = Math.round( d / 90 );
        const r = d - 90 * q;
        // sin and cos of the reduced angle: exact at 0 and at ±30 (sin ±0.5), Math's elsewhere
        const s = r == 0 ? 0 : r == 30 ? 0.5 : r == -30 ? -0.5 : Fdlibm.sin( r * RADIANS_PER_DEGREE );
        const c = r == 0 ? 1 : Fdlibm.cos( r * RADIANS_PER_DEGREE );
        const k = ((q % 4) + 4) % 4;
        const [sin, cos] = k == 0 ? [s, c] : k == 1 ? [c, -s] : k == 2 ? [-s, -c] : [-c, s];
        // -0 becomes 0, so a turned coordinate never prints as -0
        return { sin : sin + 0, cos : cos + 0 };
    }

    /**
     * The matrix of a turn about an axis through the origin, by an angle in degrees, right-handed (Rodrigues:
     * R = c I + (1 - c) k k^T + s [k]x, for the unit axis k).
     *
     * The diagonal is written k_i^2 + c (k_j^2 + k_l^2) rather than the usual c + (1 - c) k_i^2: the two are equal for a
     * unit axis, but the usual one rounds 1 - c and adds c back, so a turn about z moved z off by an ulp (a cube turned
     * 95 degrees about z had its top at 9.999999999999998, #239). Written this way no term cancels, and a turn about a
     * coordinate axis leaves that coordinate exactly as it was, at any angle.
     *
     * @param axis the axis (any length but zero; it is divided by its length, exactly for a coordinate axis)
     * @param degrees the angle
     * @returns the 3 by 3 matrix, by rows
     */
    public static rotation( axis : Array<number>, degrees : number ) : Array<Array<number>> {
        const len = Fdlibm.hypot( axis[0], axis[1], axis[2] );
        const [x, y, z] = axis.map( v => v / len );
        const { sin : s, cos : c } = Degrees.sinCos( degrees ), t = 1 - c;
        return [[x * x + c * (y * y + z * z), t * x * y - s * z, t * x * z + s * y],
            [t * x * y + s * z, y * y + c * (x * x + z * z), t * y * z - s * x],
            [t * x * z - s * y, t * y * z + s * x, z * z + c * (x * x + y * y)]];
    }

    /** The sine of an angle in degrees, exact where `sinCos` is. @param degrees the angle */
    public static sin( degrees : number ) : number { return Degrees.sinCos( degrees ).sin; }

    /** The cosine of an angle in degrees, exact where `sinCos` is. @param degrees the angle */
    public static cos( degrees : number ) : number { return Degrees.sinCos( degrees ).cos; }

    /** The tangent of an angle in degrees: 0 at multiples of 180°, ±Infinity at odd multiples of 90°. @param degrees the angle */
    public static tan( degrees : number ) : number { const t = Degrees.sinCos( degrees ); return t.sin / t.cos; }
}
