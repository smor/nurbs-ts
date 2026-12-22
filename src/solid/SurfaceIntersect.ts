import { MeshData, NurbsSurfaceData, Point, UV } from "../core/Data.js";
import { Mat } from "../core/Mat.js";
import { Vec } from "../core/Vec.js";
import { Eval } from "../eval/Eval.js";
import { Intersect } from "../eval/Intersect.js";
import { Make } from "../eval/Make.js";
import { Offset } from "../eval/Offset.js";
import { offSlab } from "./SurfaceSlab.js";
import { SurfaceLoops, CriticalPoint } from "./SurfaceLoops.js";
import { Fdlibm } from "../core/Fdlibm.js";

// A surface with the information the intersection needs about its parameter domain: whether it closes on itself
// in u or in v (a periodic direction has a seam that intersection curves may cross).
// The size, relative to a surface's box, to which a side of its domain and the other surface are subdivided when their
// crossings are looked for (`sideCrossings`); the crossings are then refined onto both surfaces.
const SIDE_CROSSING = 1e-7;

export interface SurfaceDomain {
    surface : NurbsSurfaceData;
    periodic? : [boolean, boolean];
}

// One branch of the intersection of two surfaces, as a polyline whose every vertex lies on both surfaces (to the
// refinement tolerance) and carries its parameters on each.
export interface IntersectionCurve {
    points : Array<Point>;
    uvA : Array<UV>;
    uvB : Array<UV>;
    // per vertex, a bit mask of the seams of surface A (1: u seam, 2: v seam) that the vertex lies on; the vertex's
    // parameter in that direction is then stored as the start of the domain, and also stands for the end
    seamA : Array<number>;
    seamB : Array<number>;
    // true for a closed loop; the last vertex is then not a repeat of the first
    closed : boolean;
}

export interface SurfaceIntersectOptions {
    // grid resolution used to find the branches (default 48 x 48 per surface)
    divsA? : [number, number];
    divsB? : [number, number];
    // target distance between consecutive vertices (default: 1/100 of the smaller surface's size)
    step? : number;
    // refinement tolerance on the distance between the two surfaces (default 1e-9)
    tolerance? : number;
    // look for closed loops smaller than the grid, from the critical points of the distance between the surfaces
    // (`SurfaceLoops`); default true
    loops? : boolean;
    // cells per direction in which critical points are sought (default 8)
    loopCells? : number;
}

// The full result of an intersection: its branches, and the isolated points where the two surfaces touch without
// crossing (tangent contact), which produce no branch.
export interface SurfaceIntersection {
    curves : Array<IntersectionCurve>;
    touching : Array<CriticalPoint>;
    // branches along which the surfaces are tangent (a cylinder lying on a plane): they touch there without
    // crossing, so the branch separates nothing; left out of `curves`
    tangent : Array<IntersectionCurve>;
}

// Surface-surface intersection with parameters on both surfaces.
//
// The method is the usual one for general free-form surfaces (Patrikalakis and Maekawa, "Shape Interrogation for
// Computer Aided Design and Manufacturing", 2002, ch. 5; Barnhill and Kersey, "A marching method for parametric
// surface/surface intersection", CAGD 1990):
//
// 1. find a start point on every branch from an approximation, here the intersection of two grid triangulations,
//    which finds every branch that the grids resolve (branches smaller than a grid cell can be missed)
// 2. refine each point onto both surfaces with the three-plane Newton iteration (the point where the two tangent
//    planes and the plane normal to both meet), keeping the parameters on both surfaces, which trimming needs
// 3. densify the branch until consecutive points are `step` apart, refining every inserted point
// 4. insert an exact vertex wherever the branch crosses the seam of a periodic surface (isocurve/surface Newton),
//    so the trimmed faces can be split there
// 5. find the closed loops step 1 cannot resolve from the critical points of the distance between the surfaces
//    (`SurfaceLoops`, after Sinha's theorem), and trace each with a marching method (`trace`)

export class SurfaceIntersect {

    public static surfaces( A : SurfaceDomain, B : SurfaceDomain, options? : SurfaceIntersectOptions ) : Array<IntersectionCurve> {
        return SurfaceIntersect.analyze( A, B, options ).curves;
    }

    // Whether two surfaces are certainly apart: no box of one's knot spans meets a box of the other's. Over a knot span
    // a NURBS surface (positive weights) lies in the convex hull of the (p + 1)(q + 1) control points that act there
    // (the strong convex hull property: Piegl and Tiller, The NURBS Book, 2nd ed., P3.29 and P4.24), so it lies in their
    // box; boxes that do not meet hold no common point. Finer than the surfaces' own boxes where a surface winds
    // round another (a long twisted extrusion's faces round a bore through it: each face's box holds the bore).
    public static apart( a : NurbsSurfaceData, b : NurbsSurfaceData ) : boolean {
        const boxes = (s : NurbsSurfaceData) => {
            const out : Array<{ min : Array<number>, max : Array<number> }> = [];
            const spans = (knots : Array<number>, p : number) => {
                const r : Array<number> = [];
                for (let i = p; i + 1 < knots.length - p; i++) if (knots[i + 1] > knots[i]) r.push( i );
                return r;
            };
            const cp = s.controlPoints;
            for (const i of spans( s.knotsU, s.degreeU )) for (const j of spans( s.knotsV, s.degreeV )) {
                const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
                for (let k = i - s.degreeU; k <= i; k++) for (let l = j - s.degreeV; l <= j; l++) {
                    const hp = cp[k][l], w = hp[hp.length - 1];
                    if (!(w > 0)) return null;
                    for (let c = 0; c < 3; c++) { const x = hp[c] / w; if (x < min[c]) min[c] = x; if (x > max[c]) max[c] = x; }
                }
                out.push( { min : min, max : max } );
            }
            return out;
        };
        const ba = boxes( a ), bb = boxes( b );
        if (ba == null || bb == null) return false;
        let size = 0;
        for (const x of ba.concat( bb )) for (let c = 0; c < 3; c++) size = Math.max( size, Math.abs( x.min[c] ), Math.abs( x.max[c] ) );
        const eps = 1e-9 * (1 + size);
        for (const x of ba) for (const y of bb) {
            if (x.min[0] <= y.max[0] + eps && y.min[0] <= x.max[0] + eps && x.min[1] <= y.max[1] + eps && y.min[1] <= x.max[1] + eps
                && x.min[2] <= y.max[2] + eps && y.min[2] <= x.max[2] + eps) return false;
        }
        return true;
    }

