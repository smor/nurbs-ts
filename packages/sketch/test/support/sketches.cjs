// Sketch documents shared by the tests and the check page of #322. Each is plain data, as a program or an agent would
// write it; the recorded positions are a rough drawing (off by a few millimetres), never the solution.

'use strict';

/** A rectangle w × h with its lower left corner fixed at the origin: fully constrained. */
function rectangle(params = { w : 40, h : 20 }) {
	return {
		sketch : 1, params,
		entities : [
			{ id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 41, 1 ] },
			{ id : 'C', kind : 'point', at : [ 39, 22 ] }, { id : 'D', kind : 'point', at : [ -1, 19 ] },
			{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : 'B', to : 'C' },
			{ id : 'c', kind : 'segment', from : 'C', to : 'D' }, { id : 'd', kind : 'segment', from : 'D', to : 'A' },
		],
		constraints : [
			{ kind : 'fixed', of : [ 'A' ] },
			{ kind : 'horizontal', of : [ 'a' ] }, { kind : 'vertical', of : [ 'b' ] },
			{ kind : 'horizontal', of : [ 'c' ] }, { kind : 'vertical', of : [ 'd' ] },
			{ id : 'width', kind : 'length', of : [ 'a' ], value : 'w' },
			{ id : 'height', kind : 'length', of : [ 'b' ], value : 'h' },
		],
	};
}

/**
 * After Hoffmann's example ("Constraint-based computer-aided design", Purdue, 2005, §2.4, figures 2 and 4): a profile
 * whose arc b rounds the top, its centre inside the profile as drawn, with the angles at the base 45° and 68°. The
 * paper's figure gives no lengths, so these are ours: base AB = 40, side BC = 25, the arc tangent to BC at C and to
 * DA at D. When both angles go to 20°, the sides meet below C, and the arc can only touch them with its centre outside
 * the profile: the mirror of the drawing, which the sketch must report rather than return.
 */
function hoffmann(params = { alpha : 45, beta : 68 }) {
	return {
		sketch : 1, params,
		entities : [
			{ id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 40, 0 ] },
			{ id : 'C', kind : 'point', at : [ 30.6, 23.2 ] }, { id : 'D', kind : 'point', at : [ 24.4, 24.4 ] },
			{ id : 'O', kind : 'point', at : [ 27.1, 21.8 ] },
			{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'c', kind : 'segment', from : 'B', to : 'C' },
			{ id : 'b', kind : 'arc', centre : 'O', from : 'C', to : 'D' }, { id : 'd', kind : 'segment', from : 'D', to : 'A' },
		],
		constraints : [
			{ kind : 'fixed', of : [ 'A' ] }, { kind : 'horizontal', of : [ 'a' ] },
			{ id : 'base', kind : 'length', of : [ 'a' ], value : 40 },
			{ id : 'beta', kind : 'angle', of : [ 'a', 'c' ], value : '180 - beta' },
			{ id : 'alpha', kind : 'angle', of : [ 'a', 'd' ], value : '180 + alpha' },
			{ id : 'side', kind : 'length', of : [ 'c' ], value : 25 },
			{ kind : 'tangent', of : [ 'c', 'b' ] }, { kind : 'tangent', of : [ 'd', 'b' ] },
		],
	};
}

/** Two segments joined at B, A fixed and AB horizontal: three free directions, three missing dimensions. */
function partial() {
	return {
		sketch : 1,
		entities : [
			{ id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 30, 2 ] }, { id : 'C', kind : 'point', at : [ 28, 15 ] },
			{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : 'B', to : 'C' },
		],
		constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'horizontal', of : [ 'a' ] } ],
	};
}

/** A slot: two half circles (arcs) joined by two horizontal segments, each arc tangent to both. */
function slot(params = { len : 30, r : 6 }) {
	return {
		sketch : 1, params,
		entities : [
			{ id : 'O1', kind : 'point', at : [ 0, 0 ] }, { id : 'O2', kind : 'point', at : [ 31, 1 ] },
			{ id : 'P1', kind : 'point', at : [ 0, -5 ] }, { id : 'P2', kind : 'point', at : [ 30, -6 ] },
			{ id : 'P3', kind : 'point', at : [ 32, 7 ] }, { id : 'P4', kind : 'point', at : [ 1, 6 ] },
			{ id : 'bottom', kind : 'segment', from : 'P1', to : 'P2' },
			{ id : 'right', kind : 'arc', centre : 'O2', from : 'P2', to : 'P3' },
			{ id : 'top', kind : 'segment', from : 'P3', to : 'P4' },
			{ id : 'left', kind : 'arc', centre : 'O1', from : 'P4', to : 'P1' },
		],
		constraints : [
			{ kind : 'fixed', of : [ 'O1' ] }, { kind : 'horizontal', of : [ 'O1', 'O2' ] },
			{ id : 'length', kind : 'distance', of : [ 'O1', 'O2' ], value : 'len' },
			{ id : 'radius', kind : 'radius', of : [ 'left' ], value : 'r' },
			{ kind : 'equal', of : [ 'left', 'right' ] },
			{ kind : 'tangent', of : [ 'bottom', 'right' ] }, { kind : 'tangent', of : [ 'right', 'top' ] },
			{ kind : 'tangent', of : [ 'top', 'left' ] }, { kind : 'tangent', of : [ 'left', 'bottom' ] },
		],
	};
}

module.exports = { rectangle, hoffmann, partial, slot };
