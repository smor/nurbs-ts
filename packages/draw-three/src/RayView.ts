// The exact view by rays (#650, slice 2): the part drawn by casting one ray per pixel against its operands' formulas, with
// no mesh at all. One triangle covers the canvas; for each pixel the fragment shader makes the camera's ray and calls the
// plan's `rayTrace` (nurbs-ts `RayPlans.plan`), which finds every point where the ray crosses an operand's surface by
// formula and keeps the nearest where the ray enters the part. A slider that changes sizes changes numbers only: no mesh
// is made or uploaded, and the surfaces drawn are the exact ones (a bore is a circle, not a polygon). The plan's GLSL
// arrives as data (generated from the same numbers as the kernel's own formulas), so this file knows no kind of solid.
// (S. D. Roth, "Ray casting for modeling solids", Computer Graphics and Image Processing 18(2), 1982.)
// Since slice 5 the hits are lit as the mesh view lights its faces, by three.js's own physical material in the mesh view's
// environment, each face in the looks the built part gives it (`looks`).
// Limits: docs/architecture.md, "View adapters and the overlay layer (#650)".
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { LOOK_BOX_ROW, LOOK_ROWS, PLAIN_FEATURES, featureDefines, featureKey, lookData, lookGlsl } from "./RayLooks.js";
import { LOOK_LAYERS, MOTIF_NONE, MOTIF_NUMBERS } from "./Looks.js";
import type { LookFeatures } from "./RayLooks.js";
import { createSvgAtlas, svgsOf } from "./SvgMotifs.js";
import type { SvgHost } from "./SvgMotifs.js";
import type { PreviewCamera, PreviewOutput } from "./Preview.js";
import type { DrawImage, DrawLook, DrawMaterial } from "./Types.js";

/**
 * A part to draw by rays, as nurbs-ts `RayPlans.plan` gives it: `key` names the program (while it stays the same, an update
 * is new numbers alone), `glsl` declares the uniforms `uPreviewRows` and `uPreviewValues` (arrays of vec4 that `rows` and
 * `values` fill), `const float RAY_UNBOUNDED` (the t of a miss) and `void rayTrace( vec3 o, vec3 d )`, which leaves the
 * nearest point of the part on the ray in `gT` (`RAY_UNBOUNDED` when it misses), `gN`, `gLeaf` and `gFace`; `faces` names
 * each leaf's faces, by `gFace`. The view reads a miss through the plan's own `RAY_UNBOUNDED`, so the two never differ.
 */
export interface RayData {
    key : string; glsl : string; rows : Float32Array; values : Float32Array; faces : ReadonlyArray<ReadonlyArray<string>>;
    /** The faces' names as one text (nurbs-ts `RayPlan.facesKey`), to tell at once whether they changed; made here when left out. */
    facesKey? : string;
    /**
     * A box that holds the part (nurbs-ts `RayPlans.bounds`), which `volume` casts its grid of rays across; without it, or
     * null, no volume is measured. The plan's `glsl` then declares `float rayLength( vec3 o, vec3 d )` too.
     */
    bounds? : { min : [number, number, number], max : [number, number, number] } | null;
    /**
     * Whether `glsl` reads `rows` then `values` from the float texture `uPreviewData` (nurbs-ts `RayPlan.texture`,
     * `RAY_DATA_WIDTH` = 1024 texels a row) rather than the two uniform arrays: a shelf past the uniforms (#650 slice 6).
     */
    texture? : boolean;
    /** With `texture`: the texels a row of that texture holds, as the plan's GLSL reads it (nurbs-ts `RayPlan.dataWidth`). */
    dataWidth? : number;
    /** On a shelf, the piece (its output's name) each leaf is of: the pick names the piece (`RaysAdapter`). */
    pieces? : ReadonlyArray<string>;
    /**
     * The same plan's faster program (nurbs-ts `RayPlan.fast`, #650 slice 7b): the same numbers and the same pictures as
     * `glsl`, drawn faster but compiled longer. The view draws `glsl` first, then compiles this in the background and swaps
     * it in (`kept`); once it has compiled, a plan of the same key goes to it at once.
     */
    fast? : string;
    /**
     * The part's tree for the generic program (nurbs-ts `RayPlan.code`, #650 slice 7c): with it, and a view made with
     * `RayViewOptions.generic`, the part's first picture is the generic program's, with no compile; its own program
     * (`fast`, else `glsl`) takes over once compiled. Without it, the plan is drawn as in slice 7b.
     */
    code? : Float32Array;
    /**
     * With `texture`: spans of the plan's numbers to upload again although they did not change, as `[start, length]`
     * pairs of floats counted from the first of `rows` (`values` follow them). Auto's trial (#650 slice 7e) sends the same
     * shelf again and again, and is to cost what a value that changes one piece costs: the piece's numbers are uploaded
     * as a value's would be. The same numbers, so the same picture.
     */
    reupload? : ReadonlyArray<readonly [number, number]>;
}

/**
 * The generic program a view is made with (nurbs-ts `RayPlans.GENERIC`, #650 slice 7c): its GLSL, which declares what a
 * plan's `glsl` does and reads the plan's `code`, `rows` and `values`, in that order, from the float texture
 * `uPreviewData`, `width` texels a row (nurbs-ts `RayPlans.GENERIC_WIDTH`).
 */
export interface RayGeneric { glsl : string; width : number }

/**
 * Which programs a view draws (`RayView.role`, #650 slice 7c): `whole`, a view alone (the generic program first where it
 * can, else the plan's first program, then the part's own program swapped in); `front`, the view on screen of a pair of
 * workers (the generic program, or the part's own program once this view has it: it compiles no part's program where
 * the generic program can draw the part); `back`, the other view of the pair (the part's own program, its faster one
 * where it has one, compiled and drawn at once, never the generic one); `back-first`, the same with the plan's first
 * program (`glsl`) unless this view compiled its faster one before (during a drag, as a view alone compiles a new tree's
 * first program then; its faster one waits for the rest). Every role keeps the part's own program it last showed aside
 * while the generic program draws another tree, and draws it again at once, with no compile, when its tree comes back.
 */
export type RayRole = "whole" | "front" | "back" | "back-first";

/** The part's volume by rays: `RayView.volume`. */
export interface RayVolume {
    /** The volume, in mm³. */
    volume : number;
    /** The grid's side: n by n rays. */
    n : number;
}

/**
 * A frame's time on the GPU (`RayView.frameTime`), in ms, or why there is none: the GPU did not finish within
 * `FENCE_WAIT_MS` (`timeout`), the latest plan's program is not the one drawn yet or another plan came meanwhile
 * (`superseded`: ask again), the context is lost or the wait failed (`lost`), or the rays do not draw the part here
 * (`none`: a software GPU, a part they do not cover, a shader that did not compile).
 */
export type FrameTime = { ms : number } | { missed : "timeout" | "superseded" | "lost" | "none" };

/** How a ray view is made. */
export interface RayViewOptions {
    /** The largest pixel ratio drawn. */
    maxPixelRatio : number;
    /** The camera's vertical field of view, in degrees. */
    fov : number;
    /** The part's colour and the colour behind it, as CSS colours. */
    color : string;
    background : string;
    /** Whether the ground grid of the mesh view (a 200 mm square of 10 mm cells on z = 0) is drawn behind the part. */
    grid : boolean;
    /** The tone mapping's exposure (ACES filmic), as the mesh view's (`DrawingOptions.exposure`); 1 when left out. */
    exposure? : number;
    /** The roughness and metalness of a face with no look, as the mesh view's plain material's; 0.45 and 0.15 when left out. */
    plain? : Pick<DrawMaterial, "roughness" | "metalness">;
    /** Called when the picture is to be drawn again by itself: an SVG motif the looks wear has been read (`motifs`). */
    changed? : () => void;
    /**
     * Called when the view has put another program of the part in place by itself and drawn it (the part's own program in
     * the generic program's place, or its faster one): a worker tells the page its state then (#650 slice 7c).
     */
    swapped? : () => void;
    /** The pixel ratio a `size` without one draws at (capped by `maxPixelRatio`); the page's `devicePixelRatio` when left out (a worker has none). */
    pixelRatio? : number;
    /** Where the SVG motifs are drawn (`SvgHost`): the page's when left out; in a worker, one the page reads them for (#650 slice 7b). */
    svgHost? : SvgHost | null;
    /**
     * The generic program (`RayGeneric`, #650 slice 7c), compiled in the background when the view is made, and drawn once
     * on a one-pixel target and on the canvas (before any part), so that neither its compile nor the driver's work at its
     * first draw waits in front of a part's first picture. Left out or null: every plan is drawn as in slice 7b.
     */
    generic? : RayGeneric | null;
    /**
     * Whether the generic program is compiled as soon as the view is made (true when left out), or at the first call of
     * `generic()`: a pair's second view waits for the first's, which then finds the browser's shader cache warm.
     */
    warm? : boolean;
}

/**
 * What a ray view's programs are (`RayView.programs`, #650 slice 7b): the latest plan's key, the key of the program shown
 * (null for none), whether it has been drawn and finished, whether it is the program kept (`keeping`), and why the latest
 * plan's program cannot be drawn (null when it can); `generic`, whether the program shown is the generic one (#650 slice
 * 7c). A worker's view sends it to the page after each change.
 */
export interface RayPrograms { latest : string; shown : string | null; drawn : boolean; keeping : boolean; failure : string | null; generic? : boolean }

/** A box of the model's frame, in mm. */
export interface RayBox { min : [number, number, number], max : [number, number, number] }

/** What is under a pixel of a ray view: the leaf and its face the ray enters the part by, and that face's persistent name. */
export interface RayPick { leaf : number; face : number; name : string }

/** A part drawn by rays on a canvas: what `createRayView` returns. Every argument and result is plain data. */
export interface RayView {
    /**
     * Takes a plan. Says what it cost: `uniforms` when only numbers changed (a slider moved), `program` when a shader is to
     * be built for another tree. A new program is compiled in the background where the browser can
     * (KHR_parallel_shader_compile): the picture of the program before stays until `drawn` says the new one is on screen.
     */
    update( data : RayData ) : "uniforms" | "program";
    /**
     * Resolves once the latest plan's program is compiled and a picture of it has been drawn on the canvas and finished
     * by the GPU (true), or with false when a later plan of another tree took its place first. Until then, what the canvas
     * shows is the program before's, or nothing.
     */
    drawn() : Promise<boolean>;
    /**
     * Why the latest plan's program cannot be drawn (its shader did not compile or link, with the driver's log), or null:
     * then `drawn` resolves false and the picture before stays.
     */
    failure() : string | null;
    /** Whether the canvas shows the latest plan's program (`drawn` has resolved true, and no other tree came since). */
    current() : boolean;
    /**
     * Resolves once the program the view keeps for the latest plan is on the canvas and a picture of it finished by the
     * GPU: its faster program (`RayData.fast`) where it has one, swapped in after the first picture, or its only one (true);
     * false when a plan of another tree took its place first, or the latest plan's program cannot be drawn. A faster
     * program that does not compile leaves the first one kept.
     */
    kept() : Promise<boolean>;
    /**
     * Whether a value is being dragged or typed now. The faster program's compile starts only once no input has come for
     * `RAY_SWAP_IDLE_MS` (and as long after the first picture), and a faster program compiled during a drag is swapped in
     * once it ends: a compile in the GPU's process delays the frames of a drag (#650 slice 7b).
     */
    moving( on : boolean ) : void;
    /** Whether the canvas shows the program the view keeps for the latest plan (`kept` has resolved true). */
    keeping() : boolean;
    /**
     * Which programs the view draws from the next plan of another tree on (`RayRole`, #650 slice 7c); `whole` until set.
     */
    role( r : RayRole ) : void;
    /**
     * Resolves once the generic program is compiled and drawn once in this view's context (true), or with false when the
     * view has none or it did not compile (#650 slice 7c). Starts its compile if the view was made with `warm` false.
     */
    generic() : Promise<boolean>;
    /** The programs' state (`RayPrograms`). */
    programs() : RayPrograms;
    camera( c : PreviewCamera ) : void;
    /**
     * Sets the picture's size in CSS pixels; with `pixelRatio`, the device pixels drawn per CSS pixel (at most the view's
     * `maxPixelRatio`), which the canvas stretches to its size: 1 draws a quarter of a ratio 2 screen's pixels, sooner (a
     * part being dragged). Without it, the ratio of the screen.
     */
    size( width : number, height : number, pixelRatio? : number ) : void;
    /** Draws the part on the canvas (nothing before the first program is ready). */
    render() : void;
    /**
     * How long this device takes to draw the latest plan's picture at `width` by `height` device pixels, in ms: drawn
     * offscreen (the canvas keeps its picture), from the draw's start to a fence the GPU signals once it has finished
     * (polled without holding the page, `settled`), or why there is none (`FrameTime`: a timeout past `FENCE_WAIT_MS`, a
     * plan superseded or not drawn yet, a lost context) (#650, slice 7: what Auto measures a part by).
     */
    frameTime( width : number, height : number ) : Promise<FrameTime>;
    /**
     * When the GPU has finished the commands sent so far (a picture just drawn), as `performance.now()`; null when it
     * cannot say (no fence, a wait that failed, a lost context) or did not finish within `FENCE_WAIT_MS`.
     */
    settled() : Promise<number | null>;
    /** Resolves once every SVG motif the looks given wear is drawn in the atlas, or known unreadable, with its cells in use, their side and why it cannot draw (null when it can). */
    motifs() : Promise<{ cells : number, cell : number, failure : string | null }>;
    /** A picture of the given kind, at the canvas's size in device pixels, rows from the top (`PreviewOutput`; `leaf` has the face plus one in green). */
    image( output : RayOutput ) : DrawImage;
    /**
     * How the part is shaded in the `shaded` picture, from the next render: lit in its looks (`studio`), reflection lines
     * (`zebra`, `stripes` of them round the view) or the mean curvature (`curvature`, full colour at `curvatureScale` 1/mm),
     * as the mesh view's analysis (`Drawing.shading`). Between Studio and Zebra a uniform, which compiles nothing; to or from
     * Curvature, the plan's program with or without its probe rays, compiled in the background (`drawn` says when it is
     * on screen, the picture before staying until then). The `curvature` picture is measured only under Curvature.
     */
    shading( mode : RayShading, options? : { stripes? : number, curvatureScale? : number } ) : void;
    /**
     * The volume of the latest plan's part by rays: n by n parallel rays cast up the z axis across its box (`bounds`), one
     * in each cell at a place drawn from the cell's index (jittered, so that a part's straight edges do not line up with the
     * grid and err the same way all along), each giving how much of it lies in the part (`rayLength`); their sum times a
     * cell's area. A program of its own, compiled once per tree in the background; drawn once the GPU has finished the
     * picture before it (so that it never delays that picture), and read back without holding the page (fences). Null when the plan has no box, the device cannot draw to float pixels (EXT_color_buffer_float), a plan of
     * another tree came before it was measured, or a ray met more crossings than its plan's windows hold (its length is not
     * known, and a sum without it would be too small). (The jitter: PCG's output function, M. E. O'Neill, "PCG: A family of
     * simple fast space-efficient statistically good algorithms for random number generation", HMC-CS-2014-0905, 2014.)
     */
    volume( n : number, box? : RayBox, island? : number ) : Promise<RayVolume | null>;
    // (`box` and `island`: on a shelf, an island's box and index, #650 slice 6: the grid spans the box and each ray's
    // length counts that island alone)
    /** What the ray through these coordinates (CSS pixels from the canvas's top left) meets first, or null for nothing. */
    pick( x : number, y : number ) : RayPick | null;
    /** `image`, as a promise: a worker's view (`createWorkerRayView`) answers it, where `image` cannot. */
    picture( output : RayOutput ) : Promise<DrawImage>;
    /** `pick`, as a promise: a worker's view answers it; its `pick` gives the latest answer it has. */
    pickAt( x : number, y : number ) : Promise<RayPick | null>;
    /**
     * Drops the programs, drawn or compiling, once a lost context is restored (they went with it): the next `update`
     * compiles its plan again, and `current()` is false until that program has been drawn and finished by the GPU; the
     * lighting environment is drawn again too.
     */
    forget() : void;
    /** Sets the part's colour and the colour behind it, as CSS colours (a theme changed), for the next `render`. */
    colors( color : string, background : string ) : void;
    /**
     * Dresses the faces in the scene's looks (by the built part's face names, as the mesh view's `solid` takes them; null or
     * none: every face in the plain material), their bands and friezes placed in `box`, the built part's box (null: the
     * plan's own `bounds`). Kept across plans: a later plan of the same part takes the same looks, and its box is `box`
     * moved by how much the plan's `bounds` moved, side by side, since the plan these looks were given with (a dragged
     * value's part, before it is built). Drawn at the next `render`.
     */
    looks( looks : ReadonlyArray<DrawLook> | null, box : RayBox | null, leafBoxes? : ReadonlyArray<RayBox | null> ) : void;
    // (`leafBoxes`: on a shelf, each leaf's own box for its paint, its piece's built box where the shelf moved it)
    /** Lights the face of a leaf up (leaf -1 for none), at the next `render`, as the mesh view does (its warm tint). */
    highlight( leaf : number, face : number ) : void;
    /**
     * How many vec4 of uniforms a fragment shader may take on this device (MAX_FRAGMENT_UNIFORM_VECTORS). The ray view's own
     * shader takes `RAY_OWN_VECTORS` of them: a plan's `maxVectors` is this less `RAY_OWN_VECTORS`. Null while the context
     * is lost (the device's limit is unknown then: no plan is to be made, or refused, for it).
     */
    uniformVectors() : number | null;
    dispose() : void;
}