    // The branches of the intersection and the points where the surfaces touch.
    public static analyze( A : SurfaceDomain, B : SurfaceDomain, options? : SurfaceIntersectOptions ) : SurfaceIntersection {
        const o = options != null ? options : {};
        const tol = o.tolerance != null ? o.tolerance : 1e-9;
        const a = A.surface, b = B.surface;
        // surfaces apart have no branches, loops or contacts: nothing more to look for (#146)
        if (SurfaceIntersect.apart( a, b )) return { curves : [], touching : [], tangent : [] };
        const ma = SurfaceIntersect.gridMesh( a, o.divsA != null ? o.divsA : [48, 48] );
        const mb = SurfaceIntersect.gridMesh( b, o.divsB != null ? o.divsB : [48, 48] );
        const step = o.step != null ? o.step : Math.min( SurfaceIntersect.size( ma ), SurfaceIntersect.size( mb ) ) / 100;

        const out : Array<IntersectionCurve> = [];
        // surfaces that coincide over an area (two copies of a cylinder) have no branches there, only the sides of
        // one lying on the other (found below); their meshes would cross everywhere, at great cost, and for nothing
        const eps0 = Math.max( 1e3 * tol, 1e-7 * Math.max( SurfaceIntersect.size( ma ), SurfaceIntersect.size( mb ) ) );
        const coincide = SurfaceIntersect.coincide( a, b, eps0 );
        let edge = -1; // the longest mesh edge, found once when first needed
        const meshEdge = () => edge >= 0 ? edge : (edge = SurfaceIntersect.meshEdge( ma, mb ));
        if (!coincide) for (const pl of Intersect.meshes( ma, mb )) {
            const pts : Array<Point> = [], ua : Array<UV> = [], ub : Array<UV> = [];
            // the polyline's last point refined, kept or not: where it is within a fifth of a step of the point
            // before it, it is not kept, but it is still where the branch ends (unless it is back at the first: below)
            let last : { point : Point, uvA : UV, uvB : UV } | null = null, kept : { uvA : UV, uvB : UV } | null = null, first : Point | null = null;
            for (const ip of pl) {
                const r = SurfaceIntersect.refine( A, B, ip.uv0, ip.uv1, tol );
                if (r == null) continue;
                last = r;
                if (pts.length > 0 && Vec.dist( pts[pts.length - 1], r.point ) < step * 0.2) continue;
                pts.push( r.point ); ua.push( r.uvA ); ub.push( r.uvB );
                kept = r;
                if (first == null) first = r.point;
            }
            if (pts.length < 2 || last == null || kept == null || first == null) continue;
            const gap = Vec.dist( pts[0], pts[pts.length - 1] );
            // ends close together close the branch, unless both lie on a side of a domain (an arc cut short by an
            // edge, such as a notch across a rim, whose ends can be nearer each other than a mesh edge). The last end
            // is the last point refined, even where it was not kept: a window's rounded corner, a branch 1.9 mm long
            // against a cap whose grid cells are 7.6 mm across, ends on the corner's side 0.15 mm past the last point
            // kept, and read from that point it was taken for a closed loop, which left the cap uncut (#284). A
            // polyline that comes back to its first point is a loop, and its last point, the copy of the first, says
            // nothing of a side: refined onto a closed surface's seam (two equal cylinders whose axes meet, #240), it
            // would open the loop; there the last point kept is read, as before
            const end = Vec.dist( last.point, first ) < step * 0.2 ? kept : last;
            const bothOnSides = SurfaceIntersect.endOnSide( A, B, ua[0], ub[0] ) && SurfaceIntersect.endOnSide( A, B, end.uvA, end.uvB );
            const closed = !bothOnSides && (gap < step * 2 || gap < meshEdge() * 1.5);
            if (closed && gap < step * 0.2) { pts.pop(); ua.pop(); ub.pop(); }
            let c : IntersectionCurve = { points : pts, uvA : ua, uvB : ub, seamA : pts.map( _ => 0 ), seamB : pts.map( _ => 0 ), closed : closed };
            // ends a few steps apart close the branch only if it does not run on, a short way, out of a domain at
            // both: a notch's arc across a disc's rim stops short of the rim on the meshes, with its ends nearer each
            // other than a mesh edge (#95); a loop's ends reach no side within a fraction of the gap between them
            if (closed && gap >= step * 2) {
                const open = SurfaceIntersect.extendToEdges( A, B, { ...c, closed : false }, Math.max( step, meshEdge() ) * 4, tol );
                const n = open.points.length - 1, m = pts.length - 1;
                const near = Vec.dist( open.points[0], pts[0] ) < 0.5 * gap && Vec.dist( open.points[n], pts[m] ) < 0.5 * gap;
                if (near && SurfaceIntersect.endOnSide( A, B, open.uvA[0], open.uvB[0] ) && SurfaceIntersect.endOnSide( A, B, open.uvA[n], open.uvB[n] )) c = open;
            }
            else if (!closed) c = SurfaceIntersect.extendToEdges( A, B, c, Math.max( step, meshEdge() ) * 4, tol );
            c = SurfaceIntersect.densify( A, B, c, step, tol );
            if (c.closed && c.points.length < SurfaceIntersect.MIN_LOOP_POINTS) {
                // a loop not much bigger than the step is too coarse to trim with: trace it again, finer
                const fine = SurfaceIntersect.retrace( A, B, c, tol );
                if (fine != null) c = fine;
            }
            c = SurfaceIntersect.insertSeams( A, B, c, tol );
            out.push( c );
        }
        // A branch ends only where it leaves a domain, or closes (the single-component count of Barton, Elber and
        // Hanniel: a branch crosses the boundary of the domain box at its ends). An open piece ending inside both
        // domains, or a piece lying on another, means the meshes' intersection broke up (their vertices on the branch:
        // a circle at a round fraction of a disc's radius, coaxial with a tube). Then the branches are traced again
        // from the pieces' points, each traced once (Barnhill and Kersey's marching, `trace`).
        if (SurfaceIntersect.broken( A, B, out )) {
            const seeds = ([] as Array<{ uvA : UV, uvB : UV }>).concat( ...out.map( c => c.points.map( (_, k) => ({ uvA : c.uvA[k], uvB : c.uvB[k] }) ) ) );
            const traced : Array<IntersectionCurve> = [];
            for (const sd of seeds) {
                const r = SurfaceIntersect.refine( A, B, sd.uvA, sd.uvB, tol );
                if (r == null || traced.some( c => SurfaceIntersect.onCurve( c, r.point ) )) continue;
                let c = SurfaceIntersect.trace( A, B, r, step, tol );
                if (c == null) continue;
                if (!c.closed) c = SurfaceIntersect.extendToEdges( A, B, c, 4 * step, tol );
                traced.push( SurfaceIntersect.insertSeams( A, B, c, tol ) );
            }
            out.length = 0;
            out.push( ...traced );
        }
        // a side of one domain lying on the other surface (a boss standing on a face, a tube ending on a plane): the
        // meshes touch there along a whole edge, which their intersection resolves poorly; the branch is that side,
        // exactly, and the branches found along it are dropped
        const eps = Math.max( 1e3 * tol, 1e-7 * Math.max( SurfaceIntersect.size( ma ), SurfaceIntersect.size( mb ) ) );
        // (a side along a side of the other, edge to edge, is no branch, but what the meshes found along it is dropped)
        const all = SurfaceIntersect.sidesOn( A, B, step, eps ).map( x => ({ c : x.c, side : x.side, edge : x.edge, a : true }) ).concat(
            SurfaceIntersect.sidesOn( B, A, step, eps ).map( x => ({ c : SurfaceIntersect.swap( x.c ), side : x.side, edge : x.edge, a : false }) ) );
        const sides = all.filter( x => !x.edge );
        // (the sides' branches are exact, however short: kept below whatever their length)
        const exact = new Set<IntersectionCurve>();
        if (all.length > 0) {
            const da = SurfaceIntersect.domain( a ), db = SurfaceIntersect.domain( b );
            const on = (c : IntersectionCurve) => all.some( x => {
                const d = x.a ? da : db, uv = x.a ? c.uvA : c.uvB, w = d[2 * x.side.axis + 1] - d[2 * x.side.axis];
                return uv.every( p => Math.abs( p[x.side.axis] - x.side.value ) < 1e-6 * w );
            } );
            for (let k = out.length - 1; k >= 0; k--) if (on( out[k] )) out.splice( k, 1 );
            // a side of each lying on the other (two faces meeting at a right angle along both their edges): once
            sides.forEach( (x, k) => {
                if (!x.a && sides.some( (y, j) => j < k && y.a && x.c.uvA.every( p => Math.abs( p[y.side.axis] - y.side.value ) < 1e-6 * (da[2 * y.side.axis + 1] - da[2 * y.side.axis]) ) )) return;
                const c = SurfaceIntersect.insertSeams( A, B, x.c, tol );
                out.push( c ); exact.add( c );
            } );
        }
        const touching : Array<CriticalPoint> = [];
        if (o.loops !== false && !coincide) {
            const found = SurfaceLoops.seeds( A, B, { cells : o.loopCells } );
            touching.push( ...found.touching );
            for (const s of found.starts) {
                const r = SurfaceIntersect.refine( A, B, s.uvA, s.uvB, tol );
                if (r == null) continue;
                // a start point on a branch already found adds nothing
                if (out.some( c => SurfaceIntersect.onCurve( c, r.point ) )) continue;
                let c = SurfaceIntersect.trace( A, B, r, Math.min( step, Math.max( s.size / 12, 1e-6 * step ) ), tol );
                if (c == null) continue;
                if (!c.closed) c = SurfaceIntersect.extendToEdges( A, B, c, 4 * step, tol );
                c = SurfaceIntersect.insertSeams( A, B, c, tol );
                out.push( c );
            }
        }
        // every open branch ends on a side of a domain (Barton, Elber and Hanniel's single-component count): where a
        // side of one domain crosses the other surface, a branch starts, however short (a cone's side cutting a corner of
        // a groove off, 0.05 mm across, where its end plane, floor and wall meet: #250). The meshes and the loops'
        // seeds can step over such a branch; each crossing not on a branch already found is traced from
        const boundary = new Set<IntersectionCurve>();
        if (!coincide) for (const seed of SurfaceIntersect.sideCrossings( A, B, tol ).concat( SurfaceIntersect.sideCrossings( B, A, tol ).map( x => ({ point : x.point, uvA : x.uvB, uvB : x.uvA }) ) )) {
            // (a branch through a side's crossing is a branch, however short: it is kept below, like the ones traced here)
            const known = out.find( c => SurfaceIntersect.onCurve( c, seed.point ) );
            if (known != null) { boundary.add( known ); continue; }
            const r = SurfaceIntersect.refine( A, B, seed.uvA, seed.uvB, tol );
            if (r == null) continue;
            const through = out.find( c => SurfaceIntersect.onCurve( c, r.point ) );
            if (through != null) { boundary.add( through ); continue; }
            // (a contact, where the normals are parallel, starts no branch)
            if (Vec.norm( Vec.cross( SurfaceIntersect.unitNormal( a, r.uvA ), SurfaceIntersect.unitNormal( b, r.uvB ) ) ) < SurfaceIntersect.TANGENT_SINE) continue;
            let c = SurfaceIntersect.trace( A, B, r, step, tol, 20000, true );
            if (c == null) continue;
            if (!c.closed) c = SurfaceIntersect.extendToEdges( A, B, c, 4 * step, tol );
            c = SurfaceIntersect.insertSeams( A, B, c, tol );
            out.push( c ); boundary.add( c );
        }
        // two branches that cross where the surfaces touch (two equal cylinders whose axes meet: two ellipses through two
        // points of tangency, #240) cross there, so each branch through such a point ends at it, the point found exactly
        // (the collinear normals' Newton of `SurfaceLoops`), and the arcs that meet there share it
        const crossings : Array<CriticalPoint> = [];
        for (const t of touching) {
            const x = SurfaceIntersect.tangency( A, B, t.uvA, t.uvB, tol );
            if (x != null) crossings.push( x );
        }
        if (crossings.length > 0) {
            const split : Array<IntersectionCurve> = [];
            for (const c of out) split.push( ...(exact.has( c ) ? [c] : SurfaceIntersect.splitAt( c, crossings, step )) );
            out.length = 0;
            out.push( ...split );
        }
        // a branch that does not get anywhere (where the surfaces touch, tracing stops at once) is no branch, unless it
        // is a side of one face lying on the other, found exactly (a stretch of a box's edge shorter than half a step
        // between a corner and the other box's side, #239); one along which the normals are parallel throughout is a
        // line of contact, not of crossing
        const tangent : Array<IntersectionCurve> = [];
        for (let k = out.length - 1; k >= 0; k--) {
            const c = out[k];
            let reach = 0.0;
            for (const p of c.points) reach = Math.max( reach, Vec.dist( p, c.points[0] ) );
            if (!c.closed && reach < 0.5 * step && !exact.has( c ) && !boundary.has( c )) { out.splice( k, 1 ); continue; }
            let worst = 0.0;
            c.points.forEach( (_, i) => {
                const na = SurfaceIntersect.unitNormal( a, c.uvA[i] ), nb = SurfaceIntersect.unitNormal( b, c.uvB[i] );
                worst = Math.max( worst, Vec.norm( Vec.cross( na, nb ) ) );
            } );
            // (a small loop where two bumps barely cross reaches 1.4e-3, above TANGENT_SINE)
            const parallel = worst < SurfaceIntersect.TANGENT_SINE;
            if (parallel) { tangent.push( c ); out.splice( k, 1 ); }
        }
        return { curves : out, touching : touching, tangent : tangent };
    }

