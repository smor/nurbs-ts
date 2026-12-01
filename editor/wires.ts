// The editor's wire rules (#175). The editor holds no rule of its own about which wire fits which port: it asks the
// library's table (`Graph.accepts`, which is `Wires.accepts` of the port's type), so a drop the editor allows is a wire
// `Graph.compile` accepts. No React and no three here: the rules run in Node tests too.
import { Graph } from "../src/index.js";
import type { GraphPort, WireAccept, WireType } from "../src/index.js";

/**
 * The type of wire a port takes (a number, a solid or a curve), or null when the port takes no wire (an inline text, a
 * choice, a function, a profile).
 */
export function portWire( p : GraphPort ) : WireType | null {
    return Graph.portType( p );
}

/**
 * The verdict on a wire of type `have` dropped on the port `p`: `exact`, `converted` (a lossless conversion applies) or
 * `refused`. It is the compiler's own verdict, `Graph.accepts( p, have )`.
 */
export function verdict( have : WireType, p : GraphPort ) : WireAccept {
    return Graph.accepts( p, have );
}

/** The class of the edge that carries a wire of this type: `e-number`, `e-solid`, `e-curve`, ... */
export function edgeClass( type : WireType ) : string {
    return "e-" + type;
}
