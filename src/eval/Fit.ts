import { NurbsCurveData, NurbsSurfaceData, Point, KnotArray, Matrix } from "../core/Data.js";
import { Vec } from "../core/Vec.js";
import { Mat, LUDecomp } from "../core/Mat.js";
import { Eval } from "./Eval.js";
import { Modify } from "./Modify.js";

// `Fit` builds non-rational B-spline curves and surfaces that interpolate given points.
//
// Unlike `Make.rationalInterpCurve`, the functions here let the caller fix the parameter values and the knot vector.
// That is what makes them useful for generative work: every curve or surface row fitted with the same parameters
// and knots shares one knot vector, so the results can be lofted, offset or compared control point by control point.

export class Fit {

    // Greville abscissae of a knot vector: the average of each run of `degree` interior knots. Interpolating at these
    // parameters always gives a solvable system (Schoenberg-Whitney conditions hold).

    public static grevilleAbscissae( knots : KnotArray, degree : number ) : Array<number> {
        const n = knots.length - degree - 1;
        const out : Array<number> = [];
        for (let i = 0; i < n; i++) {
            let s = 0.0;
            for (let j = 1; j <= degree; j++) s += knots[i + j];
            out.push( degree == 0 ? knots[i] : s / degree );
        }
        return out;
    }

    // Clamped knot vector by averaging parameters (The NURBS Book, eq. 9.8).

    public static knotsByAveraging( params : Array<number>, degree : number ) : KnotArray {
        const n = params.length - 1;
        const knots : KnotArray = [];
        for (let i = 0; i <= degree; i++) knots.push( params[0] );
        for (let j = 1; j <= n - degree; j++) {
            let s = 0.0;
            for (let i = j; i < j + degree; i++) s += params[i];
            knots.push( s / degree );
        }
        for (let i = 0; i <= degree; i++) knots.push( params[n] );
        return knots;
    }

    // Chord length parameters in [0, 1] for a list of points.

    public static chordLengthParams( points : Array<Point> ) : Array<number> {
        const d = [0.0];
        for (let i = 1; i < points.length; i++) {
            let s = 0.0;
            for (let k = 0; k < points[i].length; k++) s += (points[i][k] - points[i-1][k]) * (points[i][k] - points[i-1][k]);
            d.push( d[i-1] + Math.sqrt(s) );
        }
        const total = d[d.length - 1];
        return d.map( x => total > 0 ? x / total : 0 );
    }

    // LU decomposition of the collocation matrix N[i][j] = N_j(params[i]).

    public static collocation( params : Array<number>, degree : number, knots : KnotArray ) : LUDecomp {
        const n = knots.length - degree - 1;
        if (params.length != n) throw "Fit: need exactly one parameter per control point";
        const A : Matrix = [];
        for (let i = 0; i < n; i++) {
            const span = Eval.knotSpanGivenN( n - 1, degree, params[i], knots );
            const basis = Eval.basisFunctionsGivenKnotSpanIndex( span, params[i], degree, knots );
            const row = new Array<number>( n ).fill( 0.0 );
            for (let k = 0; k <= degree; k++) row[ span - degree + k ] = basis[k];
            A.push( row );
        }
        return Mat.LU( A );
    }

    // Solve for control points given an LU-decomposed collocation matrix and the points to interpolate.

    public static solvePoints( lu : LUDecomp, points : Array<Point> ) : Array<Point> {
        const dim = points[0].length;
        const cols : Array<Array<number>> = [];
        for (let k = 0; k < dim; k++) cols.push( Mat.LUsolve( lu, points.map( p => p[k] ) ) );
        return points.map( (_, i) => cols.map( c => c[i] ) );
    }

    // Interpolate `points` at the given parameters with a fixed knot vector. The result is non-rational.

    public static curveWithKnots( points : Array<Point>, params : Array<number>, degree : number, knots : KnotArray ) : NurbsCurveData {
        const cps = Fit.solvePoints( Fit.collocation( params, degree, knots ), points );
        return new NurbsCurveData( degree, knots.slice(), Eval.homogenize1d( cps, null ) );
    }

    // Interpolate `points` with a non-rational curve. Parameters default to chord length, and knots to averaging.

    public static curve( points : Array<Point>, degree? : number, params? : Array<number> ) : NurbsCurveData {
        if (degree == null) degree = 3;
        degree = Math.min( degree, points.length - 1 );
        if (params == null) params = Fit.chordLengthParams( points );
        return Fit.curveWithKnots( points, params, degree, Fit.knotsByAveraging( params, degree ) );
    }

