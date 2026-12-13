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