/**
 * The uniform vectors the ray view's own shader takes besides a plan's: its camera, colours, picks and looks, and three's
 * physical material's (its lighting, the view matrix). Counted from the linked program by test/testRayLooks.cjs.
 */
export const RAY_OWN_VECTORS = 64;

/**
 * The pictures a ray view gives (`image`): the preview's, and the mean curvature at each pixel's hit (`curvature`: H,
 * signed, in red, green and blue as 24 bits over [-CURVATURE_RANGE, CURVATURE_RANGE] /mm; alpha 255 where it is known, 0
 * where it is not: a miss, or a probe that left the face). It is measured only while the shading is Curvature, whose
 * program carries the probes; under Studio or Zebra its alpha is 0 everywhere.
 */
export type RayOutput = PreviewOutput | "curvature";
/** How the part is shaded by rays (`RayView.shading`): lit in its looks, reflection lines, or the mean curvature. */
export type RayShading = "studio" | "zebra" | "curvature";
const OUTPUTS : Array<RayOutput> = ["shaded", "depth", "normal", "leaf", "curvature"];
const SHADINGS : Array<RayShading> = ["studio", "zebra", "curvature"];
/**
 * What a plan's key takes for its Curvature variant: the program with the probe rays (`RAY_CURVATURE`), compiled only when
 * Curvature is chosen, so that Studio and Zebra never pay for the probes' copy of the plan (each call site of rayTrace is
 * one, and the probes' made the first picture 13 to 35 % slower to compile on a laptop GPU).
 */
const CURVATURE_KEY = " +curvature";
/** The mean curvature the `curvature` picture spans, either side of 0, in 1/mm (a radius of a quarter of a mm). */
export const CURVATURE_RANGE = 4;
/**
 * The probes' step for the curvature (mm): each of the four probe rays starts this far from the hit along a tangent and
 * along the normal (D-08). Small against any radius the editor makes (the error of the central differences is O(h² κ³)),
 * large against float32's spacing near the hit: never under CURVATURE_STEP_SHARE of the hit's distance from the origin.
 */
const CURVATURE_STEP = "0.02", CURVATURE_STEP_SHARE = "2e-5";
/**
 * The least |det A| of the probes' tangent displacements, as a share of h²: for two probes a quarter turn apart it is
 * about h² (one-sided) to 4 h² (central); under this share the two displacements are parallel to float32's precision
 * (the probes met a crease, or a point where the surface folds), and no curvature is given.
 */
const CURVATURE_DEGENERATE = "1e-6";
const DEFAULT_NEAR = 1, DEFAULT_FAR = 5000;
/**
 * The longest `settled` and `frameTime` wait for the GPU to finish, in ms: past it they answer null (a GPU that takes this
 * long for one picture draws nothing by rays a person could follow; Auto counts the probe as failed).
 */
export const FENCE_WAIT_MS = 2000;
/**
 * How long no value has been dragged or typed, and the first picture has been on the canvas, before a plan's faster
 * program starts compiling in the background, in ms (`RayView.moving`). Measured on a recent laptop GPU (2026-12-22): the
 * vine column dragged while its faster program compiled took 34 ms a value against 17 to 27 without the compile.
 */
const RAY_SWAP_IDLE_MS = 1500;
/** How often a faster program waiting for the input to stop asks again, in ms. */
const RAY_SWAP_POLL_MS = 100;
// the ground grid, as the mesh view's (View.ts: GridHelper( 200, 20, 0x888888 ) at 18 % opacity): its side and its cell in
// mm, its grey (sRGB) and how much of it shows
const GRID_SIZE = 200, GRID_CELL = 10, GRID_GREY = "0.533", GRID_OPACITY = "0.18";
// the tint a lit-up face's colour is multiplied by (the mesh view's, Parts.ts LIT, through its vertex colours)
const HIGHLIGHT = "vec3( 1.25, 0.78, 0.45 )";
// the mesh view's plain material's roughness and metalness (editor/main.tsx plainLook)
const PLAIN_ROUGHNESS = 0.45, PLAIN_METALNESS = 0.15;
// the clear coat's roughness, as the looks' materials' (Looks.ts)
const COAT_ROUGHNESS = 0.08;
// where an edge is: the leaf, face or relative depth changes across the pixel's 2 x 2 neighbourhood by more than this
const EDGE_DEPTH = "0.02";
// the least depth the relative change is divided by, in mm (a hit nearer the eye than this is not told apart)
const EDGE_NEAR = "1e-3";
// an edge ray on the centre's leaf and face whose depth differs from the centre's by at most this share, and whose normal
// (turned to the eye) is within SAME_NORMAL of the centre's, takes the centre's light: the same stretch of surface. The
// share is half the edge test's, so that a face seen twice across a depth edge is lit at each place
const SAME_HIT = "0.01";
// the least cosine between such a ray's normal and the centre's: cos 2 degrees. Past it (a grazing silhouette, a fold or a
// crease within one face) the ray is lit on its own
const SAME_NORMAL = "0.99939";
// a ray whose direction rises or falls less than this (a unit vector's z) is taken as level: it meets no ground
const GRID_LEVEL = "1e-9";

// how far under the part's box the volume's rays start, in mm (they start outside the part, below its lowest point)
const VOLUME_BELOW = "1.0";