    /**
     * The smooth curve through `points` in order (#415, #181): a non-rational B-spline of degree 3 (lower when there are
     * too few points: 2 points make a line) over [0, 1], passing exactly through every point, optionally leaving the
     * first point along the direction `start` and arriving at the last along `end` (directions only; their length is
     * ignored). A sketch's spline drawn through points and the curve node of the same name both build their curve here,
     * so the same points give the same curve.
     *
     * Parameters: centripetal, u_k − u_{k−1} proportional to the square root of the chord between points k − 1 and k
     * (E. T. Y. Lee, "Choosing nodes in parametric curve interpolation", Computer-Aided Design 21(6), 1989). Unlike chord
     * length, it keeps the curve from overshooting or looping where the points are unevenly spaced, as hand-placed or
     * measured points are. An end direction is a derivative condition (L. Piegl and W. Tiller, The NURBS Book, 2nd ed.,
     * Springer, 1997, §9.2.2): its site is the end's parameter given twice, and the knots are averaged over the sites
     * (eq. 9.8), so the Schoenberg-Whitney conditions hold and the system is solvable; the derivative's length is the
     * speed of the neighbouring chord, |P1 − P0| / (u1 − u0), so a direction bends the curve only near its end.
     *
     * @param points two or more points, no two consecutive ones at the same place
     * @param start the direction the curve leaves the first point along, or null
     * @param end the direction the curve arrives at the last point along, or null
     * @returns the curve, its parameter from 0 at the first point to 1 at the last
     */
    public static throughPoints( points : Array<Point>, start : Point | null = null, end : Point | null = null ) : NurbsCurveData {
        const first = item( points, 0 ), last = item( points, -1 ), second = item( points, 1 ), before = item( points, -2 );
        if (first == null || last == null || second == null || before == null) throw new Error( "Fit.throughPoints: a curve through points needs two points or more" );
        const n = points.length, dim = first.length;
        // the parameters: steps as the square roots of the chords, from 0 to exactly 1
        const steps : Array<number> = [];
        let prev = first;
        points.slice( 1 ).forEach( (p, i) => {
            if (p.length != dim) throw new Error( `Fit.throughPoints: point ${String( i + 1 )} has ${String( p.length )} coordinates, point 0 has ${String( dim )}` );
            const d = Vec.dist( p, prev );
            if (!(d > 0)) throw new Error( `Fit.throughPoints: points ${String( i )} and ${String( i + 1 )} are at the same place` );
            steps.push( Math.sqrt( d ) );
            prev = p;
        } );
        const total = steps.reduce( (x, y) => x + y, 0 );
        const us = [0.0];
        let acc = 0;
        steps.forEach( (h, i) => { acc += h; us.push( i == steps.length - 1 ? 1 : acc / total ); } );
        const unit = (d : Point | null, what : string) : Point | null => {
            if (d == null) return null;
            const l = Vec.norm( d );
            if (d.length != dim || !(l > 0) || !isFinite( l )) throw new Error( `Fit.throughPoints: the ${what} direction is a vector of ${String( dim )} finite numbers, not zero` );
            return d.map( x => x / l );
        };
        const t0 = unit( start, "start" ), t1 = unit( end, "end" );
        // the sites: each point's parameter, an end's twice when its direction is given
        const sites = (t0 != null ? [0] : []).concat( us, t1 != null ? [1] : [] );
        const m = sites.length, degree = Math.min( 3, m - 1 );
        const knots = Fit.knotsByAveraging( sites, degree );
        const knot = (i : number) : number => item( knots, i ) ?? Number.NaN;
        const zeros = () => new Array<number>( m ).fill( 0.0 );
        const row = (u : number) : Array<number> => {
            const span = Eval.knotSpanGivenN( m - 1, degree, u, knots );
            const r = zeros();
            Eval.basisFunctionsGivenKnotSpanIndex( span, u, degree, knots ).forEach( (v, k) => { r[span - degree + k] = v; } );
            return r;
        };
        // rows of the collocation matrix and their right-hand sides; on a clamped knot vector C'(0) = degree / knot[degree
        // + 1] (P1 − P0) and C'(1) = degree / (1 − knot[m − 1]) (P(m−1) − P(m−2)) (The NURBS Book, eq. 3.7)
        const A : Matrix = [], B : Array<Point> = [];
        points.forEach( (p, i) => {
            if (i == n - 1 && t1 != null) {
                const k = degree / (1 - knot( m - 1 )), speed = Vec.dist( last, before ) / (1 - (item( us, -2 ) ?? 0));
                const r = zeros(); r[m - 2] = -k; r[m - 1] = k;
                A.push( r ); B.push( t1.map( x => x * speed ) );
            }
            A.push( row( item( us, i ) ?? 0 ) ); B.push( p.slice() );
            if (i == 0 && t0 != null) {
                const k = degree / knot( degree + 1 ), speed = Vec.dist( second, first ) / (item( us, 1 ) ?? 1);
                const r = zeros(); r[0] = -k; r[1] = k;
                A.push( r ); B.push( t0.map( x => x * speed ) );
            }
        } );
        const lu = Mat.LU( A );
        const cols = first.map( (_ : number, k : number) => Mat.LUsolve( lu, B.map( p => item( p, k ) ?? 0 ) ) );
        const cps = B.map( (_, i) => cols.map( (c : Array<number>) => item( c, i ) ?? 0 ) );
        // the ends exactly at the first and last points (they are interpolated; this removes the rounding of the solve)
        cps[0] = first.slice(); cps[m - 1] = last.slice();
        return new NurbsCurveData( degree, knots, Eval.homogenize1d( cps, null ) );
    }

