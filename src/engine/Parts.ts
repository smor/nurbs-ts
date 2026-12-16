import { NurbsCurveData, NurbsSurfaceData } from "../core/Data.js";
import type { GraphResult } from "../model/Graph.js";
import type { SceneBrep, SceneCurve, SceneSurface } from "../scene/Brep.js";
import { Scenes } from "../scene/Scene.js";
import type { BrepShell } from "../solid/BrepShell.js";
import type { Scene, SceneLines } from "../scene/Scene.js";
import { FaceEdges } from "../solid/FaceEdges.js";
import type { EdgeLines } from "../solid/FaceEdges.js";
import { ShellMesher } from "../solid/ShellMesher.js";
import { PointInFace } from "../solid/PointInFace.js";
import type { FaceTrimIndex } from "../solid/PointInFace.js";
import { FACE_SIDE_TOLERANCE } from "../core/Constants.js";
import { Meshes } from "./Meshes.js";
import type { PackedMesh } from "./Meshes.js";
import type { EngineLook } from "./Protocol.js";

// a triangle on no face of the B-rep (the maximum of UNSIGNED_INT, as KHR_brep's "no vertex")
const NO_FACE = 0xFFFFFFFF;
/** `a[i]`, which may be past its end. */
const entry = <T>( a : ArrayLike<T>, i : number ) : T | undefined => a[i];
/** `a[i]`, or NaN past its end (every index below is within its array). */
const num = ( a : ArrayLike<number>, i : number ) : number => a[i] ?? NaN;

/** The edges and seams of a result, as `Parts.lines` computes them. */
export interface PartLines {
    edges : SceneLines;
    seams : SceneLines;
}

/**
 * Parts of a scene from the engine's results (#194): what the engine shows for one output, as glTF. Pure (no DOM, no
 * worker globals); every member is static and names the class, never `this`.
 */
export class Parts {

    /**
     * The looks of a result, each with the names of the faces it covers (a mesh's faces are named, in any order), or
     * undefined when the result has none. The recipe of the engine's replies.
     *
     * @param r the result
     */
    public static looks( r : GraphResult ) : Array<EngineLook> | undefined {
        return r.looks?.map( l => ({ ...l, faces : l.faces.map( i => r.faceNames[i] ) }) );
    }

    /**
     * The edges and seams of a result's exact faces, computed once (#194): `FaceEdges.lines` (trims, then natural edges,
     * and the seams) thinned to the view mesh's chordal tolerance, the same for the analysis part and the view part. A
     * lattice has no exact faces and so no lines. The arrays are the caller's own, never part of a scene's buffer:
     * `Parts.of` writes them into the buffer of each scene, so one reply's transfer never detaches another reply's
     * lines.
     *
     * @param r the result
     */
    public static lines( r : GraphResult ) : PartLines {
        const none : SceneLines = { pos : new Float32Array( 0 ), idx : new Uint32Array( 0 ) };
        if (r.lattice != null) return { edges : none, seams : none };
        const l = FaceEdges.lines( r.result, ShellMesher.tolerance( Meshes.DISPLAY ).chordal );
        return { edges : Parts.join( l.trim, l.natural ), seams : Parts.join( l.seam ) };
    }

    /**
     * The one-part scene of a result and its packed mesh: `Scenes.part` on the mesh (its `normal` becomes the part's
     * corner normals, bit for bit) with the result's looks and the result's edges and seams (`Parts.lines`, computed
     * here unless the caller gives them). The scene has a buffer of its own: it shares no array with the mesh or with
     * `lines`, which are read, never changed.
     *
     * @param id the output's name, the part's name
     * @param r the result
     * @param mesh the result's packed mesh (`Meshes.analysis` or `Meshes.view`)
     * @param lines the result's edges and seams, when `Parts.lines( r )` has been called already
     * @param exact the result's exact shell (`Graph.shellOf`), to write its B-rep beside the mesh as `KHR_brep` (#254,
     *   `Parts.brep`); a mesh packed with `{ uv : true }` then also gives each triangle its face of the B-rep. None by default
     */
    public static of( id : string, r : GraphResult, mesh : PackedMesh, lines : PartLines = Parts.lines( r ), exact : { shell : BrepShell } | null = null ) : { scene : Scene } {
        if (exact == null) return { scene : Scenes.part( { id, mesh, edges : lines.edges, seams : lines.seams, looks : Parts.looks( r ) ?? [] } ) };
        // each triangle's face of the B-rep: the shell face of its source (a source whose seam cut it into regions has
        // a shell face per region, on one surface: the triangle's is the one whose loops hold its centre's (u, v))
        let input = mesh;
        if (mesh.source != null) {
            input = { ...mesh, brepFace : Parts.brepFaces( exact.shell, mesh.source, mesh.uv ?? null ) } as PackedMesh;
        }
        return { scene : Scenes.part( { id, mesh : input, edges : lines.edges, seams : lines.seams, looks : Parts.looks( r ) ?? [], brep : Parts.brep( exact.shell, r.faceNames ) } ) };
    }