const VERTEX = `
in vec3 position;
void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

// the volume's program (`volume`): the plan's rayLength along an n x n grid of parallel rays up the z axis
const volumeFragment = ( glsl : string ) => `
// (the plan's GLSL declares rayLength for this program only)
#define RAY_VOLUME
precision highp float;
precision highp int;
out vec4 outColor;
${glsl}
uniform vec3 uVolMin;
uniform vec3 uVolMax;
uniform float uVolN;
${glsl.includes( "#define RAY_ISLANDS" ) ? "uniform int uVolIsland;\n" : ""}void main() {
    // one ray per cell of an n x n grid over the box, upward from under it; the length inside, in mm. Each ray at a place
    // of its cell drawn from the cell's index by an integer hash, exact on every GPU (a sine's precision is the driver's:
    // a sine-based jitter would put the rays elsewhere on another machine)
    uvec2 c = uvec2( floor( gl_FragCoord.xy ) );
    uint hx = c.x * 747796405u + c.y * 2891336453u + 1u;
    hx = ((hx >> ((hx >> 28u) + 4u)) ^ hx) * 277803737u; hx = (hx >> 22u) ^ hx;
    uint hy = hx * 747796405u + 2891336453u;
    hy = ((hy >> ((hy >> 28u) + 4u)) ^ hy) * 277803737u; hy = (hy >> 22u) ^ hy;
    vec2 jitter = vec2( float( hx >> 8u ), float( hy >> 8u ) ) / 16777216.0;
    vec2 xy = mix( uVolMin.xy, uVolMax.xy, (floor( gl_FragCoord.xy ) + jitter) / uVolN );
    // (green: 1 when the ray's crossings outran its plan's windows, its length then unknown)
${glsl.includes( "#define RAY_ISLANDS" ) ? "    // a shelf: one piece's volume counts its own island alone (-1: every island) (#650 slice 6)\n    gLengthIsland = uVolIsland;\n" : ""}    float len = rayLength( vec3( xy, uVolMin.z - ${VOLUME_BELOW} ), vec3( 0.0, 0.0, 1.0 ) );
    outColor = vec4( len, gOver ? 1.0 : 0.0, 0.0, 1.0 );
}
`;

// What the ray picture's program adds to three's physical material (its fragment shader is otherwise three's own, whose
// `main` becomes `rayLit`, the lighting of one hit): the view's uniforms, the plan, the looks, the camera's rays, and the
// hit three's lighting reads in place of a rasterised fragment's (`vViewPosition`, the normal, the look's colour,
// roughness, metalness and glaze).
// where a hit's paint is placed: the part's box (slice 5's lines, so that a part's shader is the same text), or on a shelf
// each leaf's own box, its piece's, from the looks' texture (#650 slice 6)
const PART_PAINT_BOX = `        float h = ( rayP.z - uLookBox.z ) / max( uLookBox.w - uLookBox.z, 1e-6 );
        float a = atan( rayP.y - uLookBox.y, rayP.x - uLookBox.x ) / 6.2831853 + 0.5;`;
const SHELF_PAINT_BOX = `        vec4 own = lookRow( rayLeaf, ${String( LOOK_BOX_ROW )} ), lb = own.w > own.z ? own : uLookBox;
        float h = ( rayP.z - lb.z ) / max( lb.w - lb.z, 1e-6 );
        float a = atan( rayP.y - lb.y, rayP.x - lb.x ) / 6.2831853 + 0.5;`;
const rayDeclarations = ( glsl : string, curvature : boolean, f : LookFeatures ) => `${curvature ? "#define RAY_CURVATURE\n" : ""}${featureDefines( f )}
uniform int uOutput;
uniform vec3 uBackground;
uniform vec3 uEye;
uniform vec3 uForward;
uniform vec2 uRange;
uniform vec2 uViewport;
uniform mat4 uUnproject;
uniform int uPick;
uniform vec2 uPickNdc;
uniform int uHiLeaf;
uniform int uHiFace;
uniform int uGrid;
uniform vec3 uPlain;
uniform vec2 uPlainRM;
uniform highp sampler2D uLooks;
uniform int uLooked;
uniform vec4 uLookBox;
uniform int uShade;
uniform float uStripes;
uniform float uCurvatureScale;
${glsl}
${lookGlsl( f )}
// the camera's ray through a point of the canvas, in device pixels
void rayAt( vec2 px, out vec3 o, out vec3 d ) {
    vec2 ndc = px / uViewport * 2.0 - 1.0;
    vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
    o = a.xyz / a.w;
    d = normalize( b.xyz / b.w - o );
}
// a t at or past this is a miss: the plan's RAY_UNBOUNDED (declared by its glsl above), with a margin for float32
const float RAY_MISS = 0.1 * RAY_UNBOUNDED;
// the camera's trace: a hit past the far plane (its depth along the view's axis beyond uRange.y) is a miss, in every
// picture and in the pick, as the mesh view clips it there (the near plane needs no test: the rays start on it)
void viewTrace( vec3 o, vec3 d ) {
    rayTrace( o, d );
    if (gT < RAY_MISS && dot( o + gT * d - uEye, uForward ) > uRange.y) { gT = RAY_UNBOUNDED; gLeaf = -1; gFace = -1; gN = vec3( 0.0 ); }
}
// the hit being lit: its point (model frame), its normal turned to the eye (model and view frames), its leaf and face;
// the geometry roughness of the pixel (rayDxy, from the centre rays); its look's roughness, metalness and glaze
vec3 rayP;
vec3 rayN;
vec3 rayViewN;
int rayLeaf;
int rayFace;
vec3 rayDxy;
float gLookRough;
float gLookMetal;
float gLookCoat;
// the hit of the last trace on the ray o + t d, for three's lighting: vViewPosition is three's varying, here a global
vec3 vViewPosition;
void rayHit( vec3 o, vec3 d ) {
    rayP = o + gT * d;
    vec3 n = normalize( gN );
    // the normal faces the eye: a formula's normal has no set side, and the part's surface is seen from outside
    if (dot( n, d ) > 0.0) n = -n;
    rayN = n;
    vViewPosition = -( viewMatrix * vec4( rayP, 1.0 ) ).xyz;
    rayViewN = normalize( ( viewMatrix * vec4( n, 0.0 ) ).xyz );
    rayLeaf = gLeaf; rayFace = gFace;
}
vec4 lookRow( int column, int row ) { return texelFetch( uLooks, ivec2( column, row ), 0 ); }
// the hit's style in the looks' texture, or -1 for none (the plain material)
int rayStyle() {
    if (uLooked == 0 || rayLeaf < 0 || rayFace < 0) return -1;
    vec4 l = lookRow( rayLeaf, 0 );
    if (float( rayFace ) >= l.y - 0.5) return -1;
    return int( lookRow( int( l.x + 0.5 ) + rayFace, 1 ).x + 0.5 ) - 1;
}
// the hit's colour (linear), roughness, metalness and glaze, as the mesh view's materials give them (Looks.ts): the plain
// material's, or its look's material, grain and paint in the built part's box; a lit-up face tinted as the mesh view's
// (compiled for what the part's looks use: RAY_LOOKS, RAY_GRAIN, RAY_LAYERS, the motifs; LookFeatures)
void rayLook( inout vec3 colour ) {
    colour = uPlain; gLookRough = uPlainRM.x; gLookMetal = uPlainRM.y; gLookCoat = 0.0;
#ifdef RAY_LOOKS
    int s = rayStyle();
    if (s >= 0) {
        vec4 m = lookRow( s, 2 ), q = lookRow( s, 3 );
        if (m.a > 0.5) { colour = m.rgb; gLookRough = q.x; gLookMetal = q.y; gLookCoat = q.z; }
#ifdef RAY_GRAIN
        colour = lookGrain( colour, rayP, q.w );
        gLookRough = lookGrainRoughness( gLookRough, rayP, q.w );
#endif
#if RAY_LAYERS > 0
${glsl.includes( "#define RAY_ISLANDS" ) ? SHELF_PAINT_BOX : PART_PAINT_BOX}
        int layers = int( lookRow( s, 4 ).x + 0.5 );
        for (int i = 0; i < RAY_LAYERS; i++) {
            if (i >= layers) break;
            vec4 c = lookRow( s, 5 + 2 * i ), span = lookRow( s, 6 + 2 * i );
            colour = lookLayer( colour, c.rgb, int( c.a + 0.5 ), span.xyz, h, a );
        }
#endif
    }
#endif
    if (rayLeaf == uHiLeaf && rayFace == uHiFace) colour *= ${HIGHLIGHT};
}
// the mean curvature at the hit p of the centre ray, on its leaf and face, with n its normal turned to the eye (outward:
// the part is seen from outside), by four probe rays cast down -n from p + h (±t + n) for two tangents t: the hits q and
// their normals m, as central differences (relative error O(h² κ²)), solve the Weingarten equation dn = M dp on the
// tangent plane (M = B A^-1, A the tangent coordinates of the two q differences, B the m differences'), and
// H = -tr(M) / 2, negative where the part bulges, as the mesh view's (ExactSurface.ts). Where one probe of a tangent
// leaves the face (within h of an edge), that tangent's difference is one-sided, from p and n (relative error O(h κ)).
// Do Carmo, "Differential Geometry of Curves and Surfaces", Prentice-Hall, 1976, section 3-2 (the shape operator). False
// when both probes of a tangent leave the face, or the displacements are parallel (CURVATURE_DEGENERATE).
#ifdef RAY_CURVATURE
bool rayCurvature( vec3 p, vec3 n, int leaf, int face, out float H ) {
    H = 0.0;
    float h = max( ${CURVATURE_STEP}, ${CURVATURE_STEP_SHARE} * length( p ) );
    vec3 t1 = normalize( cross( n, abs( n.z ) < 0.9 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 ) ) ), t2 = cross( n, t1 );
    vec3 q[4];
    vec3 m[4];
    bool on[4];
    // (one trace in a loop: each call site of rayTrace is a copy of the plan in the compiled shader)
    for (int i = 0; i < 4; i++) {
        vec3 t = ( i < 2 ? t1 : t2 ) * ( i == 0 || i == 2 ? 1.0 : -1.0 );
        rayTrace( p + h * ( t + n ), -n );
        on[i] = gT < RAY_MISS && gLeaf == leaf && gFace == face;
        q[i] = p + h * ( t + n ) - gT * n;
        vec3 g = normalize( gN );
        m[i] = dot( g, n ) < 0.0 ? -g : g;
    }
    // each tangent's difference: central where both its probes stay on the face, one-sided from the hit where one does
    vec3 a1, a2, b1, b2;
    if (on[0] && on[1]) { a1 = q[0] - q[1]; b1 = m[0] - m[1]; }
    else if (on[0]) { a1 = q[0] - p; b1 = m[0] - n; }
    else if (on[1]) { a1 = p - q[1]; b1 = n - m[1]; }
    else return false;
    if (on[2] && on[3]) { a2 = q[2] - q[3]; b2 = m[2] - m[3]; }
    else if (on[2]) { a2 = q[2] - p; b2 = m[2] - n; }
    else if (on[3]) { a2 = p - q[3]; b2 = n - m[3]; }
    else return false;
    mat2 A = mat2( dot( a1, t1 ), dot( a1, t2 ), dot( a2, t1 ), dot( a2, t2 ) ), B = mat2( dot( b1, t1 ), dot( b1, t2 ), dot( b2, t1 ), dot( b2, t2 ) );
    if (abs( determinant( A ) ) < ${CURVATURE_DEGENERATE} * h * h) return false;
    mat2 M = B * inverse( A );
    H = -0.5 * ( M[0][0] + M[1][1] );
    return true;
}
#endif
// the analysis shading of the hit set by rayHit, as the mesh view's (ExactSurface.ts, analysisMaterial): zebra, the
// reflected view ray's angle round the view's vertical axis in stripes (w: the stripes' width in a pixel, from the centre
// ray), or the mean curvature H, diverging, blue concave, white flat, red convex at uCurvatureScale
vec3 rayAnalysis( float w, float H ) {
    vec3 viewN = rayViewN, colour;
    if (uShade == 2) {
        float k = clamp( -H / uCurvatureScale, -1.0, 1.0 );
        colour = k >= 0.0 ? mix( vec3( 0.95 ), vec3( 0.72, 0.2, 0.16 ), k ) : mix( vec3( 0.95 ), vec3( 0.18, 0.37, 0.7 ), -k );
        colour *= 0.55 + 0.45 * abs( viewN.z );
    } else {
        vec3 r = reflect( normalize( -vViewPosition ), viewN );
        float f = atan( r.x, -r.z ) / 3.141592653589793 * uStripes;
        float s = smoothstep( 0.5 - w, 0.5 + w, abs( fract( f ) - 0.5 ) * 2.0 );
        float shade = 0.35 + 0.65 * abs( viewN.z );
        colour = mix( vec3( 0.08, 0.09, 0.1 ), vec3( 0.97 ) * shade + 0.03, s );
    }
    return colour;
}
`;

// the ray picture's own main, after three's lighting (`rayLit`)
const RAY_MAIN = `
// where in the pixel the edge's four rays go through, on a rotated grid (the centre ray goes through its middle)
const vec2 RAY_SUB1 = vec2( 0.125, 0.375 ), RAY_SUB2 = vec2( -0.375, 0.125 ), RAY_SUB3 = vec2( -0.125, -0.375 ), RAY_SUB4 = vec2( 0.375, -0.125 );
void main() {
    // the centre ray: the camera's through the pixel, or the pick's
    bool data = uOutput != 0 || uPick == 1;
    vec3 o, d;
    if (data) {
        vec2 ndc = uPick == 1 ? uPickNdc : gl_FragCoord.xy / uViewport * 2.0 - 1.0;
        vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
        o = a.xyz / a.w; d = normalize( b.xyz / b.w - o );
    } else rayAt( gl_FragCoord.xy, o, d );
    viewTrace( o, d );
    float cT = gT; vec3 cN = gN; int cLeaf = gLeaf, cFace = gFace;
    // its mean curvature, for the curvature picture or shading (probes: rayCurvature), then its hit again
    float H = 0.0;
    bool curved = false;
#ifdef RAY_CURVATURE
    if (gT < RAY_MISS && ( uOutput == 4 || ( !data && uShade == 2 ) )) {
        vec3 n = normalize( gN );
        if (dot( n, d ) > 0.0) n = -n;
        curved = rayCurvature( o + gT * d, n, gLeaf, gFace, H );
        gT = cT; gN = cN; gLeaf = cLeaf; gFace = cFace;
    }
#endif
    if (!data) {
        bool miss = gT >= RAY_MISS;
        float key = miss ? -1.0 : float( gLeaf * 256 + gFace ), depth = miss ? 1e6 : gT;
        // the geometry roughness three's lighting adds from how the normal turns across the pixel's 2 x 2 quad, taken
        // here in uniform control flow from the centre rays, and none where the quad sees more than one face (the mesh
        // view's quads never mix two triangles: each is drawn with its own helper pixels)
        vec3 n0 = vec3( 0.0 );
        if (!miss) { vec3 nn = normalize( gN ); if (dot( nn, d ) > 0.0) nn = -nn; n0 = normalize( ( viewMatrix * vec4( nn, 0.0 ) ).xyz ); }
        vec3 dxy = max( abs( dFdx( n0 ) ), abs( dFdy( n0 ) ) );
        float edge = fwidth( key ) + step( ${EDGE_DEPTH}, fwidth( depth ) / max( depth, ${EDGE_NEAR} ) );
        rayDxy = fwidth( key ) > 0.0 ? vec3( 0.0 ) : dxy;
        // the ground grid, as the mesh view draws it, where the primary ray meets the ground before the part: lines a pixel
        // wide from the derivatives of the cell coordinates, taken here, in uniform control flow
        float gt = abs( d.z ) > ${GRID_LEVEL} ? -o.z / d.z : -1.0;
        vec2 gp = (o + max( gt, 0.0 ) * d).xy, gc = gp / ${GRID_CELL.toFixed( 1 )}, gf = abs( fract( gc - 0.5 ) - 0.5 ) / max( fwidth( gc ), vec2( 1e-4 ) );
        // (nor past the far plane, as the part)
        float gline = uGrid == 1 && gt > 0.0 && gt < depth && dot( o + gt * d - uEye, uForward ) <= uRange.y && max( abs( gp.x ), abs( gp.y ) ) <= ${(GRID_SIZE / 2).toFixed( 1 )} ? 1.0 - min( min( gf.x, gf.y ), 1.0 ) : 0.0;
        // the zebra's stripes' width in this pixel, from the centre rays (none where the quad sees more than one face)
        float zw = 0.0;
        if (uShade == 1) {
            vec3 vp = ( viewMatrix * vec4( o + min( gT, 1e6 ) * d, 1.0 ) ).xyz, r = reflect( normalize( vp ), n0 );
            float zf = atan( r.x, -r.z ) / 3.141592653589793 * uStripes;
            zw = fwidth( key ) > 0.0 ? 0.0 : fwidth( zf );
        }
        // where the leaf, the face or the depth changes across the pixel's neighbourhood (an edge or an outline), four more
        // rays on a rotated grid, averaged: antialiasing where it is needed only. The traces are written out, not as a loop
        // of 4: on Apple's GPU through ANGLE and Metal, that loop gave pure yellow pixels along some outlines (#614, seen
        // 2026-12-18), and a loop that traced and lit each ray (2 copies of the trace, not 5: its first picture compiled
        // 0.9 s sooner on the helix tube) drew each picture 3 to 5 ms slower once the GPU had idled between pictures, as
        // during a drag (#650, slice 5, measured on Metal). The hits are kept in plain variables (in arrays read by the
        // loop's index, they went through memory: about 1 ms more per picture on the krater), then lit in one loop, so
        // that three's lighting has one call site
        float t1 = RAY_UNBOUNDED, t2 = t1, t3 = t1, t4 = t1;
        vec3 n1 = vec3( 0.0 ), n2 = n1, n3 = n1, n4 = n1;
        int k1 = -1, k2 = -1, k3 = -1, k4 = -1;
        int rays = 1;
        if (edge > 0.0) {
            rayAt( gl_FragCoord.xy + RAY_SUB1, o, d ); viewTrace( o, d ); t1 = gT; n1 = gN; k1 = gLeaf * 256 + gFace;
            rayAt( gl_FragCoord.xy + RAY_SUB2, o, d ); viewTrace( o, d ); t2 = gT; n2 = gN; k2 = gLeaf * 256 + gFace;
            rayAt( gl_FragCoord.xy + RAY_SUB3, o, d ); viewTrace( o, d ); t3 = gT; n3 = gN; k3 = gLeaf * 256 + gFace;
            rayAt( gl_FragCoord.xy + RAY_SUB4, o, d ); viewTrace( o, d ); t4 = gT; n4 = gN; k4 = gLeaf * 256 + gFace;
            rays = 5;
        }
        vec4 col = vec4( 0.0 ), lit0 = vec4( 0.0 );
        for (int i = 0; i < 5; i++) {
            if (i >= rays) break;
            int k = cLeaf * 256 + cFace;
            vec2 sub = vec2( 0.0 );
            gT = cT; gN = cN;
            if (i == 1) { gT = t1; gN = n1; k = k1; sub = RAY_SUB1; }
            else if (i == 2) { gT = t2; gN = n2; k = k2; sub = RAY_SUB2; }
            else if (i == 3) { gT = t3; gN = n3; k = k3; sub = RAY_SUB3; }
            else if (i == 4) { gT = t4; gN = n4; k = k4; sub = RAY_SUB4; }
            if (gT >= RAY_MISS) { col += vec4( uBackground, 1.0 ); continue; }
            // an edge ray on the centre's face, about as far, its normal within 2 degrees of the centre's: the centre's light
            // (SAME_HIT, SAME_NORMAL; lit again, it cost the krater's picture 0.2 ms on Metal)
            if (i > 0 && k == cLeaf * 256 + cFace && cT < RAY_MISS && abs( gT - cT ) <= ${SAME_HIT} * cT
                && dot( faceforward( normalize( gN ), d, gN ), faceforward( normalize( cN ), d, cN ) ) >= ${SAME_NORMAL}) { col += lit0; continue; }
            gLeaf = k >> 8; gFace = k & 255;
            // (its origin and direction made again, not kept across the traces)
            rayAt( gl_FragCoord.xy + sub, o, d );
            rayHit( o, d );
            vec4 c = uShade == 0 ? vec4( 0.0 ) : vec4( rayAnalysis( zw, curved ? H : 0.0 ), 1.0 );
            if (uShade == 0) { rayLit(); c = gl_FragColor; }
            // (an edge ray takes the centre's curvature: the probes are the centre's only)
            if (i == 0) lit0 = c;
            col += c;
        }
        col /= float( rays );
        gl_FragColor = col;
        if (gline > 0.0) gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( ${GRID_GREY} ), ${GRID_OPACITY} * gline );
        return;
    }
    // a data picture, or the pick's one ray: no antialiasing, one ray per pixel
    if (gT >= RAY_MISS) { gl_FragColor = vec4( 0.0 ); return; }
    vec3 p = o + gT * d, n = normalize( gN );
    if (dot( n, d ) > 0.0) n = -n;
    if (uOutput == 1) {
        float z = clamp( (dot( p - uEye, uForward ) - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0 ) * 16777215.0;
        float r = floor( z / 65536.0 ), g = floor( (z - r * 65536.0) / 256.0 ), bl = floor( z - r * 65536.0 - g * 256.0 );
        gl_FragColor = vec4( r / 255.0, g / 255.0, bl / 255.0, 1.0 );
    } else if (uOutput == 2) {
        gl_FragColor = vec4( 0.5 + 0.5 * n, 1.0 );
    } else if (uOutput == 4) {
        float c = floor( clamp( H / ${CURVATURE_RANGE.toFixed( 1 )} * 0.5 + 0.5, 0.0, 1.0 ) * 16777215.0 + 0.5 );
        float r = floor( c / 65536.0 ), g = floor( (c - r * 65536.0) / 256.0 ), bl = c - r * 65536.0 - g * 256.0;
        gl_FragColor = vec4( r / 255.0, g / 255.0, bl / 255.0, curved ? 1.0 : 0.0 );
    } else {
        gl_FragColor = vec4( float( gLeaf + 1 ) / 255.0, float( gFace + 1 ) / 255.0, 0.0, 1.0 );
    }
}
`;

// a replacement in three's shader source, or, when three's source no longer holds the text (another three.js), a line
// that stops the shader from compiling, with its reason: the view's `failure()` then says it, and the mesh stands in
const replaced = ( source : string, from : string, to : string ) : string =>
    source.includes( from ) ? source.replace( from, to ) : `#error nurbs-ts rays: three's shader has no "${from.replace( /[\n"]/g, " " )}"\n${source}`;