    // A marching method (Barnhill and Kersey 1990): from a point on both surfaces, step along the intersection's
    // tangent (the cross product of the two normals) and refine each step onto both surfaces, both ways, until the
    // branch closes on its start or leaves a domain. The step is halved where the refinement fails.
    public static trace( A : SurfaceDomain, B : SurfaceDomain, start : { point : Point, uvA : UV, uvB : UV }, step : number,
                         tol : number, maxPoints : number = 20000, fromSide : boolean = false ) : IntersectionCurve | null {
        const halves : Array<Array<{ point : Point, uvA : UV, uvB : UV }>> = [];
        let closed = false;
        for (const dir of [1, -1]) {
            const run = [start];
            let cur = start;
            // the way the last step went: where two branches cross at a point where the surfaces are tangent (two
            // equal cylinders whose axes meet, #240), the normals' cross product goes through zero and changes sign,
            // so taken as it is it would turn each step past that point back to the one before
            let heading : Point | null = null;
            while (run.length < maxPoints) {
                const pa = Eval.rationalSurfaceDerivatives( A.surface, cur.uvA[0], cur.uvA[1], 1 );
                const pb = Eval.rationalSurfaceDerivatives( B.surface, cur.uvB[0], cur.uvB[1], 1 );
                // (at a pole, a disc's centre, dS/du x dS/dv vanishes: the normal there is the limit from inside, so
                // that a branch through the centre carries on through it, #233)
                const normal = (S : SurfaceDomain, d : Array<Array<Point>>, uv : UV) => {
                    const n = Vec.cross( d[1][0], d[0][1] );
                    return Vec.norm( n ) > 1e-12 * Vec.norm( d[1][0] ) * Vec.norm( d[0][1] ) && Vec.norm( n ) > 0 ? n
                        : Vec.mul( Math.max( Vec.dot( d[1][0], d[1][0] ), Vec.dot( d[0][1], d[0][1] ) ), SurfaceIntersect.unitNormal( S.surface, uv ) );
                };
                const na = normal( A, pa, cur.uvA ), nb = normal( B, pb, cur.uvB ), t = Vec.cross( na, nb );
                if (Vec.norm( t ) < 1e-14) break; // the surfaces are tangent here: the branch cannot be followed
                // nor where their normals are parallel to within `TANGENT_SINE`: there the direction is rounding noise (a
                // line of contact), and keeping the heading would carry the trace along it (#240)
                if (heading != null && Vec.norm( t ) < SurfaceIntersect.TANGENT_SINE * Vec.norm( na ) * Vec.norm( nb )) break;
                let dirT = Vec.mul( dir / Vec.norm( t ), t );
                if (heading != null && Vec.dot( dirT, heading ) < 0) dirT = Vec.mul( -1, dirT );
                let next : { point : Point, uvA : UV, uvB : UV } | null = null;
                let h = step;
                for (let tries = 0; tries < 5 && next == null; tries++, h /= 2) {
                    let ga = Vec.add( cur.uvA, SurfaceIntersect.tangentStep( pa[1][0], pa[0][1], Vec.mul( h, dirT ) ) );
                    let gb = Vec.add( cur.uvB, SurfaceIntersect.tangentStep( pb[1][0], pb[0][1], Vec.mul( h, dirT ) ) );
                    // a step past a pole (a disc's centre, a cone's apex) leaves the parameter rectangle while the
                    // branch carries on across the surface: on the far side the angle is another one, found by
                    // projecting the point the step aims at
                    const ahead = Vec.add( cur.point, Vec.mul( h, dirT ) );
                    if (!SurfaceIntersect.within( A, ga ) && SurfaceIntersect.pastPole( A, ga )) ga = SurfaceIntersect.project( A.surface, ahead );
                    if (!SurfaceIntersect.within( B, gb ) && SurfaceIntersect.pastPole( B, gb )) gb = SurfaceIntersect.project( B.surface, ahead );
                    if (!SurfaceIntersect.within( A, ga ) || !SurfaceIntersect.within( B, gb )) {
                        // from a point on a side of a domain (`fromSide`), the first step, when it leaves a domain, is
                        // cut short where it reaches the side, so that a branch shorter than a step (a plate's corner
                        // cutting 0.9 mm off a box's face, #250) is traced all the same rather than given up at its
                        // first point. Other steps end the run as before, and `extendToEdges` puts its end on the side
                        // (cutting them too moved the ends of a helix's branches on its drum off the points their
                        // neighbours share, and a tee's branch off its point of tangency)
                        if (!fromSide || run.length > 1) break;
                        const s = Math.min( SurfaceIntersect.toSide( A, cur.uvA, ga ), SurfaceIntersect.toSide( B, cur.uvB, gb ) );
                        if (s * h <= tol) break;
                        h *= s;
                        ga = Vec.add( cur.uvA, Vec.mul( s, Vec.sub( ga, cur.uvA ) ) );
                        gb = Vec.add( cur.uvB, Vec.mul( s, Vec.sub( gb, cur.uvB ) ) );
                    }
                    let r = SurfaceIntersect.refine( A, B, ga, gb, tol );
                    // across a knot where a surface's parameterisation changes speed (a profile's line running into its
                    // arc, joined with G1 but not C1), a step in parameters taken from the derivatives on one side
                    // lands too far or too near on the other: scale the step that was actually made to the length
                    // wanted (a secant step) and refine again
                    const got = r == null ? 0 : Vec.dist( r.point, cur.point );
                    if (r != null && (got >= 2 * h || got <= 0.2 * h) && got > 0) {
                        const k = h / got;
                        const sa = SurfaceIntersect.toDomain( A, Vec.add( cur.uvA, Vec.mul( k, SurfaceIntersect.delta( A, cur.uvA, r.uvA ) ) ) );
                        const sb = SurfaceIntersect.toDomain( B, Vec.add( cur.uvB, Vec.mul( k, SurfaceIntersect.delta( B, cur.uvB, r.uvB ) ) ) );
                        r = SurfaceIntersect.refine( A, B, sa, sb, tol );
                    }
                    if (r != null && Vec.dist( r.point, cur.point ) > 0.2 * h && Vec.dist( r.point, cur.point ) < 2 * h
                        && Vec.dot( Vec.sub( r.point, cur.point ), dirT ) > 0) next = r;
                }
                if (next == null) break;
                if (run.length > 3 && Vec.dist( next.point, start.point ) < 0.75 * step) { closed = true; break; }
                heading = Vec.sub( next.point, cur.point );
                run.push( next ); cur = next;
            }
            halves.push( run );
            if (closed) break;
        }
        let pts = halves[0];
        if (!closed && halves.length > 1) pts = halves[1].slice( 1 ).reverse().concat( halves[0] );
        if (pts.length < 2) return null;
        return { points : pts.map( p => p.point ), uvA : pts.map( p => p.uvA ), uvB : pts.map( p => p.uvB ),
                 seamA : pts.map( () => 0 ), seamB : pts.map( () => 0 ), closed : closed };
    }

    // the fewest vertices a closed loop is given; smaller loops are traced again with a finer step
    public static MIN_LOOP_POINTS = 24;

    /**
     * The sine of the angle between two surfaces' normals below which they count as tangent. A point refined onto
     * both to the default tolerance (1e-9) has normals off by about sqrt(tol / radius): 2e-5 for a cylinder of
     * radius 3 on a plane. Below this sine, which side of one surface a step along the other lies on is not known.
     */
    public static readonly TANGENT_SINE = 1e-4;

    // Trace a closed loop again from its first vertex, with a step that gives it about 2 x MIN_LOOP_POINTS vertices.
    private static retrace( A : SurfaceDomain, B : SurfaceDomain, c : IntersectionCurve, tol : number ) : IntersectionCurve | null {
        let perimeter = 0.0;
        for (let i = 0; i < c.points.length; i++) perimeter += Vec.dist( c.points[i], c.points[(i + 1) % c.points.length] );
        if (perimeter <= 0) return null;
        const r = SurfaceIntersect.refine( A, B, c.uvA[0], c.uvB[0], tol );
        if (r == null) return null;
        const t = SurfaceIntersect.trace( A, B, r, perimeter / (2 * SurfaceIntersect.MIN_LOOP_POINTS), tol );
        return t != null && t.closed && t.points.length >= SurfaceIntersect.MIN_LOOP_POINTS / 2 ? t : null;
    }

    // Whether a point of the intersection lies on a branch already found: closer to one of its vertices than about
    // half the length of the branch's segments there (an exact point between two vertices is at most that far).
    // The point where A and B meet with parallel normals, near a critical point of their distance found at a distance
    // below the touch threshold. `SurfaceLoops` stops there, and may stop off the point: where two equal cylinders'
    // axes meet, the collinear-normal points form a line along which the distance grows only as the square of the way
    // from the point of tangency (z^2 / 6 for radius 3), so a first-order method lands 1e-6 off it. Here the signed
    // distance from A(u, v) to B, f(u, v) = (A - B(s, t)) . N_B at the foot (s, t) of A on B, is taken as a function on
    // A alone: where two branches cross, the point of tangency is a saddle of f at value 0, a non-degenerate critical
    // point, which Newton's method on grad f = (A_u . N_B, A_v . N_B) finds quadratically. Its Hessian is
    // A_jk . N_B + A_j . dN_B/dk, the foot's motion (s_k, t_k) from differentiating the foot conditions
    // (A - B) . B_s = (A - B) . B_t = 0 (do Carmo, Differential Geometry of Curves and Surfaces, 1976, sec. 3-2, for
    // the derivative of the normal). Null when it does not converge onto both surfaces to `tol` with normals parallel
    // to `TANGENT_SINE`.
    private static tangency( A : SurfaceDomain, B : SurfaceDomain, uvA0 : UV, uvB0 : UV, tol : number ) : CriticalPoint | null {
        let uvA : UV = [uvA0[0], uvA0[1]], uvB : UV = [uvB0[0], uvB0[1]];
        for (let it = 0; it < 30; it++) {
            const a = Eval.rationalSurfaceDerivatives( A.surface, uvA[0], uvA[1], 2 );
            const foot = SurfaceLoops.project( B, a[0][0], uvB );
            if (foot == null) return null;
            uvB = foot;
            const b = Eval.rationalSurfaceDerivatives( B.surface, uvB[0], uvB[1], 2 );
            const Bs = b[1][0], Bt = b[0][1], r = Vec.sub( a[0][0], b[0][0] );
            const n = Vec.cross( Bs, Bt ), len = Vec.norm( n );
            if (!(len > 0)) return null;
            const N = Vec.mul( 1 / len, n );
            const dN = (dn : Point) => Vec.mul( 1 / len, Vec.sub( dn, Vec.mul( Vec.dot( N, dn ), N ) ) );
            const Ns = dN( Vec.add( Vec.cross( b[2][0], Bt ), Vec.cross( Bs, b[1][1] ) ) ), Nt = dN( Vec.add( Vec.cross( b[1][1], Bt ), Vec.cross( Bs, b[0][2] ) ) );
            const M = [[Vec.dot( Bs, Bs ) - Vec.dot( r, b[2][0] ), Vec.dot( Bs, Bt ) - Vec.dot( r, b[1][1] )],
                       [Vec.dot( Bs, Bt ) - Vec.dot( r, b[1][1] ), Vec.dot( Bt, Bt ) - Vec.dot( r, b[0][2] )]];
            const Ad = [a[1][0], a[0][1]], Add = [[a[2][0], a[1][1]], [a[1][1], a[0][2]]];
            const dNk = Ad.map( Ak => {
                const sg = SurfaceIntersect.solve2( M, [Vec.dot( Ak, Bs ), Vec.dot( Ak, Bt )] );
                return sg == null ? null : Vec.add( Vec.mul( sg[0], Ns ), Vec.mul( sg[1], Nt ) );
            } );
            if (dNk[0] == null || dNk[1] == null) return null;
            const g = [Vec.dot( Ad[0], N ), Vec.dot( Ad[1], N )];
            const H = [0, 1].map( j => [0, 1].map( k => Vec.dot( Add[j][k], N ) + Vec.dot( Ad[j], dNk[k] as Point ) ) );
            const h01 = 0.5 * (H[0][1] + H[1][0]);
            const step = SurfaceIntersect.solve2( [[H[0][0], h01], [h01, H[1][1]]], g );
            if (step == null) return null;
            uvA = SurfaceIntersect.toDomain( A, [uvA[0] - step[0], uvA[1] - step[1]] );
            if (!SurfaceIntersect.within( A, uvA )) return null;
            if (Fdlibm.hypot( step[0], step[1] ) < 1e-14 * (1 + Fdlibm.hypot( uvA[0], uvA[1] ))) break;
        }
        const pa = Eval.rationalSurfacePoint( A.surface, uvA[0], uvA[1] );
        const foot = SurfaceLoops.project( B, pa, uvB );
        if (foot == null || !SurfaceIntersect.within( B, foot )) return null;
        const pb = Eval.rationalSurfacePoint( B.surface, foot[0], foot[1] );
        const sine = Vec.norm( Vec.cross( SurfaceIntersect.unitNormal( A.surface, uvA ), SurfaceIntersect.unitNormal( B.surface, foot ) ) );
        if (!(Vec.dist( pa, pb ) <= tol) || !(sine <= SurfaceIntersect.TANGENT_SINE)) return null;
        return { uvA : uvA, uvB : foot, pointA : pa, pointB : pb, distance : Vec.dist( pa, pb ) };
    }

    // The solution of a 2 by 2 system, by Cramer's rule; null when it is singular to 1e-14 of its entries.
    private static solve2( M : Array<Array<number>>, v : Array<number> ) : [number, number] | null {
        const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
        const size = Math.max( Math.abs( M[0][0] ), Math.abs( M[0][1] ), Math.abs( M[1][0] ), Math.abs( M[1][1] ) );
        if (!(Math.abs( det ) > 1e-14 * size * size)) return null;
        return [(v[0] * M[1][1] - v[1] * M[0][1]) / det, (M[0][0] * v[1] - M[1][0] * v[0]) / det];
    }

