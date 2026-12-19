// `Constants` contains a collection of default constants used throughout the library. These can be set to adjust verb's
// defaults.

export class Constants {
    //The default euclidean distance that identifies whether two points are coincident
    public static TOLERANCE : number = 1e-6;
    
    //The minimum value to determine whether two floating point numbers are the same
    public static EPSILON : number = 1e-10;

    //The current version of verb
    public static VERSION : string = "3.0.3";
}

// Tolerances of the scene's edges and display (#194), named here so every tolerance is in one place (#297).

/** FaceEdges: a domain side is "on" the domain's edge within this fraction of the domain's size (1 + the two parameter
 * spans), in parameter units. */
export const FACE_SIDE_TOLERANCE = 1e-9;
/** FaceEdges: a domain side collapses to a point (a pole) when its samples all lie within this fraction of (1 + the
 * first sample's distance from the origin), in mm, of the first. */
export const FACE_POLE_TOLERANCE = 1e-9;
/** FaceEdges: a sampled piece of a domain side shorter than this (mm) is no edge: it is nothing at a pole. */
export const FACE_EDGE_ZERO_LENGTH = 1e-12;
/** FaceEdges: two pieces of one kind join into one polyline when the second starts within this fraction of (1 + its
 * distance from the origin) of the first's end. */
export const FACE_EDGE_JOIN_TOLERANCE = 1e-9;
/**
 * How far from 1 the length of a view layer's normal may be for the layer's normals to be written as glTF's NORMAL,
 * which must be unit length. A layer whose normals are all finite and each within this of 1 gets NORMAL; any other gets
 * the attribute `_VIEW_NORMAL`, which no tool checks. It is stricter than the Khronos validator's own tolerance, so a
 * layer this constant lets through is never a validator error.
 */
export const VIEW_NORMAL_LENGTH_TOL = 5e-4;
/**
 * Crossings (#327): a Bézier piece of a NURBS curve counts as straight when its control points all lie within this
 * fraction of the contact distance `tol` of its chord. The edges of a zone of contact between NURBS curves are then known
 * to within this fraction of tol (on each curve), so a decision whose margin is smaller can go either way. Segments,
 * circles and arcs are solved in closed form and do not use it.
 */
export const CROSSING_FLATNESS = 0.125;
/**
 * PointInFace (#253): a parameter interval this narrow, of a Bézier piece's [0, 1], holds one root of its derivative's
 * numerator (an extremum of u(t) or v(t)) to float64's resolution, and a piece's sub-interval this narrow is not halved
 * further when the grid's cells are marked.
 */
export const TRIM_ROOT_RESOLUTION = 1e-15;
/**
 * PointInFace (#253): the derivative's numerator of a Bézier piece is taken as identically zero (the piece constant in u
 * or in v) when all its Bernstein coefficients are within this fraction of the largest product summed into them
 * (f·|X'_i W_j| + f·|X_j W'_i|): a few units in the last place of those products, the round-off of their cancellation.
 */
export const TRIM_ZERO_DERIVATIVE = 1e-13;
/**
 * PointInFace (#253): the pieces' u-ranges in each v-interval, and their boxes on the grid, are padded by this fraction of
 * the face's box: their ends, solved by bisection to float64's resolution, are rounded by a few units in the last place.
 */
export const TRIM_RANGE_PAD = 1e-14;
/**
 * Model face names (#554): two pieces of one split face whose areas differ by less than this fraction (of the larger),
 * or whose centroids differ along an axis by less than this fraction of the face's size (the square root of its area),
 * are tied for their "#k" order and fall to the next key. Mirror-image pieces of the samples differ by less than 1e-4
 * in area (the mesh, the last bits of a sum); distinct pieces by 10 % or more (measured 2026-12-17).
 */
export const PIECE_TIE = 1e-3;

/**
 * The exact view's shape descriptions (#614): the fraction of a part's size within which a primitive's profile is read
 * as an exact shape the GPU preview draws by formula — control points on a chord's line (straight), sections in
 * proportion about the axis (a revolution), a polyhedron's corners behind every face plane (convex), a meridian on the
 * axis. Far below a model's tolerance (1e-3 mm on a 100 mm part is 1e-5), far above round-off (1e-16): a shape that
 * passes is that shape to the last digits a part keeps.
 */
export const DESCRIBE_RELATIVE_TOL = 1e-9;
/**
 * The exact view's zero (#614): a length, or a weight's departure from 1, below this fraction of the part's size (or
 * absolute, on unit weights) counts as none — two profile points that coincide, a polygon side of no length, a
 * polynomial spine written as a rational one with unit weights.
 */
export const DESCRIBE_ZERO = 1e-12;

/** PreviewPlans: how much an operand's box is grown before rays and points are tested against it, as a share of the box's
 * diagonal (with at least PREVIEW_BOX_PAD_MIN), so that a point on the shape's own boundary is never culled by rounding. */
export const PREVIEW_BOX_PAD = 1e-4;
/** PreviewPlans: the least an operand's box is grown (PREVIEW_BOX_PAD), in mm. */
export const PREVIEW_BOX_PAD_MIN = 1e-3;