/**
 * Three's physical fragment shader made the ray picture's: `main` becomes `rayLit` (three's lighting of the hit set by
 * `rayHit`, the globals its clear coat and sheen add into reset at each call), `vViewPosition` a global, the normal the
 * hit's exact one, the colour, roughness, metalness and glaze the hit's look's (`rayLook`), and the geometry roughness the
 * pixel's (`rayDxy`); then the ray picture's own `main`.
 */
function rayFragment( three : string, glsl : string, curvature : boolean, features : LookFeatures ) : string {
    let f = replaced( three, "varying vec3 vViewPosition;", "" );
    f = replaced( f, "void main() {", rayDeclarations( glsl, curvature, features ) + "void rayLit() {\n\tclearcoatSpecularDirect = vec3( 0.0 ); clearcoatSpecularIndirect = vec3( 0.0 ); sheenSpecularDirect = vec3( 0.0 ); sheenSpecularIndirect = vec3( 0.0 );" );
    f = replaced( f, "#include <color_fragment>", "rayLook( diffuseColor.rgb );" );
    f = replaced( f, "#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n\troughnessFactor = gLookRough;" );
    f = replaced( f, "#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n\tmetalnessFactor = gLookMetal;" );
    f = replaced( f, "#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n\tnormal = rayViewN; nonPerturbedNormal = normal;" );
    const physical = replaced( THREE.ShaderChunk.lights_physical_fragment, "vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );", "vec3 dxy = rayDxy;" );
    f = replaced( f, "#include <lights_physical_fragment>", physical + "\n#ifdef USE_CLEARCOAT\n\tmaterial.clearcoat = gLookCoat;\n#endif" );
    return f + RAY_MAIN;
}

/**
 * The numbers of one program: each shader has its own, so the one drawn keeps its plan while the next compiles; and its
 * looks' texture, so that the one drawn keeps the looks it was compiled for while a program for other looks compiles.
 */
interface Own { uPreviewRows : { value : Float32Array }; uPreviewValues : { value : Float32Array }; uPreviewData : { value : THREE.DataTexture | null }; uLooks : { value : THREE.Texture | null }; uLooked : { value : number } }

// a plan's numbers as a float texture (`RayData.texture`): rows, then values, a vec4 a texel, `dataWidth` a row (the
// plan's, never a copy of its constant here)
function dataTexture( data : RayData, registry : Set<THREE.DataTexture> ) : THREE.DataTexture {
    const width = data.dataWidth;
    if (width == null || !(width > 0)) throw new Error( "RayView: a plan read from a texture gives no dataWidth" );
    const n = (data.rows.length + data.values.length) / 4, h = Math.max( 1, Math.ceil( n / width ) );
    const px = new Float32Array( 4 * width * h );
    px.set( data.rows, 0 );
    px.set( data.values, data.rows.length );
    const t = floatTexture( px, width, h, registry );
    t.userData.of = data;
    return t;
}
// writes `next` into a float texture's texels from float `at` on, in place (`next` null: zeros up to the texture's end),
// and marks for upload only the spans that changed, each cut at the texture's rows (three uploads an update range a row at
// a time, with texSubImage2D): a shelf's value changes a few of its pieces' numbers, and the rest of its plan, 300 KB for
// the pottery, stays on the GPU (#650 slice 7e). A texture not uploaded yet (`fresh`) is uploaded whole, as three would
// otherwise upload the ranges alone into its new storage. The number of floats marked; none leaves the texture as it is
function writeTexels( t : THREE.DataTexture, at : number, next : Float32Array | null ) : number {
    const px = (t.image as { data : Float32Array }).data, row = 4 * (t.image as { width : number }).width;
    const n = next != null ? next.length : px.length - at, of = ( i : number ) : number => next != null ? next[i] ?? 0 : 0;
    const whole = t.userData.fresh === true;
    let marked = 0;
    for (let i = 0; i < n;) {
        if (Object.is( px[at + i], of( i ) )) { i++; continue; }
        // (a changed span runs to the end of its row at most)
        const start = at + i, rowEnd = (Math.floor( start / row ) + 1) * row;
        let end = start;
        while (end < rowEnd && end - at < n && !Object.is( px[end], of( end - at ) )) { px[end] = of( end - at ); end++; }
        // (whole texels, as three uploads them)
        const s0 = start - (start % 4), e0 = Math.min( rowEnd, end + ((4 - (end % 4)) % 4) );
        if (!whole) t.addUpdateRange( s0, e0 - s0 );
        marked += e0 - s0;
        i = end - at;
    }
    if (marked > 0) t.needsUpdate = true;
    return marked;
}
// marks for upload, as `writeTexels` marks a change, the spans of a plan's numbers it asks to upload again
// (`RayData.reupload`), each float `at` + its start on (`at`: where the plan's rows start in the texture), cut at the
// texture's rows and widened to whole texels; the texels are left as they are. The number of floats marked
function markTexels( t : THREE.DataTexture, at : number, spans : RayData["reupload"] ) : number {
    if (spans == null || spans.length == 0) return 0;
    const px = (t.image as { data : Float32Array }).data, row = 4 * (t.image as { width : number }).width;
    const whole = t.userData.fresh === true;
    let marked = 0;
    for (const [start, length] of spans) {
        let s = Math.max( 0, at + start - ((at + start) % 4) );
        const end = Math.min( px.length, at + start + length );
        while (s < end) {
            const rowEnd = (Math.floor( s / row ) + 1) * row, e = Math.min( rowEnd, end + ((4 - (end % 4)) % 4) );
            if (!whole) t.addUpdateRange( s, e - s );
            marked += e - s;
            s = e;
        }
    }
    if (marked > 0) t.needsUpdate = true;
    return marked;
}
// a float texture of the plan's numbers, `fresh` until three has uploaded it whole (`writeTexels`), kept in its view's
// `registry` until disposed, so that a restored context uploads it whole again (`refreshFloatTextures`)
function floatTexture( px : Float32Array, width : number, h : number, registry : Set<THREE.DataTexture> ) : THREE.DataTexture {
    const t = new THREE.DataTexture( px, width, h, THREE.RGBAFormat, THREE.FloatType );
    t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
    t.needsUpdate = true;
    t.userData.fresh = true;
    t.onUpdate = () => { t.userData.fresh = false; };
    registry.add( t );
    t.addEventListener( "dispose", () => { registry.delete( t ); } );
    return t;
}
// a restored context holds none of the textures' storage: each of the view's is uploaded whole at its next use, its
// pending ranges dropped (they would be uploaded alone into new storage)
function refreshFloatTextures( registry : Set<THREE.DataTexture> ) : void {
    for (const t of registry) { t.clearUpdateRanges(); t.userData.fresh = true; t.needsUpdate = true; }
}
// a program's own numbers for a plan (its texture made when the plan reads one), and the looks' texture it reads
const ownOf = ( data : RayData, registry : Set<THREE.DataTexture>, looks : THREE.Texture | null = null, looked = 0 ) : Own => ({ uPreviewRows : { value : data.rows }, uPreviewValues : { value : data.values },
    uPreviewData : { value : data.texture === true ? dataTexture( data, registry ) : null }, uLooks : { value : looks }, uLooked : { value : looked } });
// (`fast`: the plan's faster program, `RayData.fast`, or its only one: the program the view keeps)
// (`generic`: the generic program, one a view, never released while the view lives: its key and faces are the plan's it
// draws now, #650 slice 7c)
interface Program { key : string; mesh : THREE.Mesh; material : THREE.Material; own : Own; faces : ReadonlyArray<ReadonlyArray<string>>; curvature : boolean; looksKey : string; fast : boolean; generic? : boolean }

/**
 * What the generic program is compiled for (#650 slice 7c): every look feature (looks, a glaze, a grain, every paint layer,
 * every built-in motif and the SVG motifs), so that one program draws every part's looks. A feature a face does not use
 * changes none of its bytes: a glaze of 0 multiplies by 1 and adds 0, a grain of 0 gives the colour back, and its
 * roughness clamp (0.04 to 1) lies within three's own (0.0525 to 1).
 */
const GENERIC_FEATURES : LookFeatures = { looked : true, coat : true, grain : true, layers : LOOK_LAYERS, kinds : [...MOTIF_NUMBERS, MOTIF_NONE + 1] };

/**
 * Creates a ray view on a canvas (WebGL 2): the part drawn from its operands' formulas by one ray per pixel, with no mesh.
 * `update` takes each new plan; while the tree keeps its shape, it sets uniforms only.
 *
 * @param canvas the canvas to draw on
 * @param options the colours, the field of view and whether the ground grid is drawn
 */