    // A branch cut at each of the points given that it passes through (within 0.6 of a segment, as `onCurve`): the
    // point is put in, exactly, and the branch ends there; a closed one becomes open arcs from point to point.
    private static splitAt( c : IntersectionCurve, at : Array<CriticalPoint>, step : number ) : Array<IntersectionCurve> {
        let pts = c.points.slice(), ua = c.uvA.slice(), ub = c.uvB.slice(), sa = c.seamA.slice(), sb = c.seamB.slice();
        const cuts : Array<number> = [];
        for (const x of at) {
            const n = pts.length, segs = c.closed ? n : n - 1;
            let best = -1, bestD = Infinity;
            for (let i = 0; i < segs; i++) {
                const p0 = pts[i], p1 = pts[(i + 1) % n], d = Vec.sub( p1, p0 ), dd = Vec.dot( d, d );
                const t = dd > 0 ? Math.min( 1, Math.max( 0, Vec.dot( Vec.sub( x.pointA, p0 ), d ) / dd ) ) : 0;
                const dist = Vec.dist( Vec.add( p0, Vec.mul( t, d ) ), x.pointA );
                if (dist < bestD && dist <= 0.6 * Math.sqrt( dd ) + 1e-9) { bestD = dist; best = i; }
            }
            if (best < 0) continue;
            // on a vertex (within a thousandth of a step): that vertex becomes the point; else the point goes in after `best`
            const near = [best, (best + 1) % n].find( k => Vec.dist( pts[k], x.pointA ) <= 1e-3 * step );
            const k = near != null ? near : best + 1;
            if (near == null) {
                pts.splice( k, 0, x.pointA ); ua.splice( k, 0, x.uvA ); ub.splice( k, 0, x.uvB ); sa.splice( k, 0, 0 ); sb.splice( k, 0, 0 );
                for (let j = 0; j < cuts.length; j++) if (cuts[j] >= k) cuts[j]++;
            }
            else { pts[k] = x.pointA; ua[k] = x.uvA; ub[k] = x.uvB; }
            if (!cuts.includes( k ) && (c.closed || (k > 0 && k < pts.length - 1))) cuts.push( k );
        }
        if (cuts.length == 0) return [c];
        cuts.sort( (p, q) => p - q );
        const n = pts.length;
        if (c.closed) {
            // start at the first cut, and end the last arc back on it
            const r = cuts[0], rot = <T>(xs : Array<T>) => xs.slice( r ).concat( xs.slice( 0, r + 1 ) );
            pts = rot( pts ); ua = rot( ua ); ub = rot( ub ); sa = rot( sa ); sb = rot( sb );
            for (let j = 0; j < cuts.length; j++) cuts[j] -= r;
            cuts.push( n );
        }
        else { cuts.unshift( 0 ); cuts.push( n - 1 ); }
        const out : Array<IntersectionCurve> = [];
        for (let j = 0; j + 1 < cuts.length; j++) {
            const i0 = cuts[j], i1 = cuts[j + 1];
            if (i1 - i0 < 1) continue;
            out.push( { points : pts.slice( i0, i1 + 1 ), uvA : ua.slice( i0, i1 + 1 ), uvB : ub.slice( i0, i1 + 1 ),
                seamA : sa.slice( i0, i1 + 1 ), seamB : sb.slice( i0, i1 + 1 ), closed : false } );
        }
        return out;
    }

    private static onCurve( c : IntersectionCurve, p : Point ) : boolean {
        const n = c.points.length;
        for (let i = 0; i < n; i++) {
            const a = c.points[i];
            const prev = i > 0 ? c.points[i - 1] : (c.closed ? c.points[n - 1] : null);
            const next = i + 1 < n ? c.points[i + 1] : (c.closed ? c.points[0] : null);
            let seg = 0.0;
            if (prev != null) seg = Math.max( seg, Vec.dist( prev, a ) );
            if (next != null) seg = Math.max( seg, Vec.dist( a, next ) );
            if (Vec.dist( a, p ) <= 0.6 * seg + 1e-9) return true;
        }
        return false;
    }

    // Whether a parameter pair is inside the domain (periodic directions always are).
    // Whether branches found from the meshes' intersection are broken up: an open one with an end inside both
    // domains (not on a side that is not a seam), or one whose points all lie on another.
    // The points where the sides of A's domain (not its seams, nor its poles) cross B: each found by subdividing the
    // side and B to their boxes (`Intersect.curveAndSurface`), kept only where the side's point is on B.
    private static sideCrossings( A : SurfaceDomain, B : SurfaceDomain, tol : number ) : Array<{ point : Point, uvA : UV, uvB : UV }> {
        const a = A.surface, d = SurfaceIntersect.domain( a ), periodic = A.periodic ?? [false, false];
        const box = SurfaceIntersect.box( a, 0 ), size = Math.max( Vec.dist( box.min, box.max ), 1e-12 );
        const out : Array<{ point : Point, uvA : UV, uvB : UV }> = [];
        for (let k = 0; k < 2; k++) {
            if (periodic[k]) continue;
            for (const value of [d[2 * k], d[2 * k + 1]]) {
                if (SurfaceIntersect.pole( a, k, value ) != null) continue;
                const iso = Make.surfaceIsocurve( a, value, k == 1 );
                for (const x of Intersect.curveAndSurface( iso, B.surface, SIDE_CROSSING * size )) {
                    const p = Eval.rationalCurvePoint( iso, x.u );
                    if (Vec.dist( p, Eval.rationalSurfacePoint( B.surface, x.uv[0], x.uv[1] ) ) > Math.max( tol, SIDE_CROSSING * size )) continue;
                    // a side that runs along B (an edge of a box on the face of another, the two boxes side by side)
                    // does not cross it: the runs of sides lying on the other surface are found exactly, below
                    // (`sidesOn`), and tracing from them would trace that run a second time
                    const d = Eval.rationalCurveDerivatives( iso, x.u, 1 )[1];
                    if (Math.abs( Vec.dot( d, SurfaceIntersect.unitNormal( B.surface, x.uv ) ) ) <= SurfaceIntersect.TANGENT_SINE * Vec.norm( d )) continue;
                    out.push( { point : p, uvA : k == 0 ? [value, x.u] : [x.u, value], uvB : [x.uv[0], x.uv[1]] } );
                }
            }
        }
        return out;
    }

    // Whether a parameter pair lies on a side of the domain that is not a seam.
    private static onSide( S : SurfaceDomain, uv : UV ) : boolean {
        const d = SurfaceIntersect.domain( S.surface ), p = S.periodic != null ? S.periodic : [false, false];
        for (let k = 0; k < 2; k++) {
            const w = d[2 * k + 1] - d[2 * k];
            if (!p[k] && (Math.abs( uv[k] - d[2 * k] ) < 1e-6 * w || Math.abs( uv[k] - d[2 * k + 1] ) < 1e-6 * w)) return true;
        }
        return false;
    }

    // Whether a point of a branch, given by its parameters on both surfaces, is on a side of either domain.
    private static endOnSide( A : SurfaceDomain, B : SurfaceDomain, uvA : UV, uvB : UV ) : boolean {
        return SurfaceIntersect.onSide( A, uvA ) || SurfaceIntersect.onSide( B, uvB );
    }

    private static broken( A : SurfaceDomain, B : SurfaceDomain, curves : Array<IntersectionCurve> ) : boolean {
        // (a branch ending at a pole, a disc's centre, does not end there: it passes through, #233)
        const onSide = (S : SurfaceDomain, uv : UV) => SurfaceIntersect.onEdge( S, uv );
        for (const c of curves) {
            // a branch that turns straight back on itself: the meshes' intersection chained a piece to its own
            // copy (a branch crossing a wall at a fold, where the meshes cross at a grazing angle); a transversal
            // branch has no such cusp
            if (SurfaceIntersect.doublesBack( c )) return true;
            if (c.closed) continue;
            for (const k of [0, c.points.length - 1]) if (!onSide( A, c.uvA[k] ) && !onSide( B, c.uvB[k] )) return true;
        }
        return curves.some( (c, i) => curves.some( (e, j) => j != i && c.points.length <= e.points.length && c.points.every( p => SurfaceIntersect.onCurve( e, p ) ) ) );
    }

    // Whether a polyline turns back by more than 150 degrees at one of its vertices.
    private static doublesBack( c : IntersectionCurve ) : boolean {
        const n = c.points.length, m = c.closed ? n : n - 2;
        for (let i = 0; i < m; i++) {
            const a = c.points[i], b = c.points[(i + 1) % n], d = c.points[(i + 2) % n];
            const u = Vec.sub( b, a ), v = Vec.sub( d, b );
            const lu = Vec.norm( u ), lv = Vec.norm( v );
            if (lu > 0 && lv > 0 && Vec.dot( u, v ) < -0.866 * lu * lv) return true;
        }
        return false;
    }

    // Whether a parameter pair outside the domain is beyond a side that is a pole (one point in space), and only such
    // sides
    private static pastPole( S : SurfaceDomain, uv : UV ) : boolean {
        const d = SurfaceIntersect.domain( S.surface );
        const p = S.periodic != null ? S.periodic : [false, false];
        let any = false;
        for (let k = 0; k < 2; k++) {
            if (p[k]) continue;
            const side = uv[k] < d[2 * k] - 1e-12 ? d[2 * k] : uv[k] > d[2 * k + 1] + 1e-12 ? d[2 * k + 1] : null;
            if (side == null) continue;
            if (SurfaceIntersect.pole( S.surface, k, side ) == null) return false;
            any = true;
        }
        return any;
    }

    // Whether a parameter pair lies on a side of the domain that is a curve: not a seam, nor a pole (where a branch
    // passes through, a disc's centre)
    private static onEdge( S : SurfaceDomain, uv : UV ) : boolean {
        const d = SurfaceIntersect.domain( S.surface ), p = S.periodic != null ? S.periodic : [false, false];
        for (let k = 0; k < 2; k++) {
            const w = d[2 * k + 1] - d[2 * k];
            if (p[k]) continue;
            for (const v of [d[2 * k], d[2 * k + 1]]) if (Math.abs( uv[k] - v ) < 1e-6 * w && SurfaceIntersect.pole( S.surface, k, v ) == null) return true;
        }
        return false;
    }

    // The fraction, in [0, 1], of the step in parameters from `from` (inside the domain) to `to` that stays inside
    // the domain: the step is linear in the parameters, so each side it crosses cuts it at a fraction found exactly.
    private static toSide( S : SurfaceDomain, from : UV, to : UV ) : number {
        const d = SurfaceIntersect.domain( S.surface );
        const p = S.periodic != null ? S.periodic : [false, false];
        let s = 1.0;
        for (let k = 0; k < 2; k++) {
            if (p[k]) continue;
            const lo = d[2 * k], hi = d[2 * k + 1], du = to[k] - from[k];
            if (to[k] > hi) s = Math.min( s, Math.max( 0, (hi - from[k]) / du ) );
            if (to[k] < lo) s = Math.min( s, Math.max( 0, (lo - from[k]) / du ) );
        }
        return s;
    }

    private static within( S : SurfaceDomain, uv : UV ) : boolean {
        const d = SurfaceIntersect.domain( S.surface );
        const p = S.periodic != null ? S.periodic : [false, false];
        for (let k = 0; k < 2; k++) if (!p[k] && (uv[k] < d[2 * k] - 1e-12 || uv[k] > d[2 * k + 1] + 1e-12)) return false;
        return true;
    }

