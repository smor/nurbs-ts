// The sketch's named tolerances (#322). Every number the sketch compares against is here, with what it measures
// (AGENTS.md, "Tolerances"; the owner's decision on #320: each workspace package names its tolerances in its own
// src/Tolerances.ts, which `npm run audit:strictness` counts like core/Constants.ts). Lengths are in millimetres.

/**
 * The relative size below which an orientation is not recorded and not judged: the sine of the angle at a corner, or of
 * the angle (point, centre, point) of an arc, or the signed distance of a centre or point to a line divided by the
 * length that distance is compared with. A drawing whose corner is straight to one part in a million records no sign
 * for it (it is neither left nor right), and a solved corner that close to straight is not called a flip: only a sign
 * that is clearly the other one is. At a solved point the coordinates are exact to about 1e-15 relative, so a sign that
 * is truly kept is never mistaken for a flip. The same relative size says that a free point's velocity follows the curve
 * it lies on (the sine between the two directions), when the report names the curve it slides along.
 */
export const SIGN_TOLERANCE = 1e-6;

/**
 * The length at or below which a segment counts as having no length, and a circle or an arc no radius (mm): about
 * ten thousand units in the last place at 100 mm, far above what a solved sketch leaves (1e-13 mm), and far below
 * anything a part can be drawn with.
 */
export const ZERO_LENGTH = 1e-9;

/**
 * The contact distance of the crossing check (mm), given to `Crossings.of` (#327): two curves of the solved sketch closer
 * than this are in contact. It is far above what solving leaves at a shared end (1e-13 mm) and far below a printer's
 * resolution (0.05 mm), so a profile that really crosses itself is always seen and a shared corner is never doubled.
 */
export const CONTACT_TOLERANCE = 1e-6;

/**
 * The distance at or below which two points are said to be in the same place, or a point on the line through two
 * others, in the check "aligned by chance" (mm). The check then asks the constraints whether they explain it.
 */
export const ALIGNED_TOLERANCE = 1e-6;

/**
 * How far, relatively, the gradient of a degeneracy (two points coinciding, three collinear) may stick out of the span
 * of the constraints' gradients and still be called explained by them (Foufou and Michelucci 2012, §4.4): the part of
 * the unit gradient that lies in the kernel of the Jacobian. The same size as the diagnosis's RANK_TOLERANCE, for the
 * same reason: a true zero lands far below it at a solved point.
 */
export const EXPLAINED_TOLERANCE = 1e-9;