    // Interpolate a grid of points `grid[i][j]` placed at (paramsU[i], paramsV[j]) with fixed knot vectors.

    public static surfaceWithKnots( grid : Array<Array<Point>>,
                                    paramsU : Array<number>, paramsV : Array<number>,
                                    degreeU : number, degreeV : number,
                                    knotsU : KnotArray, knotsV : KnotArray ) : NurbsSurfaceData {
        const luV = Fit.collocation( paramsV, degreeV, knotsV );
        const rows = grid.map( row => Fit.solvePoints( luV, row ) );
        const luU = Fit.collocation( paramsU, degreeU, knotsU );
        const cols = Mat.transpose( rows ).map( col => Fit.solvePoints( luU, col ) );
        const cps = Mat.transpose( cols );
        return new NurbsSurfaceData( degreeU, degreeV, knotsU.slice(), knotsV.slice(), Eval.homogenize2d( cps, null ) );
    }

    // Loft a surface through curves that share the same degree and knot vector (for example curves made with
    // `Fit.periodicCurve` from the same number of control points). The surface interpolates every curve: curve k is the
    // isocurve at u = params[k]. The u direction runs across the curves, the v direction along them.
    //
    // This avoids a weakness of `Make.loftedSurface`, which fits each control point column with its own chord-length
    // parameters and can therefore mix incompatible knot vectors.

    public static loft( curves : Array<NurbsCurveData>, degreeU? : number, params? : Array<number> ) : NurbsSurfaceData {
        if (degreeU == null) degreeU = 3;
        degreeU = Math.min( degreeU, curves.length - 1 );
        const knotsV = curves[0].knots;
        for (const c of curves) {
            if (c.degree != curves[0].degree || c.knots.length != knotsV.length || c.controlPoints.length != curves[0].controlPoints.length)
                throw "Fit.loft: curves must share degree and knot vector";
        }
        if (params == null) {
            // average distance between corresponding control points of consecutive curves
            const acc = [0.0];
            for (let k = 1; k < curves.length; k++) {
                const a = Eval.dehomogenize1d( curves[k-1].controlPoints ), b = Eval.dehomogenize1d( curves[k].controlPoints );
                let d = 0.0;
                for (let i = 0; i < a.length; i++) {
                    let s = 0.0;
                    for (let j = 0; j < a[i].length; j++) s += (a[i][j] - b[i][j]) * (a[i][j] - b[i][j]);
                    d += Math.sqrt(s) / a.length;
                }
                acc.push( acc[k-1] + d );
            }
            params = acc.map( x => x / acc[acc.length - 1] );
        }
        const knotsU = Fit.knotsByAveraging( params, degreeU );
        const luU = Fit.collocation( params, degreeU, knotsU );
        const nV = curves[0].controlPoints.length;
        // interpolate homogeneous control points column by column (exact for curves with matching weights)
        const columns : Array<Array<Point>> = [];
        for (let j = 0; j < nV; j++) columns.push( Fit.solvePoints( luU, curves.map( c => c.controlPoints[j] ) ) );
        return new NurbsSurfaceData( degreeU, curves[0].degree, knotsU, knotsV.slice(), Mat.transpose( columns ) );
    }

