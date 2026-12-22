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
/** Analyze.rationalSurfaceClosestParam: a boundary row of control points is a pole (the surface collapses to one point
 * there) when every point of the row lies within this fraction of the control net's size (the diagonal of its bounding
 * box) of the row's first point; dimensionless, so neither moving nor scaling the surface changes it (#633). */
export const CLOSEST_POLE_TOLERANCE = 1e-9;
/** Analyze.rationalSurfaceClosestParam: the Newton system is singular, and each parameter is stepped on its own, when
 * |det J| is at most this fraction of |J00 J11| + |J01 J10| (dimensionless; on a pole, for a point on the surface, a row
 * of J is zero) (#633). */
export const CLOSEST_SINGULAR_JACOBIAN = 1e-12;
/** Analyze.rationalSurfaceClosestParam, singular system: a parameter is stepped by its own diagonal term of J only when
 * that term is positive and more than this fraction of the larger diagonal term (dimensionless) (#633). */
export const CLOSEST_SINGULAR_DIAGONAL = 1e-12;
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
 * The exact view by rays (#650): a ray direction's component (in the formula's frame) below this, in size, is taken as parallel to the planes it is
 * normal to: a box's slab then bounds nothing when the ray's origin is in it and is missed when it is not, a cap's plane is
 * skipped. The directions are of unit length in the model's frame, so a component this small is zero to every digit a
 * float32 shader keeps (its least normal number is 1.2e-38), at any placement scale a model has.
 */
export const RAY_PARALLEL = 1e-20;

/**
 * The exact view by rays (#650): the t that stands for "no bound" on a box's slab the ray is parallel to (`RAY_PARALLEL`),
 * and for "no crossing" in the shader: far beyond any part (in mm) and within float32's range (3.4e38).
 */
export const RAY_UNBOUNDED = 1e30;

/**
 * The exact view by rays (#650): a quadratic's leading coefficient (of a ray against a cylinder's or a cone's side: |d.xy|^2 - k^2 d.z^2)
 * below this share of |d|^2, in size, is taken as zero, and the equation solved as linear: the ray is parallel to the
 * cylinder's axis or to a line of the cone. Ten digits below the coefficient's own size; a share, not a length, so that a
 * placement's scale (which scales d in the formula's frame) does not change it.
 */
export const RAY_QUADRATIC_FLAT = 1e-12;

/**
 * RayPlans (#650): crossings closer than this along a ray, in mm, are one crossing (`RAY_HAIR_REL` adds a share of the distance): faces
 * of two leaves that coincide (a union of two boxes that touch, a hole cut flush with a face) are found from each leaf's
 * own frame, in float32 in the shader, and differ by rounding alone. The part's membership is read between crossings,
 * never on one, so a face shared by two leaves is not speckled by which side the rounding put a point on.
 */
export const RAY_HAIR_ABS = 1e-4;
// (the grouping rule these two set, in full: `RayPlans.trace`; two different faces of one leaf are never grouped)
/**
 * The share of the distance along a ray added to `RAY_HAIR_ABS`: float32 keeps 24 bits (6e-8 of a number), and a crossing's
 * t comes out of a few products and a square root of numbers of the size of the distance from the eye, so two crossings
 * of one surface from two frames differ by up to a few hundred units in the last place of t. Far below any length the
 * models keep apart (their display tolerance is 0.01 mm at 100 mm from the eye, 1e-4 of the distance).
 */
export const RAY_HAIR_REL = 2e-5;

/** RayPlans: two outline points closer than this, in mm, are one: the same test as the exact profile's (`Model.outlineProfile`), so a side of no length is named as the exact part names it. */
export const RAY_SAME_POINT = 1e-12;

/**
 * RayPlans and `Canonical.hits` (#650): how far past a face's rim a crossing is still taken, as a share of the rim's own
 * measure (a side's length, a prism's height, a disc's radius). The shader computes in float32 (6e-8 of a number): a ray
 * through the rim between two faces could otherwise miss both and leave a pinhole. A crossing taken past a rim changes
 * nothing, as the part's expression is read between crossings, never on one.
 */
export const RAY_RIM = 1e-5;

/**
 * RayRoots (#650, slice 3): a root of a polynomial on [0, 1] is taken as found once Newton's step towards it is shorter
 * than this, in the polynomial's parameter. Newton's steps double the digits near a simple root, so the error after that
 * step is about its square, 1e-14, below the float64 twin's need (1e-9 mm on a part of 1000 mm is 1e-12 of it); the
 * shader's float32 (6e-8 of a number) stops on its own rounding a step or two after it reaches this.
 */
export const RAY_ROOT_RESOLUTION = 1e-7;

/**
 * CanonicalPolyhedron (#650, slice 3): a polyhedron is convex when every corner lies on or below every face's plane to
 * this share of its size. The corners come from the catalogue's exact numbers (a Catalan dual's from a hull, square
 * roots of the golden ratio), which sit on their faces' planes to 1e-15 of the size; a face that folds in by any share
 * a model keeps (1e-6 of the size and more) is far above it.
 */
export const RAY_POLY_CONVEX = 1e-9;

/**
 * CanonicalRevolution (#650, slice 3): a turn of a revolution's crossing polynomial G (a root of G') where |G| is below
 * this share of the size of its terms (the sum of |G_k| s^k) is taken as a root that touches zero. A ray level to the
 * float's precision makes G a square, a(Z - pz W)^2, whose crossings touch zero without changing sign; the shader's
 * float32 evaluates G to about 1e-7 of its terms and the twin's float64 to 1e-16, so one share above both serves both.
 * A turn taken that is no crossing (a ray grazing a surface) gives a crossing where the ray passes within `RAY_RIM` of
 * it, which changes nothing: the part's expression is read between crossings.
 */
export const RAY_TOUCH = 1e-6;
/**
 * CanonicalRevolution (#650, slice 3): the share by which a meridian segment's box is grown before a ray is tested
 * against it, its largest radius and, as a share of the shape's size, its heights. A ray skips a segment whose heights it
 * never reaches while within the segment's largest radius of the axis. The ends of that band come from a square root,
 * which float32 holds to about the root of its precision (sqrt 6e-8 = 2.4e-4) where the ray passes near the radius; a
 * share four times that keeps every segment the ray can meet, and costs no crossing.
 */
export const RAY_SEGMENT_MARGIN = 1e-3;

/**
 * CanonicalTube (#650, slice 3): how many points of a rail's segment seed the search for its point nearest a point,
 * before Newton's steps (a seed within a quarter of the segment of the nearest point, from which Newton converges where
 * the rail turns less than a quarter turn a segment).
 */
export const TUBE_SEEDS = 5;

/**
 * CanonicalTube: the most a packed segment of a rail may turn, in radians: the sum of the angles between its control
 * polygon's legs, which bounds the turn of a polynomial segment's tangent (its hodograph lies in the legs' cone). A
 * segment that turns more is halved (de Casteljau) until it turns less. The foot's seeds and Newton's steps rely on it:
 * a rail through four points far apart is one cubic that turns half a turn, and its foot was found 1.4 mm too far from
 * points across the bend, so the march (which steps by that distance) passed the wall (#650, plan 03-03).
 */
export const TUBE_TURN = Math.PI / 4;

/** CanonicalTube: Newton's steps on (C(s) - q) . C'(s) = 0 from the best seed (quadratic convergence: 4 reach the float's precision from a seed within a quarter). */
export const TUBE_NEWTON = 4;

/**
 * CanonicalTube (#650, slice 4): Newton's steps from the foot last found on a segment along a ray's march, on a polynomial
 * rail (the ray moves little between two points, so the foot moves little: 2 steps where a cold start takes 5 seeds and 4).
 */
export const TUBE_WARM = 2;

/**
 * CanonicalTube: the march's least step, as a share of the tube's radius. The distance to the wall steps the ray, and a
 * step is never shorter than this: two crossings closer than it (a ray that dips less than 1.3e-5 of the radius into the wall) may be
 * passed together, which changes nothing, as the part is read between crossings.
 */
export const TUBE_FLOOR = 0.01;

/**
 * CanonicalTube (#650, slice 4): steps of false position (the Illinois variant) that close in a step holding a crossing.
 * By the wall the distance is near linear along the ray, so each step gains far more than a halving: 6 hold the crossing
 * within the tests' 0.05 mm of the exact wall and the shader within 0.001 mm of the twin, where halvings took 20. (M.
 * Dowell and P. Jarratt, "A modified regula falsi method for computing the root of an equation", BIT 11(2), 1971.)
 */
export const TUBE_ILLINOIS = 6;

/**
 * CanonicalTube (#650, slice 4): the most segments of a rail one ray's march lists, those whose sphere grown by the
 * radius the ray meets: each step then searches only the listed segments whose grown sphere holds the point, and steps at
 * most to the next listed sphere. A ray that meets more searches every segment at each step, as before.
 */
export const TUBE_LIST = 32;

/**
 * CanonicalTube: the most steps of one ray's march through a tube: the least step grows to the ray's range over this where
 * that is longer, so the march always reaches the range's end. The samples' pipes need at most 5,665 (the vine's box
 * diagonal over a hundredth of its radius), so their least step stays a hundredth of the radius.
 */
export const TUBE_STEPS = 8192;

/**
 * The samples per knot span a curve's support is first read at (`CanonicalSupport`, #650 slice 6): the largest of a
 * smooth function of the curve's point (a polynomial of degree at most 3, rational) over the span is bracketed between
 * the samples next to the largest one, then refined. A span of a curve of degree 3 has at most a few local maxima, so 16
 * samples separate them; a maximum missed between samples would be within the curve's turn over 1/16 of a span.
 */
export const SUPPORT_SAMPLES = 16;

/**
 * Where the golden-section search of a support stops, as a share of the knot span (`CanonicalSupport`): at 1e-10 of a
 * span the value is within (1e-10)² of the span's curvature of the maximum, far below a micrometre for any part.
 */
export const SUPPORT_T_TOL = 1e-10;

/**
 * How far an island's box (`RayPlans.plan` with `islands`, #650 slice 6) is grown past its leaves' exact boxes, in mm,
 * and as a share of the largest coordinate of the box: the shader reads the box and the ray in float32, whose step at a
 * coordinate x is about 1.2e-7 |x|, so a ray that meets a leaf at its box's face is never culled by the box.
 */
export const RAY_ISLAND_PAD = 1e-3, RAY_ISLAND_PAD_REL = 1e-6;

/**
 * How far a leaf's box is grown for culling (`RayPlans.plan`, #650 slice 7b), as a share of the box's diagonal: a shape's
 * crossings may lie a hair past its faces by its own tolerance (`RAY_RIM`, 1e-5 of the shape's size: a cylinder's rim, a
 * prism's corner, an extrusion's height), and ten times that keeps every one of them inside the box. The box is also
 * grown by the islands' pad (`RAY_ISLAND_PAD`, `RAY_ISLAND_PAD_REL`), for float32's step at its coordinates.
 */
export const RAY_CULL_PAD_REL = 1e-4;

/** The width of the texture a plan's numbers are read from when they pass the uniforms (`RayPlan.texture`), in texels. */
export const RAY_DATA_WIDTH = 1024;