    // The runs of the sides of A's domain that lie on B (not where the surfaces coincide), each as a branch with A's
    // parameters exactly on the side: a whole side (a tube ending on a plane) or a stretch of one (a plate's edge on
    // a disc it overlaps, ending where the disc does). Sampled at the step; a run's ends are found by bisection.
    public static sidesOn( A : SurfaceDomain, B : SurfaceDomain, step : number, eps : number ) : Array<{ c : IntersectionCurve, side : { axis : number, value : number }, edge : boolean }> {
        const a = A.surface, b = B.surface, d = SurfaceIntersect.domain( a );
        const box = SurfaceIntersect.box( b, eps );
        let seed : UV | undefined = undefined;
        const onB = (p : Point) : UV | null => {
            if (p.some( (c, k) => c < box.min[k] || c > box.max[k] )) return null;
            if (offSlab( b, p, eps )) { seed = undefined; return null; } // off B, without projecting (#706)
            let uv = SurfaceIntersect.project( b, p, 12, seed );
            if (seed != null && Vec.dist( Eval.rationalSurfacePoint( b, uv[0], uv[1] ), p ) >= eps) uv = SurfaceIntersect.project( b, p );
            const ok = Vec.dist( Eval.rationalSurfacePoint( b, uv[0], uv[1] ), p ) < eps;
            seed = ok ? uv : undefined;
            return ok ? uv : null;
        };
        const normal = (s : NurbsSurfaceData, uv : UV) => {
            const x = Eval.rationalSurfaceDerivatives( s, uv[0], uv[1], 1 );
            return Vec.normalized( Vec.cross( x[1][0], x[0][1] ) );
        };
        const out : Array<{ c : IntersectionCurve, side : { axis : number, value : number }, edge : boolean }> = [];
        for (let axis = 0; axis < 2; axis++) {
            if (A.periodic != null && A.periodic[axis]) continue; // a seam is inside the face
            const other = 1 - axis, closed = A.periodic != null && A.periodic[other];
            const lo = d[2 * other], hi = d[2 * other + 1];
            for (const value of [d[2 * axis], d[2 * axis + 1]]) {
                const at = (t : number) : UV => axis == 0 ? [value, t] : [t, value];
                const P = (t : number) => { const uv = at( t < lo ? t + (hi - lo) : t ); return Eval.rationalSurfacePoint( a, uv[0], uv[1] ); };
                // quick rejection: the side's samples all outside B's box
                let len = 0, prev : Point | null = null, inBox = false;
                for (let k = 0; k <= 64; k++) {
                    const p = P( lo + (hi - lo) * k / 64 );
                    if (prev != null) len += Vec.dist( p, prev );
                    if (p.every( (c, x) => c >= box.min[x] && c <= box.max[x] )) inBox = true;
                    prev = p;
                }
                if (!inBox) continue;
                const n = Math.max( 16, Math.ceil( len / step ) );
                seed = undefined;
                const ts = Array.from( { length : n + 1 }, (_, k) => lo + (hi - lo) * k / n );
                const on = ts.map( t => onB( P( t ) ) );
                // the runs of consecutive samples on B (on a closed side, a run may wrap round)
                const runs : Array<[number, number]> = [];
                for (let k = 0; k <= n; k++) {
                    if (on[k] == null) continue;
                    if (runs.length > 0 && runs[runs.length - 1][1] == k - 1) runs[runs.length - 1][1] = k; else runs.push( [k, k] );
                }
                if (runs.length == 0) continue;
                const whole = runs.length == 1 && runs[0][0] == 0 && runs[0][1] == n;
                if (closed && !whole && runs.length > 1 && runs[0][0] == 0 && runs[runs.length - 1][1] == n) {
                    const last = runs.pop() as [number, number];
                    runs[0] = [last[0] - n, runs[0][1]]; // indices below 0 wrap
                }
                for (const run of runs) {
                    // a single sample inside the side: a crossing, which the meshes find. At an end of the side, a
                    // stretch from that end shorter than a sample's spacing (a corner of B just inside A's face, both
                    // flat on one plane: two turned boxes standing on it, #239), which the meshes cannot see, the edge
                    // lying in the face; its end is found below, and a stretch of no length is a crossing after all
                    const atEnd = !closed && (run[0] == 0 || run[1] == n);
                    if (run[1] - run[0] < 1 && !atEnd) continue;
                    // (and only where the faces cross at that end: a disc touching a cylinder at its centre leaves its
                    // sides within eps of the cylinder a short way from the centre, the normals parallel there)
                    if (run[1] - run[0] < 1) {
                        const uvE = at( run[0] == 0 ? lo : hi ), q = onB( Eval.rationalSurfacePoint( a, uvE[0], uvE[1] ) );
                        if (q == null || Vec.norm( Vec.cross( SurfaceIntersect.unitNormal( a, uvE ), SurfaceIntersect.unitNormal( b, q ) ) ) < SurfaceIntersect.TANGENT_SINE) continue;
                    }
                    const tOf = (k : number) => k < 0 ? ts[k + n] - (hi - lo) : ts[k];
                    // where the surfaces coincide next to the run, it is not an edge of their intersection
                    const tm = tOf( Math.round( 0.5 * (run[0] + run[1]) ) ), inner = at( tm );
                    inner[axis] = value + (axis == 0 ? (d[1] - d[0]) : (d[3] - d[2])) * (value == d[2 * axis] ? 0.01 : -0.01);
                    seed = undefined;
                    const qi = onB( Eval.rationalSurfacePoint( a, inner[0], inner[1] ) );
                    if (qi != null && Math.abs( Vec.dot( normal( a, inner ), normal( b, qi ) ) ) > 1 - 1e-6) continue;
                    // the run's ends, between the last sample on B and the first off it
                    const edge = (inT : number, outT : number) => {
                        for (let it = 0; it < 40; it++) { const m = 0.5 * (inT + outT); seed = undefined; if (onB( P( m ) ) != null) inT = m; else outT = m; }
                        return inT;
                    };
                    const isWhole = whole && !closed;
                    const t0 = closed && whole ? lo : isWhole ? lo : (run[0] == 0 && !closed ? lo : edge( tOf( run[0] ), tOf( run[0] - 1 ) ));
                    const t1 = closed && whole ? hi : isWhole ? hi : (run[1] == n && !closed ? hi : edge( tOf( run[1] ), tOf( run[1] + 1 ) ));
                    if (run[1] - run[0] < 1 && Vec.dist( P( t0 ), P( t1 ) ) <= eps) continue;
                    const m = Math.max( 2, Math.ceil( Math.abs( t1 - t0 ) / (hi - lo) * n ) );
                    const loop = closed && whole;
                    const pts : Array<Point> = [], ua : Array<UV> = [], ub : Array<UV> = [];
                    let ok = true;
                    seed = undefined;
                    for (let k = 0; k < (loop ? m : m + 1); k++) {
                        let t = t0 + (t1 - t0) * k / m;
                        if (t < lo) t += hi - lo;
                        const uv = at( t ), p = Eval.rationalSurfacePoint( a, uv[0], uv[1] ), q = onB( p );
                        if (q == null) { ok = false; break; }
                        pts.push( p ); ua.push( uv ); ub.push( q );
                    }
                    if (!ok || pts.length < 2) continue;
                    // a side of no length (a disc's centre, a pole) lying on B is a point where they meet, not a branch
                    if (pts.every( p => Vec.dist( p, pts[0] ) <= eps )) continue;
                    // along a side of B too, the faces meet edge to edge (two tubes end to end): not a crossing
                    const db = SurfaceIntersect.domain( b ), pb = B.periodic != null ? B.periodic : [false, false];
                    const edgeOfB = [0, 1].some( x => !pb[x] && [db[2 * x], db[2 * x + 1]].some( v => ub.every( q => Math.abs( q[x] - v ) < 1e-6 * (db[2 * x + 1] - db[2 * x]) ) ) );
                    // edge to edge over the whole of both sides (a tube ending on a copy's cap): no branch, and what the
                    // meshes found there is dropped; over a stretch of either (a box flush with a wider one's edge),
                    // the meshes' pieces stay: they cut the longer side where the shorter one ends
                    if (edgeOfB) {
                        const bWhole = loop || [0, 1].some( x => {
                            const w = db[2 * (1 - x) + 1] - db[2 * (1 - x)], t = ub.map( q => q[1 - x] );
                            return Math.max( ...t ) - Math.min( ...t ) > (1 - 1e-6) * w;
                        } );
                        if (!(whole && bWhole)) continue;
                    }
                    out.push( { c : { points : pts, uvA : ua, uvB : ub, seamA : pts.map( _ => 0 ), seamB : pts.map( _ => 0 ), closed : loop },
                                side : { axis : axis, value : value }, edge : edgeOfB } );
                }
            }
        }
        return out;
    }