    // A closed, smooth (C^(degree-1) everywhere, including the seam) curve from a closed control polygon.
    //
    // The control points describe a periodic uniform B-spline; do not repeat the first point at the end. The result is
    // converted to verb's clamped representation with its domain normalised to [0, 1], so it starts and ends at the
    // same point with matching derivatives.

    public static periodicCurve( controlPoints : Array<Point>, degree? : number ) : NurbsCurveData {
        if (degree == null) degree = 3;
        const m = controlPoints.length;
        if (m <= degree) throw "Fit.periodicCurve: need more control points than the degree";
        const wrapped = controlPoints.concat( controlPoints.slice( 0, degree ) );
        const knots : KnotArray = [];
        for (let i = 0; i < wrapped.length + degree + 1; i++) knots.push( i );
        const a = degree, b = m + degree;
        const ins : Array<number> = [];
        for (let i = 0; i < degree; i++) ins.push( a );
        for (let i = 0; i < degree; i++) ins.push( b );
        const refined = Modify.curveKnotRefine( new NurbsCurveData( degree, knots, Eval.homogenize1d( wrapped, null ) ), ins );
        const k = refined.knots;
        const first = k.indexOf( a );
        const last = k.lastIndexOf( b );
        const subKnots = k.slice( first, last + 1 );
        const numCps = subKnots.length - degree - 1;
        const subCps = refined.controlPoints.slice( first, first + numCps );
        const span = b - a;
        return new NurbsCurveData( degree, subKnots.map( x => (x - a) / span ), subCps );
    }

    // Approximate a parametric curve f(u) with a non-rational B-spline of the given degree to within `tolerance`.
    //
    // The curve interpolates f at the Greville abscissae of the knot vector. The deviation is measured at several
    // points inside each knot span, and spans that deviate by more than the tolerance are split in half; this repeats
    // up to `maxIterations` times. Start from the knots of a related NURBS (for example the curve being offset), so
    // that the result inherits its parameterisation.

    public static approximateCurve( f : (u : number) => Point, degree : number, knots : KnotArray,
                                    tolerance : number, maxIterations? : number ) : { curve : NurbsCurveData, maxError : number, iterations : number } {
        if (maxIterations == null) maxIterations = 10;
        knots = knots.slice();
        let result! : NurbsCurveData;
        let err = Infinity;
        let it = 0;
        for (; it <= maxIterations; it++) {
            const params = Fit.grevilleAbscissae( knots, degree );
            result = Fit.curveWithKnots( params.map( f ), params, degree, knots );
            const bad : Array<number> = [];
            err = 0.0;
            for (const [a, b] of Fit.spans( knots )) {
                let worst = 0.0;
                for (const s of Fit.FRACTIONS) {
                    const u = a + (b - a) * s;
                    worst = Math.max( worst, Vec.dist( Eval.rationalCurvePoint( result, u ), f( u ) ) );
                }
                err = Math.max( err, worst );
                if (worst > tolerance) bad.push( (a + b) / 2 );
            }
            if (bad.length == 0 || it == maxIterations) break;
            knots = Fit.insertKnots( knots, bad );
        }
        return { curve : result, maxError : err, iterations : it };
    }

    // Approximate a parametric surface f(u, v) with a non-rational B-spline surface to within `tolerance`, refining
    // the knot vectors where needed (see `approximateCurve`). Each direction is refined only in the spans where the
    // fit deviates along that direction.