    // Each triangle's shell face, from its source (`PackedMesh.source`) and, where a source has several shell faces,
    // its corners' (u, v) (`uv`, 6 per triangle): the face whose trim holds the triangle's centre. Without (u, v), or
    // when no candidate holds it (a centre within the trim tolerance of a loop), the source's first face.
    private static brepFaces( shell : BrepShell, source : ArrayLike<number>, uv : ArrayLike<number> | null ) : Uint32Array {
        const of = new Map<number, Array<number>>();
        shell.faces.forEach( ( f, i ) => { const l = of.get( f.source ); if (l == null) of.set( f.source, [i] ); else l.push( i ); } );
        const trims = new Map<number, FaceTrimIndex | null>(), out = new Uint32Array( source.length );
        const trim = ( i : number ) => {
            if (!trims.has( i )) trims.set( i, PointInFace.build( shell, i, Parts.paramTol( shell, i ) ) );
            return trims.get( i ) ?? null;
        };
        for (let t = 0; t < source.length; t++) {
            const list = of.get( num( source, t ) );
            const first = list == null ? undefined : entry( list, 0 );
            if (list == null || first == null) { out[t] = NO_FACE; continue; }
            out[t] = first;
            if (list.length == 1 || uv == null) continue;
            const u = (num( uv, 6 * t ) + num( uv, 6 * t + 2 ) + num( uv, 6 * t + 4 )) / 3, v = (num( uv, 6 * t + 1 ) + num( uv, 6 * t + 3 ) + num( uv, 6 * t + 5 )) / 3;
            for (const i of list) {
                const F = trim( i ), face = entry( shell.faces, i );
                if (F == null || face == null) continue;
                const [wu, wv] = Parts.wrap( face.surface, u, v );
                if (PointInFace.inside( F, wu, wv, Parts.paramTol( shell, i ) )) { out[t] = i; break; }
            }
        }
        return out;
    }

    // a distance in face `i`'s parameters for the trim test: FACE_SIDE_TOLERANCE of its domain's larger side
    private static paramTol( shell : BrepShell, i : number ) : number {
        const s = entry( shell.faces, i )?.surface;
        if (s == null) return 0;
        const span = ( k : Array<number> ) => num( k, k.length - 1 ) - num( k, 0 );
        return FACE_SIDE_TOLERANCE * Math.max( span( s.knotsU ), span( s.knotsV ) );
    }

    // (u, v) brought into a surface's domain by whole periods: a seam corner's (u, v) may lie a period outside it
    private static wrap( s : NurbsSurfaceData, u : number, v : number ) : [number, number] {
        const into = ( k : Array<number>, x : number ) => {
            const lo = num( k, 0 ), hi = num( k, k.length - 1 ), p = hi - lo;
            return p > 0 && (x < lo || x > hi) ? x - p * Math.floor( (x - lo) / p ) : x;
        };
        return [into( s.knotsU, u ), into( s.knotsV, v )];
    }