    // Whether two surfaces coincide over an area: a 2 by 2 block of neighbouring samples of A, and its centre, all on
    // B with their normals parallel (a line of contact, where two surfaces touch, holds no such block).
    public static coincide( a : NurbsSurfaceData, b : NurbsSurfaceData, eps : number ) : boolean {
        const n = 8, d = SurfaceIntersect.domain( a ), box = SurfaceIntersect.box( b, eps );
        const at = (i : number, j : number) : UV => [d[0] + (d[1] - d[0]) * i / n, d[2] + (d[3] - d[2]) * j / n];
        const memo = new Map<number, boolean>();
        const on = (uv : UV) : boolean => {
            const p = Eval.rationalSurfacePoint( a, uv[0], uv[1] );
            if (p.some( (c, k) => c < box.min[k] || c > box.max[k] )) return false;
            const q = SurfaceIntersect.project( b, p );
            if (Vec.dist( Eval.rationalSurfacePoint( b, q[0], q[1] ), p ) > eps) return false;
            const na = Eval.rationalSurfaceDerivatives( a, uv[0], uv[1], 1 ), nb = Eval.rationalSurfaceDerivatives( b, q[0], q[1], 1 );
            const x = Vec.cross( na[1][0], na[0][1] ), y = Vec.cross( nb[1][0], nb[0][1] );
            const lx = Vec.norm( x ), ly = Vec.norm( y );
            return lx > 0 && ly > 0 && Math.abs( Vec.dot( x, y ) ) > (1 - 1e-9) * lx * ly;
        };
        const node = (i : number, j : number) => {
            const k = i * (n + 1) + j;
            let r = memo.get( k );
            if (r == null) { r = on( at( i, j ) ); memo.set( k, r ); }
            return r;
        };
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
            if (!node( i, j ) || !node( i + 1, j ) || !node( i, j + 1 ) || !node( i + 1, j + 1 )) continue;
            if (on( at( i + 0.5, j + 0.5 ) )) return true;
        }
        return false;
    }

    // a surface's bounding box (of its control points, which hold it), grown by eps
    private static box( s : NurbsSurfaceData, eps : number ) : { min : Point, max : Point } {
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (const row of s.controlPoints) for (const h of row) {
            const w = h[3];
            for (let k = 0; k < 3; k++) { const c = h[k] / w; min[k] = Math.min( min[k], c - eps ); max[k] = Math.max( max[k], c + eps ); }
        }
        return { min : min, max : max };
    }

    // The parameters of the point of a surface nearest to p: the nearest of a grid of samples, then Newton steps on
    // the distance, clamped to the domain (a point beyond the surface's side ends on that side). Cheap enough to call
    // per point, unlike a closest point that tessellates.
    public static project( s : NurbsSurfaceData, p : Point, grid : number = 12, seed? : UV ) : UV {
        const d = SurfaceIntersect.domain( s );
        // a parameter in which the surface closes on itself (a cylinder's or a disc's angle) wraps round, rather than
        // stopping at the end of the domain: a point just short of the seam is reached from the grid node at its
        // start by stepping backwards
        const closed = SurfaceIntersect.closedness( s );
        const fit = ( x : number, lo : number, hi : number, wrap : boolean ) =>
            wrap ? lo + (((x - lo) % (hi - lo)) + (hi - lo)) % (hi - lo) : Math.min( hi, Math.max( lo, x ) );
        let best : UV = seed != null ? [seed[0], seed[1]] : [d[0], d[2]], bd = seed != null ? -1 : Infinity;
        if (seed == null) for (let i = 0; i <= grid; i++) for (let j = 0; j <= grid; j++) {
            const uv : UV = [d[0] + (d[1] - d[0]) * i / grid, d[2] + (d[3] - d[2]) * j / grid];
            const x = Vec.distSquared( Eval.rationalSurfacePoint( s, uv[0], uv[1] ), p );
            if (x < bd) { bd = x; best = uv; }
        }
        const solve = (start : UV) : UV => {
        let uv = start;
        for (let it = 0; it < 30; it++) {
            const e = Eval.rationalSurfaceDerivatives( s, uv[0], uv[1], 2 );
            const r = Vec.sub( e[0][0], p ), su = e[1][0], sv = e[0][1];
            const f = Vec.dot( r, su ), g = Vec.dot( r, sv );
            const a = Vec.dot( su, su ) + Vec.dot( r, e[2][0] ), b = Vec.dot( su, sv ) + Vec.dot( r, e[1][1] ), c = Vec.dot( sv, sv ) + Vec.dot( r, e[0][2] );
            const det = a * c - b * b;
            if (Math.abs( det ) < 1e-300) break;
            const du = (c * f - b * g) / det, dv = (a * g - b * f) / det;
            const next : UV = [fit( uv[0] - du, d[0], d[1], closed[0] ), fit( uv[1] - dv, d[2], d[3], closed[1] )];
            const moved = Math.min( Math.abs( next[0] - uv[0] ), closed[0] ? Math.abs( Math.abs( next[0] - uv[0] ) - (d[1] - d[0]) ) : Infinity )
                + Math.min( Math.abs( next[1] - uv[1] ), closed[1] ? Math.abs( Math.abs( next[1] - uv[1] ) - (d[3] - d[2]) ) : Infinity );
            uv = next;
            if (moved < 1e-15 * (d[1] - d[0] + d[3] - d[2])) break;
        }
        return uv;
        };
        let uv = solve( best );
        // at a pole (a side of the domain that is one point: a disc's centre, a cone's apex) the parameter along
        // the side has no direction, the step is singular and stays there, however far the point is: start again
        // just off the pole, round it, and keep the nearest (a cap's diameter through its centre, #166)
        const e = Eval.rationalSurfaceDerivatives( s, uv[0], uv[1], 1 );
        const lu = Vec.norm( e[1][0] ), lv = Vec.norm( e[0][1] );
        if (lu < 1e-9 * lv || lv < 1e-9 * lu) {
            const a = lu < lv ? 0 : 1, o = 1 - a, lo = d[2 * o], hi = d[2 * o + 1];
            const inward = uv[o] - lo < hi - uv[o] ? 1 : -1;
            // (only a point well away from the pole moves: one at it, or nearly so, keeps its parameters, which the
            // branch through it chose)
            const box = SurfaceIntersect.box( s, 0 ), size = Vec.dist( box.min, box.max );
            const d0 = Vec.dist( Eval.rationalSurfacePoint( s, uv[0], uv[1] ), p );
            let bestD = 0.5 * d0;
            for (let k = 0; k < grid && d0 > 1e-9 * size; k++) {
                const start : UV = [0, 0];
                start[a] = d[2 * a] + (d[2 * a + 1] - d[2 * a]) * (k + 0.5) / grid;
                start[o] = uv[o] + inward * 0.01 * (hi - lo);
                const q = solve( start ), dq = Vec.dist( Eval.rationalSurfacePoint( s, q[0], q[1] ), p );
                if (dq < bestD) { bestD = dq; uv = q; }
            }
        }
        return uv;
    }

    // Whether a surface closes on itself in u and in v: its two ends in that parameter coincide (to 1e-9 of its
    // size) all along. Cached per surface.
    private static closedCache = new WeakMap<NurbsSurfaceData, [boolean, boolean]>();
    public static closedness( s : NurbsSurfaceData ) : [boolean, boolean] {
        const known = SurfaceIntersect.closedCache.get( s );
        if (known != null) return known;
        const d = SurfaceIntersect.domain( s );
        const box = SurfaceIntersect.box( s, 0 );
        const size = Vec.dist( box.min, box.max );
        const same = ( a : (t : number) => Point, b : (t : number) => Point ) => {
            for (let k = 0; k <= 8; k++) if (Vec.dist( a( k / 8 ), b( k / 8 ) ) > 1e-9 * size) return false;
            return true;
        };
        const S = (u : number, v : number) => Eval.rationalSurfacePoint( s, u, v );
        const r : [boolean, boolean] = [
            same( t => S( d[0], d[2] + t * (d[3] - d[2]) ), t => S( d[1], d[2] + t * (d[3] - d[2]) ) ),
            same( t => S( d[0] + t * (d[1] - d[0]), d[2] ), t => S( d[0] + t * (d[1] - d[0]), d[3] ) ),
        ];
        SurfaceIntersect.closedCache.set( s, r );
        return r;
    }

    // (at a degenerate point, a disc's centre or a cone's apex, dS/du x dS/dv vanishes and its direction is rounding
    // noise; the normal there is the limit from inside the domain, #232)
    private static unitNormal( s : NurbsSurfaceData, uv : UV ) : Point {
        return Offset.surfaceUnitNormal( s, uv[0], uv[1] );
    }

    // a branch with its surfaces swapped
    private static swap( c : IntersectionCurve ) : IntersectionCurve {
        return { points : c.points, uvA : c.uvB, uvB : c.uvA, seamA : c.seamB, seamB : c.seamA, closed : c.closed };
    }

    // Refine an estimate onto both surfaces. Periodic parameters are wrapped into the domain, others clamped.
    // Returns null when the iteration does not converge.
    public static refine( A : SurfaceDomain, B : SurfaceDomain, uvA : UV, uvB : UV, tol : number ) : { point : Point, uvA : UV, uvB : UV } | null {
        const a = A.surface, b = B.surface;
        uvA = SurfaceIntersect.toDomain( A, uvA ); uvB = SurfaceIntersect.toDomain( B, uvB );
        for (let it = 0; it < 30; it++) {
            const pds = Eval.rationalSurfaceDerivatives( a, uvA[0], uvA[1], 1 );
            const qds = Eval.rationalSurfaceDerivatives( b, uvB[0], uvB[1], 1 );
            const p = pds[0][0], pu = pds[1][0], pv = pds[0][1];
            const q = qds[0][0], qu = qds[1][0], qv = qds[0][1];
            if (Vec.dist( p, q ) < tol) return { point : Vec.lerp( 0.5, p, q ), uvA : uvA, uvB : uvB };
            const pn = Vec.normalized( Vec.cross( pu, pv ) );
            const qn = Vec.normalized( Vec.cross( qu, qv ) );
            let fn = Vec.cross( pn, qn );
            if (Vec.norm( fn ) < 1e-12) return null; // tangent surfaces
            fn = Vec.normalized( fn );
            const x = Intersect.threePlanes( pn, Vec.dot( pn, p ), qn, Vec.dot( qn, q ), fn, Vec.dot( fn, Vec.lerp( 0.5, p, q ) ) );
            if (x == null) return null;
            uvA = SurfaceIntersect.toDomain( A, Vec.add( uvA, SurfaceIntersect.tangentStep( pu, pv, Vec.sub( x, p ) ) ) );
            uvB = SurfaceIntersect.toDomain( B, Vec.add( uvB, SurfaceIntersect.tangentStep( qu, qv, Vec.sub( x, q ) ) ) );
        }
        return null;
    }

    // The parameter step from uv to w, the short way round a periodic direction.
    private static delta( S : SurfaceDomain, uv : UV, w : UV ) : UV {
        const d = SurfaceIntersect.domain( S.surface ), p = S.periodic != null ? S.periodic : [false, false];
        const out : UV = [w[0] - uv[0], w[1] - uv[1]];
        for (let k = 0; k < 2; k++) {
            if (!p[k]) continue;
            const per = d[2 * k + 1] - d[2 * k];
            if (out[k] > per / 2) out[k] -= per; else if (out[k] < -per / 2) out[k] += per;
        }
        return out;
    }

    // Least-squares parameter step [du, dv] with du * Su + dv * Sv = d
    private static tangentStep( su : Point, sv : Point, d : Point ) : UV {
        const a = Vec.dot( su, su ), b = Vec.dot( su, sv ), c = Vec.dot( sv, sv );
        const r0 = Vec.dot( su, d ), r1 = Vec.dot( sv, d );
        const det = a * c - b * b;
        if (Math.abs( det ) < 1e-300) return [0, 0];
        return [(c * r0 - b * r1) / det, (a * r1 - b * r0) / det];
    }

    public static domain( s : NurbsSurfaceData ) : [number, number, number, number] {
        return [s.knotsU[0], s.knotsU[s.knotsU.length - 1], s.knotsV[0], s.knotsV[s.knotsV.length - 1]];
    }

    public static toDomain( S : SurfaceDomain, uv : UV ) : UV {
        const d = SurfaceIntersect.domain( S.surface );
        const p = S.periodic != null ? S.periodic : [false, false];
        const out : UV = [uv[0], uv[1]];
        for (let k = 0; k < 2; k++) {
            const lo = d[2 * k], hi = d[2 * k + 1], per = hi - lo;
            if (p[k]) { out[k] = lo + ((((out[k] - lo) % per) + per) % per); }
            else out[k] = Math.min( Math.max( out[k], lo ), hi );
        }
        return out;
    }

    // The point between two parameters, taking the short way around periodic directions.
    public static lerpUV( S : SurfaceDomain, t : number, a : UV, b : UV ) : UV {
        const d = SurfaceIntersect.domain( S.surface );
        const p = S.periodic != null ? S.periodic : [false, false];
        const bb : UV = [b[0], b[1]];
        for (let k = 0; k < 2; k++) {
            if (!p[k]) continue;
            const per = d[2 * k + 1] - d[2 * k];
            if (bb[k] - a[k] > per / 2) bb[k] -= per;
            else if (a[k] - bb[k] > per / 2) bb[k] += per;
        }
        return SurfaceIntersect.toDomain( S, [a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t] );
    }

    // An open branch leaves through an edge of one of the two faces. Put an exact vertex where it crosses that edge
    // (isocurve/surface Newton from the branch's last vertex), so the faces on both sides of the edge share it.
    // `reach` bounds how far the edge may be from the last vertex. The vertex is ahead of the end, where the branch
    // runs on: on a branch shorter than about two steps, the side it started from can be nearer the other end than the
    // side it runs out at, and an end put there would fold the branch back onto itself (a slot's rounded end crossing
    // a window's corner, 0.8 mm of branch traced in one step of 0.9 mm, came back to its start, and the copy cut the
    // slot's face a second time, #284). A crossing within a fiftieth of `reach`, which moves the end in place, is taken
    // whichever side it lies on.
    public static extendToEdges( A : SurfaceDomain, B : SurfaceDomain, c : IntersectionCurve, reach : number, tol : number ) : IntersectionCurve {
        const end = (k : number) => {
            const p = c.points[k];
            // the way the branch runs out at this end (none for a branch of one point)
            const slot = <T>( a : readonly T[], i : number ) : T | undefined => a[i];
            const here = slot( c.points, k ), q = slot( c.points, k == 0 ? 1 : c.points.length - 2 );
            const out = here != null && q != null && c.points.length > 1 ? Vec.sub( here, q ) : null;
            // whether the branch runs across the side of S (`axis` 0: u = value) at this end rather than along it: the
            // point before the end is off the side, by more than `tol` (a branch that is the side itself, where the side
            // lies on the other face, ends where the side does)
            const across = (S : NurbsSurfaceData, axis : number, value : number, uv : Array<UV>) : boolean => {
                const w = slot( uv, k == 0 ? 1 : c.points.length - 2 ), x = q;
                const wu = w != null ? slot( w, 0 ) : undefined, wv = w != null ? slot( w, 1 ) : undefined;
                if (wu == null || wv == null || x == null) return false;
                return Vec.dist( axis == 0 ? Eval.rationalSurfacePoint( S, value, wv ) : Eval.rationalSurfacePoint( S, wu, value ), x ) > tol;
            };
            let best : { point : Point, uvA : UV, uvB : UV, d : number } | null = null;
            for (let side = 0; side < 2; side++) {
                const S = side == 0 ? A : B, O = side == 0 ? B : A;
                const uvO = side == 0 ? c.uvB[k] : c.uvA[k];
                const per = S.periodic != null ? S.periodic : [false, false];
                const d = SurfaceIntersect.domain( S.surface );
                for (let a = 0; a < 2; a++) {
                    if (per[a]) continue;
                    for (let e = 0; e < 2; e++) {
                        const value = d[2 * a + e];
                        // a side that is one point (a disc's centre, a cone's apex) has no direction to step along:
                        // the branch ends there when the point is on the other face (a cap's edge through the pole of
                        // a cone's flat tip, #163), keeping its own parameter along the side
                        const pole = SurfaceIntersect.pole( S.surface, a, value );
                        // a side that lies on the other face, where the two faces touch along it, is a crossing at every
                        // point, and Newton's system along it is singular (to rounding, on most surfaces, where it can
                        // "converge" anywhere along the side). Decided by the geometry first, for a branch that runs
                        // across the side: its crossings are where the faces stop touching along it and the side's
                        // ends, where it stops lying on the other face (`leavesSide`; a groove's side face along a cone
                        // placed at its end, #446). A branch along the side itself keeps Newton's answer.
                        // (the end's parameter along the side)
                        const own = slot( side == 0 ? c.uvA : c.uvB, k ), t0 = own != null ? slot( own, 1 - a ) : undefined;
                        if (t0 == null) continue;
                        const lying = pole == null && across( S.surface, a, value, side == 0 ? c.uvA : c.uvB )
                            ? SurfaceIntersect.leavesSide( S.surface, a == 0, value, t0, O.surface, uvO, tol ) : null;
                        const one = lying != null ? null : pole != null ? SurfaceIntersect.onPole( O.surface, pole, uvO, t0, reach )
                            : SurfaceIntersect.isocurveSurface( S.surface, a == 0, value, t0, O.surface, uvO, tol );
                        for (const r of lying ?? (one != null ? [one] : [])) {
                            const dist = Vec.dist( r.point, p );
                            if (dist > reach || (best != null && dist >= best.d)) continue;
                            if (dist >= reach * 0.02 && out != null && here != null && Vec.dot( Vec.sub( r.point, here ), out ) < 0) continue; // behind the end
                            const onS : UV = a == 0 ? [value, r.t] : [r.t, value];
                            const onO = SurfaceIntersect.toDomain( O, r.uvB );
                            const od = SurfaceIntersect.domain( O.surface );
                            const op = O.periodic != null ? O.periodic : [false, false];
                            const off = [0, 1].some( q => !op[q] && (r.uvB[q] < od[2 * q] - 1e-9 || r.uvB[q] > od[2 * q + 1] + 1e-9) );
                            if (off) continue; // the crossing is off the other face
                            best = { point : r.point, uvA : side == 0 ? onS : onO, uvB : side == 0 ? onO : onS, d : dist };
                        }
                    }
                }
            }
            return best;
        };
        const pts = c.points.slice(), ua = c.uvA.slice(), ub = c.uvB.slice();
        const first = end( 0 ), last = end( c.points.length - 1 );
        if (first != null) {
            if (first.d < reach * 0.02) { pts[0] = first.point; ua[0] = first.uvA; ub[0] = first.uvB; }
            else { pts.unshift( first.point ); ua.unshift( first.uvA ); ub.unshift( first.uvB ); }
        }
        if (last != null) {
            const n = pts.length - 1;
            if (last.d < reach * 0.02) { pts[n] = last.point; ua[n] = last.uvA; ub[n] = last.uvB; }
            else { pts.push( last.point ); ua.push( last.uvA ); ub.push( last.uvB ); }
        }
        return { points : pts, uvA : ua, uvB : ub, seamA : pts.map( _ => 0 ), seamB : pts.map( _ => 0 ), closed : false };
    }

    // Where a branch that runs across a side of surface a, which lies on surface b, meets that side. Along such a side
    // the two surfaces meet, so its points are all crossings and `isocurveSurface` has nothing to converge to (its
    // system is singular). Next to the side, at distance w across it, a moves off b by w g(t) to first order, where
    // g(t) = (da/dw) . n_b is the component of a's derivative across the side along b's normal (both unit): a crosses
    // b next to the side where g changes sign, and the branch meets the side there, where the two surfaces are
    // tangent; the side itself, from there on, is the intersection that the branch along it traces. The root is found
    // by bisection on a bracket of g, read from samples along the side outward from `t0` (the end's parameter along
    // it), as far as the side stays on b within `tol` and within `SIDE_SAMPLES` samples: g is continuous, so bisection
    // converges whatever its slope, and needs no derivative of b's normal. The groove's side face, whose start edge is
    // a generator of the cone placed at the groove's start: the branch across the side face, inside the cone, meets
    // the start edge where the face leaves the cone (#446).
    // Where g keeps its sign along the whole side, the side's ends on b are the crossings instead: the side stops
    // lying on b there, a vertex of the intersection (the caller keeps the nearest one ahead of the branch). Where the
    // side leaves b before its end and g keeps its sign, there is no crossing (an empty list, and no Newton).
    // Null where the side does not lie on b at `t0` and at a sample next to it (a side that only crosses b at `t0`,
    // where the branch's end was refined onto it, is Newton's case); otherwise the crossings found.
    // Null too where g is within rounding at t0 and at the samples next to it: in practice coplanar faces, where no
    // branch runs across the side (curved faces tangent along it carry a larger projection error than this). Limits: two sign changes within one sample are not seen, and faces tangent along part of
    // the side beyond the samples next to t0 give a root wherever rounding puts a sign change there.
    public static leavesSide( a : NurbsSurfaceData, fixU : boolean, value : number, t0 : number, b : NurbsSurfaceData, uvB0 : UV, tol : number )
        : Array<{ t : number, uvB : UV, point : Point }> | null {
        const slot = <T>( x : readonly T[], i : number ) : T | undefined => x[i];
        const d = SurfaceIntersect.domain( a );
        const lo = slot( d, fixU ? 2 : 0 ), hi = slot( d, fixU ? 3 : 1 );
        if (lo == null || hi == null) return null;
        // the side's point at t, its parameters on b and g there; null where it is off b, or where b's normal or a's
        // way across the side is undefined (a pole)
        const at = (t : number, seed : UV) : { t : number, uvB : UV, point : Point, g : number } | null => {
            const D = fixU ? Eval.rationalSurfaceDerivatives( a, value, t, 1 ) : Eval.rationalSurfaceDerivatives( a, t, value, 1 );
            const row0 = slot( D, 0 ), p = row0 != null ? slot( row0, 0 ) : undefined;
            const across = fixU ? slot( slot( D, 1 ) ?? [], 0 ) : row0 != null ? slot( row0, 1 ) : undefined;
            if (p == null || across == null) return null;
            const uv = SurfaceIntersect.project( b, p, 12, seed ), s = slot( uv, 0 ), r = slot( uv, 1 );
            if (s == null || r == null || Vec.dist( Eval.rationalSurfacePoint( b, s, r ), p ) > tol) return null;
            const n = Eval.rationalSurfaceNormal( b, s, r ), nn = Vec.norm( n ), an = Vec.norm( across );
            if (!(nn > 0) || !(an > 0)) return null;
            return { t : t, uvB : uv, point : p, g : Vec.dot( across, n ) / (nn * an) };
        };
        const start = at( Math.min( hi, Math.max( lo, t0 ) ), uvB0 );
        if (start == null) return null;
        const h = (hi - lo) / SurfaceIntersect.SIDE_SAMPLES;
        const step = (from : typeof start, dir : number, i : number) => {
            const t = Math.min( hi, Math.max( lo, start.t + dir * i * h ) );
            return t == from.t ? null : at( t, from.uvB );
        };
        // the side lies on b here, not only crosses it at t0
        const before = step( start, -1, 1 ), after = step( start, 1, 1 );
        if (before == null && after == null) return null;
        // and the faces are not tangent along it (two coplanar faces, a box's face on another's: g is nothing but
        // rounding at t0 and next to it), where no branch runs across the side: Newton's case, as for any other side
        const flat = (x : typeof start | null) => x == null || Math.abs( x.g ) <= SurfaceIntersect.ROUNDING_COSINE;
        if (flat( start ) && flat( before ) && flat( after )) return null;
        // outward from t0 each way, to the first change of sign, or to the end of the side where it still lies on b
        let root : { t : number, uvB : UV, point : Point } | null = null;
        const ends : Array<{ t : number, uvB : UV, point : Point }> = [];
        for (const dir of [-1, 1]) {
            let prev = start;
            for (let i = 1; i <= SurfaceIntersect.SIDE_SAMPLES + 1; i++) {
                const next = step( prev, dir, i );
                if (next == null) {
                    if (prev.t == (dir < 0 ? lo : hi)) ends.push( { t : prev.t, uvB : prev.uvB, point : prev.point } );
                    break;
                }
                if (next.g == 0 || (next.g > 0) != (prev.g > 0)) {
                    let x = prev, y = next;
                    for (let k = 0; k < SurfaceIntersect.BISECTIONS && x.g != 0 && y.g != 0; k++) {
                        const m = at( 0.5 * (x.t + y.t), x.uvB );
                        if (m == null) break;
                        if ((m.g > 0) == (x.g > 0)) x = m; else y = m;
                    }
                    const r = Math.abs( x.g ) <= Math.abs( y.g ) ? x : y;
                    if (root == null || Math.abs( r.t - start.t ) < Math.abs( root.t - start.t )) root = { t : r.t, uvB : r.uvB, point : r.point };
                    break;
                }
                prev = next;
            }
        }
        // (once there is a root, the side's ends are not where this branch meets it: from the root to each end a stays
        // on one side of b, which it meets only along the side itself)
        return root != null ? [root] : ends;
    }

    // samples along a side, for a bracket of the function whose root `leavesSide` finds: one per 1/64 of the side
    private static readonly SIDE_SAMPLES = 64;
    // halvings of a bracket: 60 take one sample's width (1/64 of the domain) below a double's resolution
    private static readonly BISECTIONS = 60;
    // the largest cosine that rounding alone leaves between two unit vectors meant to be square to each other (a
    // thousand units in the last place): faces whose g stays within it are tangent, not crossing
    private static readonly ROUNDING_COSINE = 1e3 * Number.EPSILON;

    // The point that a side of a surface's domain is (`axis` 0: the side u = value), or null if the side is a curve.
    private static pole( s : NurbsSurfaceData, axis : number, value : number ) : Point | null {
        const d = SurfaceIntersect.domain( s ), lo = d[2 * (1 - axis)], hi = d[2 * (1 - axis) + 1];
        const at = (t : number) => axis == 0 ? Eval.rationalSurfacePoint( s, value, t ) : Eval.rationalSurfacePoint( s, t, value );
        const pts = [0, 0.25, 0.5, 0.75, 1].map( f => at( lo + (hi - lo) * f ) );
        const box = SurfaceIntersect.box( s, 0 ), size = Vec.dist( box.min, box.max );
        return pts.every( q => Vec.dist( q, pts[0] ) <= 1e-12 * size ) ? pts[0] : null;
    }

    // A pole as the end of a branch: its parameters on the other surface b, if it lies on b (within a millionth of
    // `reach`); `t` is the parameter along the side kept.
    private static onPole( b : NurbsSurfaceData, pole : Point, uvB0 : UV, t : number, reach : number ) : { t : number, uvB : UV, point : Point } | null {
        let uv = SurfaceIntersect.project( b, pole, 12, uvB0 );
        if (Vec.dist( Eval.rationalSurfacePoint( b, uv[0], uv[1] ), pole ) > 1e-6 * reach) uv = SurfaceIntersect.project( b, pole );
        return Vec.dist( Eval.rationalSurfacePoint( b, uv[0], uv[1] ), pole ) <= 1e-6 * reach ? { t : t, uvB : uv, point : pole } : null;
    }

    // Insert refined midpoints wherever two consecutive vertices are more than `step` apart.
    public static densify( A : SurfaceDomain, B : SurfaceDomain, c : IntersectionCurve, step : number, tol : number ) : IntersectionCurve {
        const pts = [c.points[0]], ua = [c.uvA[0]], ub = [c.uvB[0]];
        const n = c.points.length;
        const segs = c.closed ? n : n - 1;
        for (let i = 0; i < segs; i++) {
            const j = (i + 1) % n;
            const d = Vec.dist( c.points[i], c.points[j] );
            const k = Math.ceil( d / step );
            for (let s = 1; s < k; s++) {
                const t = s / k;
                const r = SurfaceIntersect.refine( A, B, SurfaceIntersect.lerpUV( A, t, c.uvA[i], c.uvA[j] ), SurfaceIntersect.lerpUV( B, t, c.uvB[i], c.uvB[j] ), tol );
                if (r == null) continue;
                pts.push( r.point ); ua.push( r.uvA ); ub.push( r.uvB );
            }
            if (j != 0) { pts.push( c.points[j] ); ua.push( c.uvA[j] ); ub.push( c.uvB[j] ); }
        }
        return { points : pts, uvA : ua, uvB : ub, seamA : pts.map( _ => 0 ), seamB : pts.map( _ => 0 ), closed : c.closed };
    }

    // Insert an exact vertex wherever the curve crosses a seam of either surface.
    public static insertSeams( A : SurfaceDomain, B : SurfaceDomain, c : IntersectionCurve, tol : number ) : IntersectionCurve {
        const n = c.points.length;
        const segs = c.closed ? n : n - 1;
        const pts : Array<Point> = [], ua : Array<UV> = [], ub : Array<UV> = [], sa : Array<number> = [], sb : Array<number> = [];
        const push = (p : Point, a : UV, b : UV, ma : number, mb : number) => { pts.push( p ); ua.push( a ); ub.push( b ); sa.push( ma ); sb.push( mb ); };
        for (let i = 0; i < n; i++) {
            push( c.points[i], c.uvA[i], c.uvB[i], 0, 0 );
            if (i >= segs) continue;
            const j = (i + 1) % n;
            // crossings in order along the segment: [t, onA, dir]
            const crossings : Array<[number, boolean, number]> = [];
            for (let side = 0; side < 2; side++) {
                const S = side == 0 ? A : B;
                const uvs = side == 0 ? c.uvA : c.uvB;
                // (a face of a solid made from a shell is open, cut at its surface's seam, but a branch across that
                // seam crosses it all the same: a hole's wall in an extrusion, #104)
                const per = S.periodic != null ? S.periodic.map( (x, k) => x || SurfaceIntersect.closedness( S.surface )[k] ) : SurfaceIntersect.closedness( S.surface );
                const d = SurfaceIntersect.domain( S.surface );
                for (let k = 0; k < 2; k++) {
                    if (!per[k]) continue;
                    const len = d[2 * k + 1] - d[2 * k];
                    const x0 = uvs[i][k], x1 = uvs[j][k];
                    // at a pole (a disc's centre) the parameter along the seam's direction means nothing: a segment
                    // with an end there does not cross the seam, however far that parameter jumps (half a turn
                    // through the centre, on one side of the seam or the other as rounding falls, #235)
                    if (SurfaceIntersect.atPole( S.surface, uvs[i], k, tol ) || SurfaceIntersect.atPole( S.surface, uvs[j], k, tol )) continue;
                    if (Math.abs( x1 - x0 ) > len / 2) {
                        // crosses the seam: fraction of the way along the segment, going the short way
                        const a0 = x0 > x1 ? d[2 * k + 1] - x0 : x0 - d[2 * k];
                        const a1 = x0 > x1 ? x1 - d[2 * k] : d[2 * k + 1] - x1;
                        crossings.push( [a0 / (a0 + a1), side == 0, k] );
                    }
                }
            }
            crossings.sort( (p, q) => p[0] - q[0] );
            for (const cr of crossings) {
                const t = cr[0], onA = cr[1], k = cr[2];
                const S = onA ? A : B, O = onA ? B : A;
                const d = SurfaceIntersect.domain( S.surface );
                const uvS = SurfaceIntersect.lerpUV( S, t, (onA ? c.uvA : c.uvB)[i], (onA ? c.uvA : c.uvB)[j] );
                const uvO = SurfaceIntersect.lerpUV( O, t, (onA ? c.uvB : c.uvA)[i], (onA ? c.uvB : c.uvA)[j] );
                let r = SurfaceIntersect.isocurveSurface( S.surface, k == 0, d[2 * k], uvS[1 - k], O.surface, uvO, tol );
                // where the curve runs along an edge of one surface lying on the other (a bore's end cap, whose rim lies
                // on a hole's wall of the same radius: bores that line up through stacked layers, #104), Newton has no
                // isolated crossing to find: the point on the seam at the estimate is on the other surface too, if its
                // projection there lands on it (from the grid if the estimate there lies across its own seam)
                if (r == null) {
                    const on : UV = k == 0 ? [d[0], uvS[1]] : [uvS[0], d[2]];
                    const P = Eval.rationalSurfacePoint( S.surface, on[0], on[1] );
                    let q = SurfaceIntersect.project( O.surface, P, 12, uvO );
                    if (Vec.dist( Eval.rationalSurfacePoint( O.surface, q[0], q[1] ), P ) >= 1e-7) q = SurfaceIntersect.project( O.surface, P, 24 );
                    const Q = Eval.rationalSurfacePoint( O.surface, q[0], q[1] );
                    if (Vec.dist( P, Q ) < 1e-7) r = { t : on[1 - k], uvB : q, point : Vec.lerp( 0.5, P, Q ) };
                }
                if (r == null) throw "SurfaceIntersect: could not place the seam crossing of an intersection curve";
                const uvSeam : UV = k == 0 ? [d[0], r.t] : [r.t, d[2]];
                const uvOther = SurfaceIntersect.toDomain( O, r.uvB );
                const mask = k == 0 ? 1 : 2;
                if (onA) push( r.point, uvSeam, uvOther, mask, 0 ); else push( r.point, uvOther, uvSeam, 0, mask );
            }
        }
        return { points : pts, uvA : ua, uvB : ub, seamA : sa, seamB : sb, closed : c.closed };
    }

    // Whether uv is a pole of the surface along parameter k: the isocurve through it along k (the other parameter
    // fixed) collapses to one point, within tol. Then the surface's point there does not depend on that parameter.
    private static atPole( s : NurbsSurfaceData, uv : UV, k : number, tol : number ) : boolean {
        const d = SurfaceIntersect.domain( s ), lo = d[2 * k], hi = d[2 * k + 1];
        const at = (x : number) => k == 0 ? Eval.rationalSurfacePoint( s, x, uv[1] ) : Eval.rationalSurfacePoint( s, uv[0], x );
        const p = at( uv[k] );
        for (let q = 0; q < 4; q++) if (Vec.dist( at( lo + (hi - lo) * q / 4 ), p ) > tol) return false;
        return true;
    }

    // Where an isoparametric curve of `a` (u or v fixed at `value`) crosses surface `b`, by Newton's method on
    // A(t) - B(s, r) = 0, starting from the guess (t0, uvB0). Returns the parameter along the isocurve, the
    // parameters on b and the point; null if it does not converge. Parameters on b are not wrapped or clamped.
    public static isocurveSurface( a : NurbsSurfaceData, fixU : boolean, value : number, t0 : number,
                                   b : NurbsSurfaceData, uvB0 : UV, tol : number = 1e-10 ) : { t : number, uvB : UV, point : Point } | null {
        let t = t0, s = uvB0[0], r = uvB0[1];
        const d = SurfaceIntersect.domain( a );
        const lo = fixU ? d[2] : d[0], hi = fixU ? d[3] : d[1];
        for (let it = 0; it < 50; it++) {
            const da = fixU ? Eval.rationalSurfaceDerivatives( a, value, t, 1 ) : Eval.rationalSurfaceDerivatives( a, t, value, 1 );
            const db = Eval.rationalSurfaceDerivatives( b, s, r, 1 );
            const F = Vec.sub( da[0][0], db[0][0] );
            if (Vec.norm( F ) < tol) return { t : t, uvB : [s, r], point : Vec.lerp( 0.5, da[0][0], db[0][0] ) };
            const At = fixU ? da[0][1] : da[1][0];
            const J = [0, 1, 2].map( k => [At[k], -db[1][0][k], -db[0][1][k]] );
            let step : Array<number>;
            try { step = Mat.solve( J, Vec.mul( -1, F ) ); } catch (e) { return null; }
            if (step.some( x => !isFinite( x ) )) return null;
            t = Math.min( Math.max( t + step[0], lo ), hi );
            s += step[1]; r += step[2];
        }
        return null;
    }

    // A grid triangulation of a surface with its parameters, for finding intersection branches.
    public static gridMesh( s : NurbsSurfaceData, divs : [number, number] ) : MeshData {
        const d = SurfaceIntersect.domain( s );
        const pts : Array<Point> = [], uvs : Array<UV> = [], nrm : Array<Point> = [], faces : Array<Array<number>> = [];
        for (let i = 0; i <= divs[0]; i++) for (let j = 0; j <= divs[1]; j++) {
            const u = d[0] + (d[1] - d[0]) * i / divs[0], v = d[2] + (d[3] - d[2]) * j / divs[1];
            pts.push( Eval.rationalSurfacePoint( s, u, v ) ); uvs.push( [u, v] ); nrm.push( [0, 0, 0] );
        }
        const w = divs[1] + 1;
        for (let i = 0; i < divs[0]; i++) for (let j = 0; j < divs[1]; j++) {
            const a = i * w + j, b = a + 1, c = a + w + 1, e = a + w;
            faces.push( [a, b, c] ); faces.push( [a, c, e] );
        }
        return new MeshData( faces, pts, nrm, uvs );
    }

    private static size( m : MeshData ) : number {
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (const p of m.points) for (let k = 0; k < 3; k++) { min[k] = Math.min( min[k], p[k] ); max[k] = Math.max( max[k], p[k] ); }
        return Vec.dist( min, max );
    }

    // the longest triangle edge of either mesh, which bounds the gap the mesh intersection can leave in a loop
    private static meshEdge( ma : MeshData, mb : MeshData ) : number {
        let e = 0.0;
        for (const m of [ma, mb]) for (const f of m.faces) for (let k = 0; k < 3; k++) e = Math.max( e, Vec.dist( m.points[f[k]], m.points[f[(k + 1) % 3]] ) );
        return e;
    }
}