    public static approximateSurface( f : (u : number, v : number) => Point, degreeU : number, degreeV : number,
                                      knotsU : KnotArray, knotsV : KnotArray, tolerance : number,
                                      maxIterations? : number, periodicV? : boolean ) : { surface : NurbsSurfaceData, maxError : number, iterations : number } {
        if (maxIterations == null) maxIterations = 10;
        knotsU = knotsU.slice(); knotsV = knotsV.slice();
        // a periodic v direction is fitted on a periodic knot structure, given by its breakpoints: the distinct knots
        let breaksV = periodicV ? Fit.spans( knotsV ).map( s => s[0] ).concat( [knotsV[knotsV.length - 1]] ) : null;
        let result! : NurbsSurfaceData;
        let err = Infinity;
        let it = 0;
        for (; it <= maxIterations; it++) {
            if (breaksV != null) knotsV = Fit.periodicKnots( breaksV, degreeV );
            const pu = Fit.grevilleAbscissae( knotsU, degreeU );
            const pv = breaksV != null ? Fit.periodicGreville( breaksV, degreeV ) : Fit.grevilleAbscissae( knotsV, degreeV );
            const grid = pu.map( u => pv.map( v => f( u, v ) ) );
            result = breaksV != null ? Fit.surfacePeriodicV( grid, pu, pv, degreeU, degreeV, knotsU, breaksV )
                                     : Fit.surfaceWithKnots( grid, pu, pv, degreeU, degreeV, knotsU, knotsV );

            // test away from the interpolation parameters. The fit interpolates its grid as a tensor product, so along
            // u = (an interpolation parameter) it is the plain interpolant in v of that row, and its error there is
            // the v direction's alone; likewise in u along v = (an interpolation parameter). Each direction is refined
            // only where its own error is too large, so a profile that is exact in v does not gain knots there because
            // the rail needs them in u. Points inside spans in both directions check the whole fit.
            const spansU = Fit.spans( knotsU ), spansV = Fit.spans( breaksV != null ? breaksV : knotsV );
            const inU = spansU.map( s => Fit.FRACTIONS.map( t => s[0] + (s[1] - s[0]) * t ) );
            const inV = spansV.map( s => Fit.FRACTIONS.map( t => s[0] + (s[1] - s[0]) * t ) );
            const allInV = ([] as Array<number>).concat( ...inV ), allInU = ([] as Array<number>).concat( ...inU );
            const dev = (u : number, v : number) => Vec.dist( Eval.rationalSurfacePoint( result, u, v ), f( u, v ) );
            let badU : Array<number> = [], badV : Array<number> = [];
            const mixedU : Array<number> = [], mixedV : Array<number> = [];
            err = 0.0;
            for (let i = 0; i < spansU.length; i++) {
                let own = 0.0, mixed = 0.0;
                for (const u of inU[i]) {
                    for (const v of pv) own = Math.max( own, dev( u, v ) );
                    for (const v of allInV) mixed = Math.max( mixed, dev( u, v ) );
                }
                err = Math.max( err, own, mixed );
                if (own > tolerance) badU.push( (spansU[i][0] + spansU[i][1]) / 2 );
                else if (mixed > tolerance) mixedU.push( (spansU[i][0] + spansU[i][1]) / 2 );
            }
            for (let j = 0; j < spansV.length; j++) {
                let own = 0.0;
                for (const v of inV[j]) for (const u of pu) own = Math.max( own, dev( u, v ) );
                err = Math.max( err, own );
                if (own > tolerance) badV.push( (spansV[j][0] + spansV[j][1]) / 2 );
                else {
                    let mixed = 0.0;
                    for (const v of inV[j]) for (const u of allInU) mixed = Math.max( mixed, dev( u, v ) );
                    if (mixed > tolerance) mixedV.push( (spansV[j][0] + spansV[j][1]) / 2 );
                }
            }
            // where only the combination misses, and neither direction does on its own, refine both there
            if (badU.length == 0 && badV.length == 0) { badU = mixedU; badV = mixedV; }
            if ((badU.length == 0 && badV.length == 0) || it == maxIterations) break;
            knotsU = Fit.insertKnots( knotsU, badU );
            if (breaksV != null) breaksV = Fit.insertKnots( breaksV, badV );
            else knotsV = Fit.insertKnots( knotsV, badV );
        }
        if (breaksV != null) result = Fit.clampV( result, breaksV );
        return { surface : result, maxError : err, iterations : it };
    }

    // ---------- periodic fitting ----------
    //
    // A closed direction fitted on clamped knots meets itself only in position: its tangent jumps across the seam.
    // Fitted on a periodic knot structure instead (the breakpoints repeated by the period on both sides, one control
    // point per span, the first `degree` control points reused at the end) it is as smooth across the seam as
    // anywhere else. The result is then clamped by knot insertion, which leaves its shape unchanged.

    // the knot vector of a periodic B-spline with these breakpoints (first and last are the period's ends)
    public static periodicKnots( breaks : Array<number>, degree : number ) : KnotArray {
        const m = breaks.length - 1, period = breaks[m] - breaks[0];
        const T : KnotArray = [];
        for (let k = -degree; k <= m + degree; k++) {
            const w = ((k % m) + m) % m;
            T.push( breaks[w] + Math.floor( k / m ) * period );
        }
        return T;
    }

