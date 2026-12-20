// What the editor gives the Rays adapter (#650, slice 2): the part on display as the ray caster draws it, planned on the
// page from the document the exact result was built from (`Graph.previewTree`, `RayPlans.plan`: no solid is built and no
// Boolean is run), or why the rays cannot draw it, in words, while the mesh stands in.
import { Graph, RayPlans } from "../src/index.js";
import type { GraphDocument } from "../src/index.js";
import type { RayData } from "@nurbs-ts/draw-three";

// the graph the plans are read with (its own cache, apart from the worker's model)
const graph = new Graph();

/** The words the Rays adapter gives for the shelf, which the rays do not draw yet. */
export const RAYS_NO_SHELF = "the rays do not draw the shelf yet";

/**
 * The part to draw by rays: the plan of the output `output` of `doc` (the document an exact result was built from), or
 * why there is none.
 *
 * @param doc the document, as it was sent to the engine
 * @param output the output drawn (undefined for the document's own)
 * @param maxVectors how many vec4 of uniforms the plan may take (the Rays adapter's `maxVectors()`)
 */
export function raysPart( doc : GraphDocument, output : string | undefined, maxVectors : number ) : RayData | { unsupported : string } {
    let tree;
    try { tree = graph.previewTree( doc, { output } ); }
    catch (e) { return { unsupported : `the part could not be read for the rays (${e instanceof Error ? e.message : String( e )})` }; }
    const plan = RayPlans.plan( tree, { maxVectors } );
    if (plan.unsupported == null) return plan;
    return { unsupported : plan.feature != null ? notDrawn( doc, plan.feature, plan.unsupported ) : plan.unsupported };
}

// the words for a kind of node or feature, by the last part of its type ("profile/extrude": "extrude")
const NOUNS : { [kind : string] : string } = { extrude : "extrusion", revolve : "revolution", sweep : "sweep", pipe : "tube", round : "rounding",
    fillet : "fillet", chamfer : "chamfer", shell : "shell", lattice : "lattice", "from-solid" : "mesh" };

// Why the rays do not draw a feature, in the words of the View menu, from the node's type in the document (the kernel's
// reason speaks of the GPU preview, #497): 'the extrusion "plate" is not drawn by rays yet'. For a feature inside a
// component (not a node of the document), its kind is read from the kernel's words ('a revolve has …', 'the primitive
// "torus" has …'); a part with too many operands keeps the kernel's count.
function notDrawn( doc : GraphDocument, feature : string, reason : string ) : string {
    const many = /more than (\d+) operands/.exec( reason );
    if (many != null) return `the part has more than ${many[1] ?? ""} operands, too many for the rays`;
    const type = Object.prototype.hasOwnProperty.call( doc.nodes, feature ) ? doc.nodes[feature]?.type : undefined;
    const kind = type != null ? type.slice( type.lastIndexOf( "/" ) + 1 ) : /^the primitive "([^"]+)"/.exec( reason )?.[1] ?? /^an? (\S+)/.exec( reason )?.[1] ?? null;
    if (kind == null) return `"${feature}" is not drawn by rays yet`;
    return `the ${NOUNS[kind] ?? kind} "${feature}" is not drawn by rays yet`;
}