export function createRayView( canvas : HTMLCanvasElement | OffscreenCanvas, options : RayViewOptions ) : RayView {
    // (the ratio a size without one draws at: the option's, else the page's; a worker has no devicePixelRatio)
    const deviceRatio = () : number => options.pixelRatio ?? (typeof devicePixelRatio == "number" ? devicePixelRatio : 1);
    // (opaque, and no antialiasing of its own: a data picture holds one ray's value per pixel, and the shaded picture
    // antialiases its edges with more rays)
    const renderer = new THREE.WebGLRenderer( { canvas : canvas, antialias : false, alpha : false } );
    renderer.setPixelRatio( Math.min( deviceRatio(), options.maxPixelRatio ) );
    // this view's float textures of plans not disposed yet (`floatTexture`), made fresh again when its context is restored
    const floatTextures = new Set<THREE.DataTexture>();
    // lit as the mesh view is (View.ts): through a filmic curve at its exposure, in the room environment
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = options.exposure ?? 1;
    // (the background is written as it is, past three's output conversion: in sRGB; the part's colour is a material's, linear)
    const background = new THREE.Color( options.background ).convertLinearToSRGB(), color = new THREE.Color( options.color );
    const plain = { roughness : options.plain?.roughness ?? PLAIN_ROUGHNESS, metalness : options.plain?.metalness ?? PLAIN_METALNESS };
    const scene = new THREE.Scene();
    // the mesh view's environment, made in this context once a plan comes (a PMREM of three's room at sigma 0.04)
    let environment : THREE.Texture | null = null, pmrem : THREE.PMREMGenerator | null = null;
    const environmentOf = () : THREE.Texture => {
        if (environment == null) { pmrem = new THREE.PMREMGenerator( renderer ); environment = pmrem.fromScene( new RoomEnvironment(), 0.04 ).texture; scene.environment = environment; }
        return environment;
    };
    // whether the canvas may show something other than what the view was last given: set by every call that can change
    // the picture, a program swapped, the motifs' atlas repainted and a context given back; cleared by a whole picture
    // drawn on the canvas. A render asked when it is clear draws nothing: a new tree's picture is drawn as its program is
    // swapped in, and the render asked behind it drew the same picture again (measured 2026-12-23 on the vine column in
    // two workers: the front's second picture of the new tree, 28 ms of GPU, held the next value 50 ms on the worker's
    // thread)
    let canvasStale = true;
    // the camera and size last given (`camera`, `size`)
    let cameraKey : string | null = null, sizeKey : string | null = null;
    // the SVG motifs the looks draw, in this renderer's atlas (SvgMotifs.ts); one read later is drawn at the next render
    // (the atlas repainted, a motif loaded with no new version: the canvas waits for that render too)
    const svgAtlas = createSvgAtlas( renderer.capabilities.maxTextureSize, () => { canvasStale = true; options.changed?.(); }, options.svgHost );
    // the canvas's size in CSS pixels: an element's own, or (an OffscreenCanvas, in a worker) the size last given (`size`)
    const given = { width : canvas.width, height : canvas.height };
    const css = () : { width : number, height : number } => "clientWidth" in canvas ? { width : canvas.clientWidth, height : canvas.clientHeight } : given;
    const cam = new THREE.PerspectiveCamera( options.fov, css().width / Math.max( 1, css().height ), DEFAULT_NEAR, DEFAULT_FAR );
    cam.up.set( 0, 0, 1 );
    const shared = {
        uOutput : { value : 0 }, uPlain : { value : color }, uPlainRM : { value : new THREE.Vector2( plain.roughness, plain.metalness ) }, uBackground : { value : background }, uEye : { value : new THREE.Vector3() },
        uForward : { value : new THREE.Vector3() }, uRange : { value : new THREE.Vector2( cam.near, cam.far ) }, uViewport : { value : new THREE.Vector2( 1, 1 ) },
        uUnproject : { value : new THREE.Matrix4() }, uPick : { value : 0 }, uPickNdc : { value : new THREE.Vector2() },
        uHiLeaf : { value : -1 }, uHiFace : { value : -1 }, uGrid : { value : options.grid ? 1 : 0 },
        uLookBox : { value : new THREE.Vector4( 0, 0, 0, 1 ) },
        uShade : { value : 0 }, uStripes : { value : 12 }, uCurvatureScale : { value : 0.1 },
        ...svgAtlas.uniforms,
    };
    // the looks given (`looks`), the box they were given with and the plan bounds then; the looks' texture of the faces of
    // the latest plan, and the faces it was made for
    let plainCss = options.color;
    let lookList : ReadonlyArray<DrawLook> = [], lookBox : RayBox | null = null, lookBounds : RayBox | null = null, lookLeafBoxes : ReadonlyArray<RayBox | null> = [];
    // what the looks use (`lookData`): the program shown and the next are compiled for them
    let features : LookFeatures = PLAIN_FEATURES;
    // the looks' texture made last, whether any face wears a look in it, and every texture made and not yet disposed (a
    // program keeps the one of its looks until it is let go: `collect`)
    let lookTexture : THREE.DataTexture | null = null, lookLooked = 0;
    const lookTextures = new Set<THREE.DataTexture>();
    let lookFaces : ReadonlyArray<ReadonlyArray<string>> = [], lookFacesKey = "";
    // (the atlas's version the texture's motif numbers were read at)
    let lookVersion = -1, lookWarned = false;
    const relook = ( faces : ReadonlyArray<ReadonlyArray<string>> ) => {
        lookFaces = faces;
        lookVersion = svgAtlas.version();
        let t = lookData( faces, lookList, { color : plainCss, ...plain }, svgAtlas, lookLeafBoxes );
        // (a texture wider than the device takes, more faces or styles than its largest side: the part is drawn plain, and
        // the reason is said once)
        if (t.width > renderer.capabilities.maxTextureSize) {
            if (!lookWarned) console.warn( `nurbs-ts rays: ${String( t.width )} faces or styles, more than this device's textures hold (${String( renderer.capabilities.maxTextureSize )}): the looks are not drawn` );
            lookWarned = true;
            t = lookData( [], [], { color : plainCss, ...plain }, svgAtlas );
        }
        features = t.features;
        lookTexture = new THREE.DataTexture( t.data, t.width, LOOK_ROWS, THREE.RGBAFormat, THREE.FloatType );
        lookTexture.minFilter = THREE.NearestFilter; lookTexture.magFilter = THREE.NearestFilter; lookTexture.generateMipmaps = false;
        lookTexture.needsUpdate = true;
        lookTextures.add( lookTexture );
        lookLooked = t.features.looked ? 1 : 0;
        // (the programs compiled for these looks' features read the new texture at once; one compiled for others keeps its
        // own until the program for these is drawn in its place)
        const now = featureKey( features );
        for (const p of [shown, pending?.program, upgrade?.program, left]) if (p != null && p.looksKey == now) dressOwn( p.own );
        // (the generic program is compiled for every feature: it reads the latest looks at once)
        if (gen != null) dressOwn( gen.program.own );
        collect();
    };
    // looks whose features differ from those of the latest plan's program: that program compiled again for them, in the
    // background, once the task that gave them is over (a new result gives its looks and its plan together: one compile,
    // not one for the plan with the looks before and another for its own)
    let refeaturing = false;
    const refeature = () => {
        if (refeaturing || latestData == null || latestFeatures == featureKey( features )) return;
        refeaturing = true;
        queueMicrotask( () => {
            refeaturing = false;
            if (latestData != null && latestFeatures != featureKey( features )) view.update( latestData );
        } );
    };
    // a program's looks: the texture made last
    const dressOwn = ( o : Own ) => { o.uLooks.value = lookTexture; o.uLooked.value = lookLooked; };
    // the textures no program reads any longer, and that are not the last made, disposed
    const collect = () => {
        const kept = new Set( [lookTexture, shown?.own.uLooks.value, pending?.program.own.uLooks.value, upgrade?.program.own.uLooks.value, gen?.program.own.uLooks.value, left?.own.uLooks.value] );
        for (const t of lookTextures) if (!kept.has( t )) { t.dispose(); lookTextures.delete( t ); }
    };
    // the box the paint is placed in, for a plan's bounds: the box given, moved side by side as the bounds moved since
    const placeLooks = ( bounds : RayBox | null ) => {
        const b = lookBox ?? bounds;
        if (b == null) return;
        const moved = ( i : 0 | 1 | 2, side : "min" | "max" ) => b[side][i] + (lookBox != null && bounds != null && lookBounds != null ? bounds[side][i] - lookBounds[side][i] : 0);
        shared.uLookBox.value.set( (moved( 0, "min" ) + moved( 0, "max" )) / 2, (moved( 1, "min" ) + moved( 1, "max" )) / 2, moved( 2, "min" ), moved( 2, "max" ) );
    };
    // one triangle over the whole canvas
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute( "position", new THREE.BufferAttribute( new Float32Array( [-1, -1, 0, 3, -1, 0, -1, 3, 0] ), 3 ) );
    // (three's lit vertex shader reads a normal; the ray's own replaces it)
    geometry.setAttribute( "normal", new THREE.BufferAttribute( new Float32Array( [0, 0, 1, 0, 0, 1, 0, 0, 1] ), 3 ) );
    // the ray picture's program for a plan: three's physical material, its shaders made the ray caster's (`rayFragment`)
    const litMaterial = ( data : RayData, own : Own, curvature : boolean, f : LookFeatures, key : string, glsl = data.glsl, cacheKey = "nurbs-ts rays " + key + (glsl === data.glsl ? "" : " fast") ) : THREE.Material => {
        // (a glaze of 1 keeps three's clear coat compiled where a look has one: each hit sets its own, 0 where it has none;
        // with none, three compiles no clear coat, and no second reading of the environment is made per pixel)
        const m = new THREE.MeshPhysicalMaterial( { clearcoat : f.coat ? 1 : 0, clearcoatRoughness : COAT_ROUGHNESS, depthTest : false, depthWrite : false } );
        m.onBeforeCompile = shader => {
            Object.assign( shader.uniforms, shared, own );
            shader.vertexShader = replaced( shader.vertexShader, "#include <project_vertex>", "#include <project_vertex>\n\tgl_Position = vec4( position.xy, 0.0, 1.0 );" );
            shader.fragmentShader = rayFragment( shader.fragmentShader, glsl, curvature, f );
        };
        m.customProgramCacheKey = () => cacheKey;
        return m;
    };
    const pickTarget = new THREE.WebGLRenderTarget( 1, 1, { depthBuffer : false } );
    let target : THREE.WebGLRenderTarget | null = null;
    // the program drawn, and the one compiling for the latest tree (null when the latest tree is the one drawn)
    // the shading chosen (`shading`): Curvature's program is a variant of the plan's
    let shadeNow : RayShading = "studio", shadeBefore : RayShading = "studio";
    // the features the latest plan's program is compiled for (`featureKey`)
    let latestFeatures = "";
    // (`pending.key`: the key it is for, where its program's is not yet: the generic program, whose key is the plan's it draws)
    let shown : Program | null = null, pending : { program : Program, done : Promise<boolean>, key? : string, reused? : true } | null = null, latest = "";
    // whether the program shown has been drawn once and finished by the GPU; and the promise of the latest program's, kept
    // until it settles (it is past `pending` while its first picture is being finished)
    let shownDrawn = false, settling : { key : string, done : Promise<boolean> } | null = null;
    // the part's own program swapped in over the generic program's or its first program's picture, its first picture not
    // finished by the GPU yet (`startUpgrade`)
    let swapping : object | null = null;
    // the faster program (`RayData.fast`) compiling in the background for the program shown, to be swapped in; the keys
    // whose faster program compiled (a plan of one goes to it at once) or did not (the first program is kept); the
    // promise of the latest key's kept program (`kept`)
    let upgrade : { program : Program, done : Promise<boolean> } | null = null;
    const fastReady = new Set<string>(), fastFailed = new Set<string>();
    let keeping : { key : string, done : Promise<boolean> } | null = null;
    // the shown program's own `keeping`, kept while another tree's plan is given: a plan given again before that tree is
    // drawn (a drag that comes back) answers `kept` for its own program kept again
    let shownKeeping : { key : string, done : Promise<boolean> } | null = null;
    // three checks a program when it is first used, not when compileAsync resolves (which it does whether the shader
    // compiled or not): its report of a link failure is kept here, the programs that failed by their plan's key (three
    // keeps a program by its source and checks it once), and the latest plan's failure
    const link : { error : string | null } = { error : null }, reported = () : string | null => link.error;
    let failure : string | null = null;
    const failed = new Map<string, string>();
    renderer.debug.onShaderError = ( gl, program, vertex, fragmentShader ) => {
        // (the shaders' own logs first: they name the line; the program's says only that one did not compile)
        const logs = [gl.getShaderInfoLog( fragmentShader ), gl.getShaderInfoLog( vertex ), gl.getProgramInfoLog( program )].map( x => (x ?? "").trim() ).filter( x => x != "" );
        link.error = logs.length > 0 ? logs.join( "\n" ) : "the shader did not link";
    };

    const draw = ( output : RayOutput, to : THREE.WebGLRenderTarget | null ) => {
        // (the SVG motifs' numbers changed since the looks' texture was made: made again)
        if (svgAtlas.version() != lookVersion) { relook( lookFaces ); refeature(); }
        shared.uOutput.value = OUTPUTS.indexOf( output );
        // (Curvature chosen while its program compiles: the program shown has no probes, and keeps the shading before)
        shared.uShade.value = SHADINGS.indexOf( shadeNow == "curvature" && shown != null && !shown.curvature ? shadeBefore : shadeNow );
        shared.uRange.value.set( cam.near, cam.far );
        shared.uEye.value.copy( cam.position );
        cam.getWorldDirection( shared.uForward.value );
        shared.uUnproject.value.multiplyMatrices( cam.matrixWorld, cam.projectionMatrixInverse );
        const size = renderer.getDrawingBufferSize( new THREE.Vector2() );
        shared.uViewport.value.set( to?.width ?? size.x, to?.height ?? size.y );
        renderer.setRenderTarget( to );
        if (output == "shaded") renderer.setClearColor( background, 1 ); else renderer.setClearColor( 0x000000, 0 );
        renderer.clear();
        if (shown != null) renderer.render( scene, cam );
        renderer.setRenderTarget( null );
        if (to == null) canvasStale = output != "shaded" || renderer.getScissorTest();
    };
    // a fence after the commands sent so far, polled without waiting on it (a driver may build a new shader's pipeline at its
    // first draw: the picture is only there then): true once the GPU has finished them, false when it cannot say (no fence
    // was made, or the wait failed: a context lost answers so, and nothing it drew is on its canvas)
    const finished = () : Promise<boolean> => {
        const gl = renderer.getContext() as WebGL2RenderingContext, sync = gl.fenceSync( gl.SYNC_GPU_COMMANDS_COMPLETE, 0 );
        gl.flush();
        return new Promise<boolean>( resolve => {
            const poll = () => {
                if (sync == null) { resolve( false ); return; }
                const status = gl.clientWaitSync( sync, 0, 0 );
                if (status == gl.TIMEOUT_EXPIRED) { setTimeout( poll, 8 ); return; }
                gl.deleteSync( sync );
                resolve( status != gl.WAIT_FAILED && !gl.isContextLost() );
            };
            poll();
        } );
    };
    // when the GPU finished the commands sent so far: a fence polled at each turn of the page's event loop for its first
    // millisecond (a message to itself, not a timer, which browsers hold to 4 ms or more: on a recent laptop GPU the
    // answer then lands within a few tenths of a millisecond of a blocking one-pixel read's, measured 2026-12-21), then
    // every millisecond by a timer, so no core spins on a long picture; never holding the page. "timeout" past
    // FENCE_WAIT_MS, null when it cannot say (a lost context, a failed wait, no fence). (The timers are chained, so the
    // browser holds them to 4 ms after five; setting each from a message instead, to poll every millisecond, made a single
    // part's drag slower, the vine's by about 1.5 ms at the median and 5 ms at the 90th centile, and its frames longer on the
    // GPU's own clock: tried and dropped in #650 slice 7e, measured 2026-12-24. So were, the same day: waiting out a frame's
    // expected time before polling, the vine about 1 ms slower; five polls a millisecond apart added around the expected
    // end, the TV support's drag about 1 ms slower when added from 4 ms, the vine's 0.5 ms from 6 ms, with longer frames on
    // the GPU's clock each time: polls while the GPU draws slow it. Auto's timed frame and a drag's pictures are polled
    // alike, so that the trial costs what a value costs)
    const settledAt = () : Promise<number | "timeout" | null> => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (gl.isContextLost()) return Promise.resolve( null );
        const sync = gl.fenceSync( gl.SYNC_GPU_COMMANDS_COMPLETE, 0 );
        gl.flush();
        if (sync == null) return Promise.resolve( null );
        const t = performance.now();
        return new Promise<number | "timeout" | null>( resolve => {
            const channel = new MessageChannel();
            const done = ( at : number | "timeout" | null ) => { channel.port1.close(); if (!gl.isContextLost()) gl.deleteSync( sync ); resolve( at ); };
            const poll = () => {
                const status = gl.isContextLost() ? gl.WAIT_FAILED : gl.clientWaitSync( sync, 0, 0 );
                if (status == gl.TIMEOUT_EXPIRED) {
                    const waited = performance.now() - t;
                    if (waited > FENCE_WAIT_MS) done( "timeout" ); else if (waited < 1) channel.port2.postMessage( 0 ); else setTimeout( poll, 1 );
                    return;
                }
                done( status == gl.WAIT_FAILED || gl.isContextLost() ? null : performance.now() );
            };
            channel.port1.onmessage = poll;
            poll();
        } );
    };
    // the offscreen target `frameTime` draws to, made again only for another size
    let timing : THREE.WebGLRenderTarget | null = null;
    // a program let go: its material, and the data texture of its numbers (a shelf's)
    const release = ( m : THREE.Material, o : Own ) => { m.dispose(); o.uPreviewData.value?.dispose(); o.uPreviewData.value = null; };
    // a program let go of: taken off the scene, and released unless it is the generic program (kept for the next part)
    const letGo = ( p : Program ) => { scene.remove( p.mesh ); if (p.generic !== true) release( p.material, p.own ); };
    const swap = ( p : Program ) => {
        canvasStale = true;
        if (shown != null && shown !== p) {
            // (the part's own program, for the generic program: put aside, the one before let go)
            if (p.generic === true && shown.generic !== true) {
                scene.remove( shown.mesh );
                if (left != null && left !== shown) letGo( left );
                left = shown;
            } else letGo( shown );
        }
        if (left === p) left = null;
        shown = p;
        scene.add( p.mesh );
        collect();
    };
    // (a texture is made again only for a plan of another layout: a shelf's volumes, one per piece, reuse the shown one's;
    // a value of the same tree, laid out alike, is written in place, only its changed texels uploaded, `writeTexels`)
    const setOwn = ( o : Own, data : RayData ) => {
        o.uPreviewRows.value = data.rows; o.uPreviewValues.value = data.values;
        const t = o.uPreviewData.value, was = t?.userData.of as RayData | undefined;
        if (t != null && was === data) return;
        if (t != null && was != null && data.texture === true && was.key == data.key && was.dataWidth == data.dataWidth && was.rows.length == data.rows.length && was.values.length == data.values.length) {
            writeTexels( t, 0, data.rows );
            writeTexels( t, data.rows.length, data.values );
            markTexels( t, 0, data.reupload );
            t.userData.of = data;
            return;
        }
        t?.dispose();
        o.uPreviewData.value = data.texture === true ? dataTexture( data, floatTextures ) : null;
    };
    // the volume's program (`volume`): its plan's key, its numbers and the box, and whether it compiled and linked; the
    // latest plan given; the float target the grid's lengths are drawn to
    const box = { uVolMin : { value : new THREE.Vector3() }, uVolMax : { value : new THREE.Vector3() }, uVolN : { value : 1 }, uVolIsland : { value : -1 } };
    let volumeProgram : { key : string, mesh : THREE.Mesh, material : THREE.RawShaderMaterial, own : Own, ready : Promise<boolean> } | null = null;
    let latestData : RayData | null = null;
    // the volume's float targets, by grid size (`volume`), a target of each size kept (a drag's grid and the exact result's
    // alternate: none is made anew at each switch)
    const volumeTargets = new Map<number, THREE.WebGLRenderTarget>();
    const volumeTargetOf = ( n : number ) : THREE.WebGLRenderTarget => {
        let t = volumeTargets.get( n );
        if (t == null) {
            t = new THREE.WebGLRenderTarget( n, n, { depthBuffer : false, type : THREE.FloatType, format : THREE.RGBAFormat } );
            volumeTargets.set( n, t );
        }
        return t;
    };
    const volumeOf = ( data : RayData ) => {
        if (volumeProgram != null && volumeProgram.key == data.key) { setOwn( volumeProgram.own, data ); return volumeProgram; }
        if (volumeProgram != null) release( volumeProgram.material, volumeProgram.own );
        const own : Own = ownOf( data, floatTextures );
        const material = new THREE.RawShaderMaterial( { glslVersion : THREE.GLSL3, vertexShader : VERTEX, fragmentShader : volumeFragment( data.glsl ),
            uniforms : { ...own, ...box }, depthTest : false, depthWrite : false } );
        const mesh = new THREE.Mesh( geometry, material );
        mesh.frustumCulled = false;
        const alone = new THREE.Scene();
        alone.add( mesh );
        const v = { key : data.key, mesh, material, own, ready : Promise.resolve( false ) };
        v.ready = renderer.compileAsync( alone, cam ).then( () => {
            if (volumeProgram !== v) return false;
            // used once, so that three checks it now (a program that did not link measures nothing): on a float target, as the
            // volume draws, so that the driver's work at a first draw for that target is done too
            link.error = null;
            renderer.setRenderTarget( renderer.extensions.get( "EXT_color_buffer_float" ) != null ? volumeTargetOf( 1 ) : pickTarget );
            renderer.render( alone, cam );
            renderer.setRenderTarget( null );
            return reported() == null;
        } );
        volumeProgram = v;
        return v;
    };

    // the generic program (#650 slice 7c, `RayViewOptions.generic`): its picture program and its volume program, sharing its
    // numbers (`genericOwn`: a texture of the plan's code, rows and values), compiled once in the background when the view is
    // made (again once a lost context is restored) and drawn once: on the one-pixel target, on the canvas, and the volume on
    // a float target, so that the driver's work at a first draw is done too; `ok`, null until then
    let gen : { program : Program, volume : THREE.Mesh, ready : Promise<boolean>, ok : boolean | null } | null = null;
    // this view's role (`RayView.role`), and whether it is the back view of a pair (it compiles the part's own program)
    let myRole : RayRole = "whole";
    const backing = () => myRole == "back" || myRole == "back-first";
    // the part's own program last shown, put aside while the generic program draws another tree (`swap`): drawn again at
    // once when its tree comes back (a drag across two trees), with no compile
    let left : Program | null = null;
    // a texture of a plan's code, rows and values, laid out as nurbs-ts `RayPlans.genericData` does (written in place when
    // it keeps its size: a drag's values), or of no part at all (zeros: no leaf, no island, every ray a miss)
    const genericTexture = ( data : RayData | null, t : THREE.DataTexture | null ) : THREE.DataTexture => {
        const width = options.generic?.width ?? 1, code = data?.code ?? new Float32Array( 0 ), rows = data?.rows ?? new Float32Array( 0 ), values = data?.values ?? new Float32Array( 0 );
        const h = Math.max( 1, Math.ceil( (code.length + rows.length + values.length) / 4 / width ) );
        const image = t?.image as { data : Float32Array, height : number } | undefined;
        // (the texture kept when its size stays: only the texels that changed are written and uploaded, `writeTexels`;
        // what lies past the plan's numbers is zero, as made)
        if (t != null && image != null && image.height == h) {
            const n = code.length + rows.length + values.length;
            writeTexels( t, 0, code ); writeTexels( t, code.length, rows ); writeTexels( t, code.length + rows.length, values );
            writeTexels( t, n, null );
            markTexels( t, code.length, data?.reupload );
            return t;
        }
        const px = new Float32Array( 4 * width * h );
        px.set( code, 0 ); px.set( rows, code.length ); px.set( values, code.length + rows.length );
        t?.dispose();
        return floatTexture( px, width, h, floatTextures );
    };
    const genericOwn = ( data : RayData ) => { if (gen != null) gen.program.own.uPreviewData.value = genericTexture( data, gen.program.own.uPreviewData.value ); };
    // (whether `warm` was asked: a view made with `warm` false compiles its generic program at the first `generic()`, and
    // again after a lost context only if it had)
    let warmed = false;
    const warm = () => {
        const g = options.generic;
        if (g == null) return;
        warmed = true;
        const env = environmentOf();
        const own : Own = { uPreviewRows : { value : new Float32Array( 4 ) }, uPreviewValues : { value : new Float32Array( 4 ) }, uPreviewData : { value : genericTexture( null, null ) },
            uLooks : { value : lookTexture }, uLooked : { value : lookLooked } };
        const material = litMaterial( { glsl : g.glsl } as RayData, own, false, GENERIC_FEATURES, "generic", g.glsl, "nurbs-ts rays generic" );
        const mesh = new THREE.Mesh( geometry, material );
        mesh.frustumCulled = false;
        const volumeMaterial = new THREE.RawShaderMaterial( { glslVersion : THREE.GLSL3, vertexShader : VERTEX, fragmentShader : volumeFragment( g.glsl ), uniforms : { ...own, ...box }, depthTest : false, depthWrite : false } );
        const volume = new THREE.Mesh( geometry, volumeMaterial );
        volume.frustumCulled = false;
        const program : Program = { key : "", mesh, material, own, faces : [], curvature : false, looksKey : featureKey( GENERIC_FEATURES ), fast : false, generic : true };
        const w : NonNullable<typeof gen> = { program, volume, ready : Promise.resolve( false ), ok : null };
        const both = new THREE.Scene(), picture = new THREE.Scene(), alone = new THREE.Scene();
        both.environment = env; picture.environment = env;
        both.add( mesh, volume );
        w.ready = renderer.compileAsync( both, cam ).then( async () => {
            both.remove( mesh, volume );
            if (gen !== w) return false;
            link.error = null;
            picture.add( mesh );
            renderer.setRenderTarget( pickTarget );
            renderer.render( picture, cam );
            // (on the canvas too, whose pixels may be stored otherwise than a target's: nothing else is drawn there yet, or
            // the picture shown is drawn again at once)
            renderer.setRenderTarget( null );
            renderer.setClearColor( background, 1 );
            renderer.clear();
            renderer.render( picture, cam );
            picture.remove( mesh );
            if (renderer.extensions.get( "EXT_color_buffer_float" ) != null) {
                alone.add( volume );
                renderer.setRenderTarget( volumeTargetOf( 1 ) );
                renderer.render( alone, cam );
                alone.remove( volume );
            }
            renderer.setRenderTarget( null );
            if (shown != null) draw( "shaded", null );
            const error = reported();
            if (error != null) console.warn( `nurbs-ts rays: the generic program did not compile; each part is drawn by its own program: ${error}` );
            const ok = error == null && (await finished());
            if (gen === w) w.ok = ok;
            return ok && gen === w;
        } );
        gen = w;
    };
    const dropGeneric = () => {
        if (gen == null) return;
        if (shown === gen.program) { scene.remove( shown.mesh ); shown = null; }
        gen.program.material.dispose();
        (gen.volume.material as THREE.Material).dispose();
        gen.program.own.uPreviewData.value?.dispose();
        gen = null;
    };

    // the faster program let go (a plan of another tree came, the context is lost)
    // the input (`moving`): whether a value is being dragged now, and when the latest input or first picture was
    let movingNow = false, stirred = -Infinity;
    const restful = () => !movingNow && performance.now() - stirred >= RAY_SWAP_IDLE_MS;
    // resolves once the view is at rest (`restful`) and `ready` holds, or with false once `stale` says the wait is for
    // nothing (for good: a wait that is only not ready yet goes on)
    const rest = ( stale : () => boolean, ready : () => boolean = () => true ) => new Promise<boolean>( resolve => {
        const look = () => { if (stale()) resolve( false ); else if (restful() && ready()) resolve( true ); else setTimeout( look, RAY_SWAP_POLL_MS ); };
        look();
    } );
    const dropUpgrade = () => { if (upgrade != null) { release( upgrade.program.material, upgrade.program.own ); upgrade = null; } };
    // the faster program of the program shown (`RayData.fast`), compiled in the background and checked as the first is,
    // then swapped in for the next frame: the pictures are the same, byte for byte, so nothing shows the swap. Drawn and
    // finished by the GPU once before it is said kept. One that does not compile leaves the first kept, and is not asked again
    // (`text`: the program swapped in, the plan's faster one after its first; after the generic program, the part's own:
    // its faster one, or its first where it has none or the faster one did not compile, #650 slice 7c)
    // (`now`: swapped in once compiled, during a drag too: a drag's first program after the generic program, #650 slice 7c)
    const startUpgrade = ( data : RayData, key : string, curvature : boolean, f : LookFeatures, env : THREE.Texture | null, text : string | undefined = data.fast, now = false ) => {
        // (only for the plan given last: another tree's first program compiling, this one waits for no compile of ours)
        if (text == null || fastFailed.has( key ) || shown == null || shown.key != key || latest != key) return;
        dropUpgrade();
        // (the numbers of this plan's own tree: its latest values, or those it came with)
        const own : Own = ownOf( latestData != null && latestData.key == data.key ? latestData : data, floatTextures, lookTexture, lookLooked );
        const material = litMaterial( data, own, curvature, f, key, text );
        const mesh = new THREE.Mesh( geometry, material );
        mesh.frustumCulled = false;
        const fastOne = text === data.fast || data.fast == null;
        const program : Program = { key, mesh, material, own, faces : shown.faces, curvature, looksKey : featureKey( f ), fast : fastOne };
        const alone = new THREE.Scene();
        alone.environment = env;
        alone.add( mesh );
        const u : { program : Program, done : Promise<boolean> } = { program, done : Promise.resolve( false ) };
        u.done = renderer.compileAsync( alone, cam ).then( async () => {
            if (upgrade !== u) { alone.remove( mesh ); return false; }
            link.error = null;
            renderer.setRenderTarget( pickTarget );
            renderer.render( alone, cam );
            renderer.setRenderTarget( null );
            alone.remove( mesh );
            const error = reported();
            if (error != null || shown == null || shown.key != key) {
                if (upgrade === u) { upgrade = null; release( material, own ); }
                // (after the generic program, a faster program that did not compile gives way to the plan's first)
                if (error != null && shown?.generic === true && text === data.fast && data.glsl !== text) {
                    console.warn( `nurbs-ts rays: the faster program did not compile; the first is compiled in its place: ${error}` );
                    startUpgrade( data, key, curvature, f, env, data.glsl, now );
                    return upgrade != null ? (upgrade as { done : Promise<boolean> }).done : false;
                }
                if (error != null) { fastFailed.add( key ); console.warn( `nurbs-ts rays: the faster program did not compile; the first is kept: ${error}` ); }
                return false;
            }
            // (compiled during a drag: swapped in once it ends, the drag drawn by the first program)
            const showing = () => shown != null && shown.key == key ? shown : null;
            if (!now && movingNow && !(await rest( () => upgrade !== u || showing() == null ))) { if (upgrade === u) { upgrade = null; release( material, own ); } return false; }
            const on = showing();
            if (on == null || upgrade !== u) return false;
            upgrade = null;
            program.faces = on.faces;
            swap( program );
            if (fastOne) fastReady.add( key );
            // (the program swapped in is kept only once the GPU has finished its first picture: `keeping` says so meanwhile,
            // while the picture on screen is still the one before, of the same tree)
            swapping = program;
            draw( "shaded", null );
            const finishedOk = await finished();
            if (swapping === program) swapping = null;
            const done = finishedOk && shown === program;
            if (done) options.swapped?.();
            return done;
        } );
        upgrade = u;
    };

    // the part's own program put aside (`left`) drawn again for its tree: its numbers, swapped in at the next turn, drawn and
    // finished by the GPU (no compile: three and the driver keep its program); kept when it is the faster one
    // (a first program put aside before its faster one was compiled: the faster one asked again once the input has rested,
    // as after a first compile; its upgrade was dropped when another tree was given)
    const reuse = ( program : Program, data : RayData, key : string, curvature : boolean, f : LookFeatures, env : THREE.Texture | null ) : "program" => {
        left = null;
        setOwn( program.own, data );
        program.faces = data.faces;
        const p : { program : Program, done : Promise<boolean>, key : string, reused : true } = { program, done : Promise.resolve( false ), key, reused : true };
        let asked : Promise<boolean> | null = null;
        p.done = Promise.resolve().then( async () => {
            if (pending !== p) return false;
            pending = null;
            setOwn( program.own, latestData != null && latestData.key == data.key ? latestData : data );
            swap( program );
            shownDrawn = false;
            draw( "shaded", null );
            if (!(await finished()) || shown !== program) return false;
            shownDrawn = true;
            if (!program.fast && data.fast != null && !fastFailed.has( key )) {
                stirred = Math.max( stirred, performance.now() );
                asked = rest( () => shown !== program, () => latest == key ).then( ok => {
                    // (not on a pair's front: its faster program is the back's to compile, `RayViewPair`, never on the
                    // thread that draws what is on screen)
                    if (!ok || myRole == "front") return false;
                    startUpgrade( data, key, curvature, f, env );
                    return upgrade != null ? upgrade.done : false;
                } );
            }
            return true;
        } );
        pending = p;
        settling = { key, done : p.done };
        if (keeping != null && shown != null && keeping.key == shown.key) shownKeeping = keeping;
        keeping = { key, done : p.done.then( ok => ok && (program.fast || fastFailed.has( key ) || (asked ?? Promise.resolve( false )).then( up => up || (shown === program && fastFailed.has( key )) )) ) };
        return "program";
    };

    // a plan drawn by the generic program (#650 slice 7c): its numbers in the generic program's texture, the program swapped
    // in at the next turn (no compile: it waits only for the generic program's own, made with the view), drawn and finished
    // by the GPU; then, in a view alone (`whole`), the part's first program compiled at once and swapped in once compiled
    // (its faster one where it has none, or compiled it before), and its faster program once the input has rested, as in
    // slice 7b. Where the generic program did not compile, the plan is drawn as in slice 7b
    const genericUpdate = ( data : RayData, key : string, curvature : boolean, f : LookFeatures, env : THREE.Texture | null, g : NonNullable<typeof gen> ) : "program" => {
        const program = g.program;
        let asked : Promise<boolean> | null = null;
        const p : { program : Program, done : Promise<boolean>, key : string } = { program, done : Promise.resolve( false ), key };
        // (the plan's latest numbers: a drag's values given before the swap)
        const now = () => latestData != null && latestData.key == data.key ? latestData : data;
        p.done = g.ready.then( async ok => {
            if (pending !== p) return false;
            pending = null;
            if (!ok) {
                view.update( now() );
                return settling != null && settling.key == key ? settling.done : false;
            }
            program.key = key;
            program.faces = now().faces;
            genericOwn( now() );
            swap( program );
            shownDrawn = false;
            draw( "shaded", null );
            if (!(await finished()) || shown !== program || program.key != key) return false;
            shownDrawn = true;
            if (myRole == "whole") {
                // (the part's first program compiled at once and swapped in once compiled, during a drag too, as slice 7b
                // compiles a new tree's first program at once: a drag is not left on the generic program, about 1.2 times
                // the reference program's GPU time; its faster program then once the input has rested)
                const first = data.fast == null || fastReady.has( key ) ? data.fast ?? data.glsl : data.glsl;
                startUpgrade( data, key, curvature, f, env, first, true );
                const compiled = upgrade != null ? upgrade.done : Promise.resolve( false );
                asked = compiled.then( up => {
                    if (!up) return false;
                    const on = shown;
                    if (on == null || on.key != key || on.fast) return up;
                    stirred = Math.max( stirred, performance.now() );
                    return rest( () => shown !== on, () => latest == key ).then( ok => {
                        if (!ok) return false;
                        startUpgrade( data, key, curvature, f, env );
                        return upgrade != null ? upgrade.done : false;
                    } );
                } );
            }
            return true;
        } );
        pending = p;
        settling = { key, done : p.done };
        if (keeping != null && shown != null && keeping.key == shown.key) shownKeeping = keeping;
        keeping = { key, done : p.done.then( ok => ok && (asked ?? Promise.resolve( false )).then( up => up || (shown != null && shown.key == key && fastFailed.has( key )) ) ) };
        return "program";
    };

    const view : RayView = {
        update( data ) {
            // (the program of Curvature is the plan's with its probes: a variant of its own, compiled only once chosen)
            latestData = data;
            const env = environmentOf();
            const facesKey = data.facesKey ?? JSON.stringify( data.faces );
            if (facesKey != lookFacesKey) { lookFacesKey = facesKey; relook( data.faces ); }
            // (the program is the plan's, compiled for what its looks use, and with its probes under Curvature)
            const curvature = shadeNow == "curvature", f = features, key = data.key + (curvature ? CURVATURE_KEY : "") + featureKey( f );
            latest = key;
            latestFeatures = featureKey( f );
            placeLooks( data.bounds ?? null );
            failure = failed.get( key ) ?? null;
            if (failure != null) {
                // (a pending plan of the generic program, which is kept for the next part, or of the program on screen: not
                // released)
                if (pending != null) { if (pending.program !== shown) letGo( pending.program ); pending = null; }
                dropUpgrade();
                settling = { key : key, done : Promise.resolve( false ) };
                keeping = settling;
                return "program";
            }
            // (the back view of a pair showing the generic program for this key still compiles the part's own)
            if (shown != null && shown.key == key && !(backing() && shown.generic === true)) {
                // (a view alone back on the tree its generic program shows, whose own program's compile was dropped when another
                // tree was given: drawn by the generic program again and its own program asked again, as at its first plan)
                if (myRole == "whole" && shown.generic === true && upgrade == null && gen != null && gen.ok !== false && data.code != null && !curvature && !fastFailed.has( key ) && (keeping == null || keeping.key != key)) {
                    if (pending != null && pending.program !== shown) letGo( pending.program );
                    pending = null;
                    return genericUpdate( data, key, curvature, f, env, gen );
                }
                // (a pending plan of the program on screen, the generic program's for another tree: not let go, it is shown)
                if (pending != null) { if (pending.program !== shown) letGo( pending.program ); pending = null; }
                if (shown.generic === true) genericOwn( data ); else setOwn( shown.own, data );
                shown.faces = data.faces;
                if (upgrade != null) { setOwn( upgrade.program.own, data ); upgrade.program.faces = data.faces; }
                if ((keeping == null || keeping.key != key) && shownKeeping != null && shownKeeping.key == key) keeping = shownKeeping;
                return "uniforms";
            }
            dropUpgrade();
            // the part's own program put aside for this tree (a drag back to it), drawn again with no compile
            const aside = left != null && left.key == key ? left : pending != null && pending.reused === true && pending.program.key == key ? pending.program : null;
            if (aside != null) {
                if (pending != null && pending.program === aside) { setOwn( aside.own, data ); aside.faces = data.faces; return "program"; }
                if (pending != null) letGo( pending.program );
                pending = null;
                return reuse( aside, data, key, curvature, f, env );
            }
            // the generic program, where this view has one that can draw the plan (#650 slice 7c): no compile; the part's
            // own program after it (`whole`), or by the other view of a pair (`front`)
            const genericCan = gen != null && gen.ok !== false && data.code != null && !curvature && !backing();
            if (pending != null && (pending.key ?? pending.program.key) == key && (pending.program.generic === true) == genericCan) {
                if (genericCan) genericOwn( data ); else setOwn( pending.program.own, data );
                pending.program.faces = data.faces;
                return "program";
            }
            if (pending != null) letGo( pending.program );
            pending = null;
            if (genericCan && gen != null) return genericUpdate( data, key, curvature, f, env, gen );
            // (in front of a pair, a part the generic program cannot draw is drawn by the back view: nothing compiles here)
            if (myRole == "front") {
                settling = { key, done : Promise.resolve( false ) };
                keeping = settling;
                return "program";
            }
            // (a key whose faster program compiled before goes to it at once: three and the driver keep it; the back view of a
            // pair compiles the part's own program at once, #650 slice 7c)
            const fast = data.fast == null || fastReady.has( key ) || myRole == "back", glsl = data.fast != null && fast ? data.fast : data.glsl;
            const own : Own = ownOf( data, floatTextures, lookTexture, lookLooked );
            const material = litMaterial( data, own, curvature, f, key, glsl );
            const mesh = new THREE.Mesh( geometry, material );
            mesh.frustumCulled = false;
            const program : Program = { key, mesh, material, own, faces : data.faces, curvature, looksKey : featureKey( f ), fast };
            // compiled in the background (three's compileAsync polls KHR_parallel_shader_compile without waiting on the
            // driver), then drawn once and finished by the GPU before it is said to be drawn
            const alone = new THREE.Scene();
            // (compiled for the scene it is drawn in: three's lit programs depend on its environment)
            alone.environment = env;
            alone.add( mesh );
            const p : { program : Program, done : Promise<boolean> } = { program, done : Promise.resolve( false ) };
            // (the faster program's compile and swap, once asked)
            let asked : Promise<boolean> | null = null;
            p.done = renderer.compileAsync( alone, cam ).then( async () => {
                // superseded while it compiled: its material is disposed, and drawing it would have three build its
                // program again, at once and on this thread, and keep it (a later plan of the same key compiles anew)
                if (pending !== p) { alone.remove( mesh ); return false; }
                // used once, on the one-pixel target, so that three checks it now: a program that did not link is never
                // swapped in, and the picture before stays
                link.error = null;
                renderer.setRenderTarget( pickTarget );
                renderer.render( alone, cam );
                renderer.setRenderTarget( null );
                alone.remove( mesh );
                const error = reported();
                if (error != null) {
                    failed.set( program.key, error );
                    material.dispose();
                    if (pending === p) { pending = null; failure = error; }
                    return false;
                }
                if (pending !== p) return false;
                pending = null;
                swap( program );
                shownDrawn = false;
                // (the back view of a pair: one pixel of its hidden canvas, as the program's first draw for that canvas, its
                // pipeline built by the driver; the whole picture is drawn as its canvas comes on screen. During a drag its
                // pictures share the GPU with the front's: measured 2026-12-23 on the vine column, the back's whole picture
                // here ran with the front's value after the new tree, which took 105 ms against about 22 for the values
                // around it; with one pixel, 39 and 80 ms)
                const onePixel = backing();
                if (onePixel) { renderer.setScissor( 0, 0, 1, 1 ); renderer.setScissorTest( true ); }
                draw( "shaded", null );
                if (onePixel) renderer.setScissorTest( false );
                if (!(await finished()) || shown !== program) return false;
                // (the back view of a pair at rest: the part's volume program compiled and drawn once too, before the page shows
                // it. Not during a drag, `back-first`: a program's first draw runs in the GPU process's one main thread, which
                // every context's commands wait for, so the front's values waited for it too, measured 2026-12-23 on a fresh
                // shader cache: two first draws of about 3.3 s each, the picture's and the volume's, the second one now left
                // for when the volume is asked)
                if (myRole == "back" && data.bounds != null && renderer.extensions.get( "EXT_color_buffer_float" ) != null) await volumeOf( latestData != null && latestData.key == data.key ? latestData : data ).ready;
                if (shown !== program) return false;
                shownDrawn = true;
                // the faster program, compiled once the first picture is on the canvas and the input has rested (not before:
                // the first picture waits for no other compile, and a drag for none)
                if (!program.fast) {
                    stirred = Math.max( stirred, performance.now() );
                    // (another tree given meanwhile: not yet, its first program compiling waits for no compile of ours;
                    // back to this plan before that tree is drawn, the wait goes on, and the faster program is asked)
                    asked = rest( () => shown !== program, () => latest == key ).then( ok => {
                        if (!ok) return false;
                        startUpgrade( data, key, curvature, f, env );
                        return upgrade != null ? upgrade.done : false;
                    } );
                }
                return true;
            } );
            pending = p;
            settling = { key, done : p.done };
            if (keeping != null && shown != null && keeping.key == shown.key) shownKeeping = keeping;
            keeping = { key, done : p.done.then( ok => ok && (program.fast ? true : (asked ?? Promise.resolve( false )).then( up => up || (shown === program && fastFailed.has( key )) )) ) };
            return "program";
        },
        moving( on ) { if (movingNow && !on) stirred = performance.now(); movingNow = on; if (on) stirred = performance.now(); },
        drawn() {
            // (looks just given that need another program: it is asked for in a moment, `refeature`; answered for it)
            if (refeaturing) return Promise.resolve().then( () => view.drawn() );
            if (shown != null && shown.key == latest && shownDrawn) return Promise.resolve( true );
            if (settling == null || settling.key != latest) return Promise.resolve( false );
            return settling.done.then( ok => ok && shown?.key == latest );
        },
        failure() { return failure; },
        current() { return pending == null && shown != null && shown.key == latest && shownDrawn; },
        kept() {
            if (refeaturing) return Promise.resolve().then( () => view.kept() );
            if (view.keeping()) return Promise.resolve( true );
            if (keeping == null || keeping.key != latest) return Promise.resolve( false );
            return keeping.done.then( ok => ok && shown?.key == latest );
        },
        keeping() { return view.current() && shown != null && swapping !== shown && (shown.fast || fastFailed.has( shown.key )); },
        programs() { return { latest, shown : shown?.key ?? null, drawn : shownDrawn, keeping : view.keeping(), failure, generic : shown?.generic === true }; },
        role( r ) { myRole = r; },
        generic() { if (gen == null && !warmed) warm(); return gen?.ready ?? Promise.resolve( false ); },
        camera( c ) {
            // (the same camera given again, as the page gives it with each picture: nothing changes, and the canvas keeps
            // its picture)
            const key = JSON.stringify( [c.position, c.target, c.up ?? null, c.near, c.far] );
            if (key == cameraKey) return;
            cameraKey = key;
            canvasStale = true;
            const up = c.up ?? [0, 0, 1];
            cam.up.set( up[0], up[1], up[2] );
            cam.position.set( c.position[0], c.position[1], c.position[2] );
            cam.near = c.near; cam.far = c.far;
            cam.lookAt( c.target[0], c.target[1], c.target[2] );
            cam.updateProjectionMatrix();
            cam.updateMatrixWorld();
        },
        size( width, height, pixelRatio ) {
            const ratio = Math.min( pixelRatio ?? deviceRatio(), options.maxPixelRatio );
            // (the same size given again, as the page gives it with each picture: the canvas is not resized, which would
            // clear it, and keeps its picture)
            const key = `${String( width )} ${String( height )} ${String( ratio )}`;
            if (key == sizeKey) return;
            sizeKey = key;
            canvasStale = true;
            if (renderer.getPixelRatio() != ratio) renderer.setPixelRatio( ratio );
            renderer.setSize( width, height, false );
            given.width = width; given.height = height;
            cam.aspect = width / Math.max( 1, height );
            cam.updateProjectionMatrix();
        },
        render() { if (canvasStale || svgAtlas.version() != lookVersion) draw( "shaded", null ); },
        frameTime( width, height ) {
            const gl = renderer.getContext();
            if (gl.isContextLost()) return Promise.resolve( { missed : "lost" } );
            if (shown == null || shown.key != latest || !shownDrawn) return Promise.resolve( { missed : "superseded" } );
            const w = Math.max( 1, Math.round( width ) ), h = Math.max( 1, Math.round( height ) );
            if (timing == null || timing.width != w || timing.height != h) {
                timing?.dispose();
                timing = new THREE.WebGLRenderTarget( w, h, { depthBuffer : false } );
            }
            const t = performance.now();
            draw( "shaded", timing );
            return settledAt().then( at => at == "timeout" ? { missed : "timeout" } : at == null ? { missed : "lost" } : { ms : at - t } );
        },
        settled() { return settledAt().then( at => at == "timeout" ? null : at ); },
        image( output ) {
            const size = renderer.getDrawingBufferSize( new THREE.Vector2() ), w = size.x, h = size.y;
            if (target == null || target.width != w || target.height != h) {
                target?.dispose();
                target = new THREE.WebGLRenderTarget( w, h, { depthBuffer : false } );
            }
            draw( output, target );
            const raw = new Uint8Array( 4 * w * h ), data = new Uint8Array( 4 * w * h );
            renderer.readRenderTargetPixels( target, 0, 0, w, h, raw );
            for (let y = 0; y < h; y++) data.set( raw.subarray( 4 * w * (h - 1 - y), 4 * w * (h - y) ), 4 * w * y );
            return { width : w, height : h, data };
        },
        async volume( n, over, island ) {
            const data = latestData;
            if ((over ?? data?.bounds) == null || data == null || failure != null || renderer.extensions.get( "EXT_color_buffer_float" ) == null) return null;
            // (the generic program's volume while it draws the part, #650 slice 7c: no program of the part's own is compiled
            // for it; its numbers are the generic program's texture, which follows the plan's)
            const g = gen, generic = g != null && g.ok === true && shown === g.program && shown.key == latest;
            // (the part's own program on screen, its volume program not compiled yet, and the input not at rest: measured by
            // the generic program's volume program too, which gives the same number to the last bit, its texture written with
            // the plan's numbers; the part's own is compiled once the input has rested. A program's first draw holds the GPU
            // process's main thread, which every context's draws wait for: measured 2026-12-23 on the vine column in two
            // workers, a volume program's compile and first draw asked as a drag slowed held the picture on screen 380 ms)
            const borrow = !generic && g != null && g.ok === true && data.code != null && !restful() && (volumeProgram == null || volumeProgram.key != data.key);
            // (the program's key, with its looks' features, for "another plan given meanwhile"; the plan's own for its numbers)
            const drawnAs = latest;
            if (borrow) {
                genericOwn( data );
                const key = data.key;
                void rest( () => latest != drawnAs ).then( ok => { if (ok && latestData != null && latestData.key == key && failure == null && (volumeProgram == null || volumeProgram.key != key)) volumeOf( latestData ); } );
            }
            const v = generic || borrow ? { key : data.key, mesh : g.volume, own : g.program.own, ready : g.ready } : volumeOf( data );
            const stale = () => generic ? shown !== g.program || g.program.key != latest : borrow ? latest != drawnAs : volumeProgram !== v;
            if (!(await v.ready) || stale() || latestData?.key != v.key) return null;
            // drawn once the GPU has finished the picture before it (a fence): sent right behind it, the driver may run the
            // two as one batch, and the picture is then seen only once the volume is done too (measured on the vine column
            // in a worker, #650 slice 7b: a picture's fence and the volume's ended together, 15 to 50 ms late)
            await settledAt();
            // (a plan of another tree given meanwhile: not measured; `latestData` is never unset once given; the part's own
            // program swapped in meanwhile: measured by its own volume program)
            if (generic && shown !== g.program && latestData.key == v.key) return view.volume( n, over, island );
            if (stale() || latestData.key != v.key) return null;
            // the latest numbers of the same tree, and their box
            const now = latestData, b = over ?? now.bounds;
            if (b == null) return null;
            if (borrow) genericOwn( now );
            else if (!generic) setOwn( v.own, now );
            const volumeTarget = volumeTargetOf( n );
            box.uVolMin.value.set( b.min[0], b.min[1], b.min[2] );
            box.uVolMax.value.set( b.max[0], b.max[1], b.max[2] );
            box.uVolN.value = n;
            box.uVolIsland.value = island ?? -1;
            const alone = new THREE.Scene();
            alone.add( v.mesh );
            renderer.setRenderTarget( volumeTarget );
            renderer.setClearColor( 0x000000, 0 );
            renderer.clear();
            renderer.render( alone, cam );
            renderer.setRenderTarget( null );
            alone.remove( v.mesh );
            // read back without waiting for the GPU (a pixel buffer and a fence): a picture is never held up by its volume
            const px = new Float32Array( 4 * n * n );
            await renderer.readRenderTargetPixelsAsync( volumeTarget, 0, 0, n, n, px );
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) {
                if ((px[i + 1] ?? 0) > 0) return null;
                sum += px[i] ?? 0;
            }
            return { volume : sum * ((b.max[0] - b.min[0]) / n) * ((b.max[1] - b.min[1]) / n), n };
        },
        pick( x, y ) {
            const { width : w, height : h } = css();
            if (shown == null || !(w > 0 && h > 0)) return null;
            shared.uPick.value = 1;
            shared.uPickNdc.value.set( x / w * 2 - 1, 1 - y / h * 2 );
            draw( "leaf", pickTarget );
            shared.uPick.value = 0;
            const px = new Uint8Array( 4 );
            renderer.readRenderTargetPixels( pickTarget, 0, 0, 1, 1, px );
            const leaf = (px[0] ?? 0) - 1, face = (px[1] ?? 0) - 1;
            return leaf < 0 ? null : { leaf, face, name : shown.faces[leaf]?.[face] ?? "" };
        },
        picture( output ) { return Promise.resolve( view.image( output ) ); },
        pickAt( x, y ) { return Promise.resolve( view.pick( x, y ) ); },
        forget() {
            if (shown != null) letGo( shown );
            if (pending != null) letGo( pending.program );
            if (left != null) letGo( left );
            shown = null; left = null;
            dropGeneric();
            if (volumeProgram != null) release( volumeProgram.material, volumeProgram.own );
            dropUpgrade();
            fastReady.clear();
            shown = null; pending = null; settling = null; keeping = null; shownDrawn = false; swapping = null; latest = ""; latestFeatures = ""; volumeProgram = null;
            // the environment is a render target's picture, which a lost context does not keep (a texture with its data, as
            // the looks', three uploads again): it is drawn again at the next update
            environment?.dispose(); pmrem?.dispose();
            environment = null; pmrem = null; scene.environment = null;
            // (the generic program compiled again in the restored context)
            if (warmed) warm();
        },
        colors( c, b ) {
            color.set( c );
            plainCss = c;
            relook( lookFaces );
            background.set( b ).convertLinearToSRGB();
        },
        looks( looks, box, leafBoxes ) {
            lookList = looks ?? [];
            svgAtlas.keep( svgsOf( lookList ) );
            lookBox = box;
            lookLeafBoxes = leafBoxes ?? [];
            lookBounds = latestData?.bounds ?? null;
            relook( lookFaces );
            placeLooks( latestData?.bounds ?? null );
            refeature();
        },
        highlight( leaf, face ) { shared.uHiLeaf.value = leaf; shared.uHiFace.value = face; },
        uniformVectors() {
            // (a lost context answers null)
            const gl = renderer.getContext(), n = gl.getParameter( gl.MAX_FRAGMENT_UNIFORM_VECTORS ) as number | null;
            return typeof n == "number" && !gl.isContextLost() ? n : null;
        },
        async motifs() { await svgAtlas.ready(); return svgAtlas.state(); },
        shading( mode, o ) {
            const was = shadeNow == "curvature";
            if (mode != "curvature") shadeBefore = mode;
            shadeNow = mode;
            // to or from Curvature: the plan's program with or without its probes, compiled in the background (the picture
            // before stays until it is drawn: `drawn`)
            if (was != (mode == "curvature") && latestData != null) this.update( latestData );
            if (o?.stripes != null) shared.uStripes.value = o.stripes;
            if (o?.curvatureScale != null) shared.uCurvatureScale.value = o.curvatureScale;
        },
        dispose() {
            svgAtlas.dispose();
            if (shown != null) letGo( shown );
            if (pending != null) letGo( pending.program );
            if (left != null) letGo( left );
            shown = null; left = null;
            dropGeneric();
            if (volumeProgram != null) release( volumeProgram.material, volumeProgram.own );
            dropUpgrade();
            pending = null; shown = null; volumeProgram = null;
            geometry.dispose();
            target?.dispose();
            timing?.dispose();
            for (const t of volumeTargets.values()) t.dispose();
            volumeTargets.clear();
            pickTarget.dispose();
            for (const t of lookTextures) t.dispose();
            lookTextures.clear();
            environment?.dispose();
            pmrem?.dispose();
            renderer.dispose();
            // the context is let go at once, not when the canvas is collected (a browser keeps a few at most)
            renderer.forceContextLoss();
        },
    };
    // (every call but those that only read, measure or draw offscreen may change the picture: the canvas then waits for
    // its render; the camera and the size say so themselves, only when they change)
    const reads = new Set<string>( ["camera", "size", "render", "frameTime", "settled", "image", "volume", "pick", "pickAt", "picture", "drawn", "kept", "keeping", "programs", "failure", "current", "uniformVectors", "moving"] );
    const calls = view as unknown as Record<string, unknown>;
    for (const name of Object.keys( calls )) {
        const f = calls[name];
        if (reads.has( name ) || typeof f != "function") continue;
        calls[name] = ( ...a : Array<unknown> ) : unknown => { canvasStale = true; return (f as ( ...b : Array<unknown> ) => unknown).apply( view, a ); };
    }
    renderer.domElement.addEventListener( "webglcontextrestored", () => { canvasStale = true; cameraKey = null; sizeKey = null; refreshFloatTextures( floatTextures ); } );
    if (options.warm !== false) warm();
    return view;
}