    // one interpolation parameter per control point: the Greville abscissae, wrapped into the period
    public static periodicGreville( breaks : Array<number>, degree : number ) : Array<number> {
        const m = breaks.length - 1, a = breaks[0], period = breaks[m] - a;
        const T = Fit.periodicKnots( breaks, degree );
        const out : Array<number> = [];
        for (let j = 0; j < m; j++) {
            let s = 0.0;
            for (let i = 1; i <= degree; i++) s += T[j + i];
            let g = s / degree;
            g = a + (((g - a) % period) + period) % period;
            out.push( g );
        }
        return out;
    }

    // LU decomposition of the cyclic collocation matrix of a periodic B-spline
    public static periodicCollocation( params : Array<number>, degree : number, breaks : Array<number> ) : LUDecomp {
        const m = breaks.length - 1;
        const T = Fit.periodicKnots( breaks, degree );
        const n = m + degree - 1;
        const A : Matrix = [];
        for (let t of params) {
            if (t >= breaks[m]) t = breaks[0];
            const span = Eval.knotSpanGivenN( n, degree, t, T );
            const basis = Eval.basisFunctionsGivenKnotSpanIndex( span, t, degree, T );
            const row = new Array<number>( m ).fill( 0.0 );
            for (let k = 0; k <= degree; k++) row[(span - degree + k) % m] += basis[k];
            A.push( row );
        }
        return Mat.LU( A );
    }

    // Interpolate a grid with clamped knots in u and a periodic structure in v. The surface returned is unclamped in
    // v (its first `degreeV` control point columns repeat at the end); `clampV` makes it clamped.
    public static surfacePeriodicV( grid : Array<Array<Point>>, paramsU : Array<number>, paramsV : Array<number>,
                                    degreeU : number, degreeV : number, knotsU : KnotArray, breaksV : Array<number> ) : NurbsSurfaceData {
        const luV = Fit.periodicCollocation( paramsV, degreeV, breaksV );
        const rows = grid.map( row => Fit.solvePoints( luV, row ) );
        const luU = Fit.collocation( paramsU, degreeU, knotsU );
        const cols = Mat.transpose( rows ).map( col => Fit.solvePoints( luU, col ) );
        const cps = Mat.transpose( cols ).map( row => row.concat( row.slice( 0, degreeV ) ) );
        return new NurbsSurfaceData( degreeU, degreeV, knotsU.slice(), Fit.periodicKnots( breaksV, degreeV ), Eval.homogenize2d( cps, null ) );
    }

    // Clamp the v direction of an unclamped periodic surface at the ends of its period
    public static clampV( s : NurbsSurfaceData, breaks : Array<number> ) : NurbsSurfaceData {
        const p = s.degreeV, a = breaks[0], b = breaks[breaks.length - 1];
        const ins : Array<number> = [];
        for (let i = 0; i < p; i++) ins.push( a );
        for (let i = 0; i < p; i++) ins.push( b );
        const r = Modify.surfaceKnotRefine( s, ins, true );
        const k = r.knotsV;
        const first = k.indexOf( a ), last = k.lastIndexOf( b );
        const knots = k.slice( first, last + 1 );
        const n = knots.length - p - 1;
        return new NurbsSurfaceData( s.degreeU, p, s.knotsU.slice(), knots, r.controlPoints.map( row => row.slice( first, first + n ) ) );
    }

    // where, inside a knot span, a fit is compared with its target (chosen to avoid Greville abscissae)
    private static FRACTIONS = [0.13, 0.31, 0.5, 0.69, 0.87];

    // non-empty knot spans
    public static spans( knots : KnotArray ) : Array<Array<number>> {
        const out : Array<Array<number>> = [];
        for (let i = 0; i < knots.length - 1; i++) if (knots[i+1] - knots[i] > 1e-12) out.push( [knots[i], knots[i+1]] );
        return out;
    }

    // a knot vector with extra knots, kept sorted
    public static insertKnots( knots : KnotArray, values : Array<number> ) : KnotArray {
        return knots.concat( values ).sort( (a, b) => a - b );
    }
}

// an entry of a list, counted from the end when i is negative, or undefined past its ends
function item<T>( a : ReadonlyArray<T>, i : number ) : T | undefined {
    const v : T | undefined = a[i < 0 ? a.length + i : i];
    return v;
}