    /**
     * A closed shell's exact data as the scene writes it (`KHR_brep`, #254): its vertices, each edge's curve (from its
     * start vertex to its end vertex) and tolerance, and each face's surface, sense, name and loops, the outer loop
     * first, each use of an edge with the edge's p-curve in that face (the left face's for a use along the edge, the
     * right face's against it). Every number is the kernel's own: the homogeneous control points are divided by their
     * weights, which `KHR_brep` asks (points "not pre-weighted"), and nothing else is changed.
     *
     * @param shell the shell (`Graph.shellOf`)
     * @param faceNames the result's face names (`GraphResult.faceNames`), by a shell face's `source`: a face is then named
     *   as the mesh's feature IDs name it; without them, by the shell face's own `name`
     */
    public static brep( shell : BrepShell, faceNames : Array<string> | null = null ) : SceneBrep {
        return {
            tolerance : shell.edges.reduce( ( t, e ) => Math.max( t, e.tolerance ), shell.tolerance ),
            vertices : shell.vertices.flatMap( v => [num( v, 0 ), num( v, 1 ), num( v, 2 )] ),
            edges : shell.edges.map( e => ({ curve : Parts.curve( e.curve, 3 ), start : e.start, end : e.end, tolerance : e.tolerance }) ),
            faces : shell.faces.map( ( f, i ) => ({
                surface : Parts.surface( f.surface ), sameSense : f.sameSense, name : faceNames?.[f.source] ?? f.name,
                loops : [...f.loops].sort( ( a, b ) => Number( b.outer ) - Number( a.outer ) ).map( l => l.edges.map( ( [e, forward] ) => {
                    // a seam has this face on both sides: its use along the edge is the left one, against it the right one
                    const E = entry( shell.edges, e ), side = E?.left == i && (forward || E.right != i) ? 0 : 1, pcurve = (E == null ? undefined : entry( E.pcurves, side ));
                    if (pcurve == null) throw new Error( `Parts.brep: face ${String( i )} uses edge ${String( e )}, which has no p-curve on that side` );
                    return { edge : e, forward, uv : Parts.curve( pcurve, 2 ) };
                } ) )
            }) )
        };
    }

    /**
     * A scene's surface back as the kernel's (homogeneous control points: each point times its weight, then the weight),
     * for a reader that evaluates it (`Eval.rationalSurfacePoint`) or splits it into patches (`Modify.decomposeSurfaceIntoBeziers`).
     *
     * @param s a surface of `SceneBrep`
     */
    public static toSurface( s : SceneSurface ) : NurbsSurfaceData {
        const rows : Array<Array<Array<number>>> = [];
        for (let i = 0; i < s.countU; i++) {
            const row : Array<Array<number>> = [];
            for (let j = 0; j < s.countV; j++) { const k = i * s.countV + j, w = num( s.weights, k ); row.push( [num( s.points, 3 * k ) * w, num( s.points, 3 * k + 1 ) * w, num( s.points, 3 * k + 2 ) * w, w] ); }
            rows.push( row );
        }
        return new NurbsSurfaceData( s.degreeU, s.degreeV, Array.from( s.knotsU ), Array.from( s.knotsV ), rows );
    }

    /**
     * A scene's curve back as the kernel's, homogeneous (`dim` coordinates times the weight, then the weight).
     *
     * @param c a curve of `SceneBrep` (an edge's, dim 3, or a use's (u, v) curve, dim 2)
     * @param dim its dimension
     */
    public static toCurve( c : SceneCurve, dim : number ) : NurbsCurveData {
        const pts : Array<Array<number>> = [];
        for (let i = 0; i < c.weights.length; i++) { const w = num( c.weights, i ), p : Array<number> = []; for (let j = 0; j < dim; j++) p.push( num( c.points, dim * i + j ) * w ); p.push( w ); pts.push( p ); }
        return new NurbsCurveData( c.degree, Array.from( c.knots ), pts );
    }

    // a NURBS curve of `dim` dimensions with plain arrays: its homogeneous points (dim + 1 numbers) divided by their weights
    private static curve( c : NurbsCurveData, dim : number ) : SceneCurve {
        const points : Array<number> = [], weights : Array<number> = [];
        for (const p of c.controlPoints) {
            const w = num( p, dim );
            weights.push( w );
            for (let j = 0; j < dim; j++) points.push( num( p, j ) / w );
        }
        return { degree : c.degree, knots : c.knots.slice(), points, weights };
    }

    // a NURBS surface with plain arrays, row u by row u
    private static surface( s : NurbsSurfaceData ) : SceneSurface {
        const points : Array<number> = [], weights : Array<number> = [];
        for (const row of s.controlPoints) for (const p of row) { const w = num( p, 3 ); weights.push( w ); points.push( num( p, 0 ) / w, num( p, 1 ) / w, num( p, 2 ) / w ); }
        return { degreeU : s.degreeU, degreeV : s.degreeV, countU : s.controlPoints.length, countV : s.controlPoints[0]?.length ?? 0, knotsU : s.knotsU.slice(), knotsV : s.knotsV.slice(), points, weights };
    }

    // line sets as one, each later set's indices offset past the earlier ones' vertices
    private static join( ...sets : Array<EdgeLines> ) : SceneLines {
        const pos : Array<number> = [], idx : Array<number> = [];
        for (const s of sets) {
            const base = pos.length / 3;
            for (const x of s.positions) pos.push( x );
            for (const i of s.indices) idx.push( base + i );
        }
        return { pos : Float32Array.from( pos ), idx : Uint32Array.from( idx ) };
    }
}
