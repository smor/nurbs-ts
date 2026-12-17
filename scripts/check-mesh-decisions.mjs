#!/usr/bin/env node
// "Exact geometry first" (AGENTS.md, Code conventions), held by a list that only shrinks (#570).
//
// A mesh is an output (display, printing, an analysis that needs one) or a search aid (seeds, bounding volumes, ray
// tests), never what decides the model. This check finds every function in src/ that uses a mesh (it names `TriMesh` or
// `MeshBVH`, or calls or names a tessellation) and asks that each one is either
//   - listed in scripts/mesh-decisions/, one file per function, `<source path>/<function>.txt`, holding one line: what the
//     function decides with the mesh, and the exact way to decide it instead; or
//   - exempt below (EXEMPT), by file or by function, each with its reason: the mesh is an output or a search aid there.
// It fails on a function that uses a mesh and is neither, and on a listed file whose function no longer uses a mesh (or no
// longer exists). The list only shrinks: a fix removes a file, and nobody adds one (AGENTS.md, Ratchets). The idea and the
// one-file-per-function layout come from tangency-labs/solidcraft, `xtask/mesh-decisions/README.md` (2026).
//
// A function is named as the source reads it: `name` for a function declaration or a `const name = (…) => …`, and
// `Class.method` for a method, getter or constructor (`Class.constructor`). A use inside a nested function or arrow that
// has no name of its own belongs to the named function around it. What counts as a use is read by TypeScript's parser
// and type checker (identifiers and their types, never comments or strings): an identifier whose type is a mesh
// (`TriMesh`, `MeshBVH`, `FaceTessellation`, or an array, union or promise of one), the names `TriMesh` and `MeshBVH`, and any
// identifier that contains "tessellat" (tessellate, tessellation, …).
//
//   node scripts/check-mesh-decisions.mjs              check src/ against scripts/mesh-decisions/
//   node scripts/check-mesh-decisions.mjs --list       print every function that uses a mesh, and how it is accounted for
//   node scripts/check-mesh-decisions.mjs --root <dir> the same on another tree (the spec's scratch copy)

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname, resolve, sep } from "node:path";
import ts from "typescript";

const args = process.argv.slice( 2 );
const rootAt = args.indexOf( "--root" );
const ROOT = rootAt >= 0 ? resolve( args[rootAt + 1] ) : resolve( dirname( new URL( import.meta.url ).pathname ), ".." );
const LIST = args.includes( "--list" );
const DECISIONS = join( ROOT, "scripts", "mesh-decisions" );

// Where a mesh is an output or a search aid, not a decision. A key is a source path (the whole file) or
// `<source path>#<function>`; the value is the reason, shown by --list. Narrow an entry rather than widen it.
export const EXEMPT = {
    // the mesh files themselves stay independent of NURBS (AGENTS.md, Layers), and the pure mesh makers: whole files
    "src/solid/TriMesh.ts": "the mesh type itself",
    "src/solid/MeshBVH.ts": "the mesh's bounding volume hierarchy itself (a search aid)",
    "src/solid/Makeable.ts": "checks that an output mesh can be printed (closed, manifold, walls): an analysis that needs a mesh",
    "src/geom/NurbsCurve.ts": "makes a polyline of a curve for display",
    "src/geom/NurbsSurface.ts": "makes the output mesh of a surface",
    "src/solid/ShellMesher.ts": "makes the output mesh of a shell (its pinches included, so that the mesh stays closed)",
    // making output meshes from the exact geometry
    "src/solid/Brep.ts#BrepSolid.tessellate": "makes the solid's output mesh",
    "src/solid/Brep.ts#BrepSolid.tessellation": "makes the solid's output mesh",
    "src/solid/Brep.ts#FaceMesher.mesh": "makes a face's output mesh",
    "src/solid/Brep.ts#Welder.id": "welds the output mesh's vertices",
    "src/solid/BrepShell.ts#ShellBuilder.solid": "hands over the mesh made with the shell (an output, and the operand's search mesh)",
    "src/solid/Extrusion.ts#Extrusion.mesh": "makes an extrusion's output mesh",
    "src/solid/Extrusion.ts#Extrusion.shell": "makes an extrusion's output mesh",
    "src/solid/Extrusion.ts#Extrusion.solid": "makes an extrusion's output mesh with its shell",
    "src/solid/ProfileSweep.ts#ProfileSweep.mesh": "makes a sweep's output mesh",
    "src/solid/ProfileSweep.ts#ProfileSweep.shell": "makes a sweep's output mesh",
    "src/solid/ProfileSweep.ts#ProfileSweep.build": "makes a sweep's output mesh with its shell",
    "src/solid/Shell.ts#Shell.openVessel": "makes a shell's output mesh",
    "src/solid/Shell.ts#Shell.sheet": "makes a shell's output mesh",
    "src/solid/Shell.ts#Shell.tube": "makes a shell's output mesh",
    "src/recipes/Appliance.ts#ApplianceRecipe.build": "makes the recipe's output mesh",
    "src/recipes/FreeformVessel.ts#FreeformVesselRecipe.build": "makes the recipe's output mesh",
    "src/recipes/SweptObjects.ts#SweptObjectsRecipe.finish": "makes the recipe's output mesh",
    "src/recipes/SweptObjects.ts#SweptObjectsRecipe.knotPipe": "makes the recipe's output mesh",
    "src/recipes/SweptObjects.ts#SweptObjectsRecipe.ribbonKnot": "makes the recipe's output mesh",
    "src/recipes/SweptObjects.ts#SweptObjectsRecipe.twistedRing": "makes the recipe's output mesh",
    // implicit solids have no B-rep: their mesh is the model by design (a lattice, a grown or thickened sheet), and goes out as STL
    "src/solid/Implicit.ts#Implicit.boxTree": "a box tree over a mesh: a search aid for the distance field",
    "src/solid/Implicit.ts#Implicit.infill": "fills a print mesh with a lattice: an implicit solid, which has no B-rep",
    "src/solid/Implicit.ts#Implicit.mesh": "meshes an implicit solid, which has no B-rep",
    "src/solid/Implicit.ts#Implicit.meshDistance": "the distance field of a mesh, for an implicit solid, which has no B-rep",
    "src/solid/Implicit.ts#Implicit.pseudonormals": "the sign of a mesh's distance field, for an implicit solid",
    "src/solid/Implicit.ts#Implicit.relax": "smooths an implicit solid's output mesh",
    "src/solid/Growth.ts#Growth.disc": "grows an implicit solid, which has no B-rep",
    "src/solid/Growth.ts#Growth.grow": "grows an implicit solid from a mesh's distance field: the mesh is the model here, by design",
    "src/solid/Growth.ts#Growth.rectangle": "grows an implicit solid, which has no B-rep",
    "src/solid/Growth.ts#Growth.thicken": "thickens a sheet into an implicit solid, which has no B-rep",
    "src/model/Model.ts#Model.lattice": "a lattice infill: an implicit solid, which has no B-rep",
    "src/model/Model.ts#Model.latticeVerdict": "judges a lattice, which is a mesh by design, for printing",
    // the engine, the model and the views: meshes handed on, drawn, exported, or checked for printing
    "src/engine/Meshes.ts": "packs output meshes for the drawing and writes STL",
    "src/model/Graph.ts#Graph.valuesOf": "hands output meshes to the view",
    "src/model/Graph.ts#Graph.exportMesh": "exports the output mesh",
    "src/model/Graph.ts#Graph.withMesh": "hands an output mesh on with its result",
    "src/model/Graph.ts#Graph.isClosed": "checks that an output mesh is closed, for printing: an analysis that needs a mesh",
    "src/model/Graph.ts#Graph.clearance": "hands the search meshes to Clearance, which measures on the exact shells",
    "src/model/Graph.ts#Graph.closestApproach": "hands the search meshes to Clearance, which measures on the exact shells",
    "src/model/Model.ts#Model.evaluate": "hands output meshes between the steps of a rebuild",
    "src/model/Model.ts#Model.transform": "moves an output mesh with its part",
    "src/model/Model.ts#Model.solidVerdict": "checks the output mesh for printing (closed, makeable): an analysis that needs a mesh",
    "src/model/WireValues.ts#WireValues.mapped": "a wire's value can be an output mesh, shown as it is",
    "src/model/WireValues.ts#WireValues.tessellate": "a wire's value can be an output mesh, shown as it is",
    "src/model/WireValues.ts#WireValues.triangles": "a wire's value can be an output mesh, shown as it is",
    "src/view/Inspect.ts#Inspect.brep": "draws the display mesh in the inspector",
    "src/view/Inspect.ts#Inspect.exactFaces": "draws the display mesh in the inspector",
    "src/view/Inspect.ts#Inspect.mesh": "draws the display mesh in the inspector",
    "src/view/Inspect.ts#Inspect.meshLayer": "draws the display mesh in the inspector",
    "src/view/Inspect.ts#Inspect.thickness": "shows the wall thickness of the display mesh, for printing: an analysis that needs a mesh",
    // search aids inside exact algorithms
    "src/solid/BrepBoolean.ts#BrepBoolean.seamSides": "the side of a seam is decided on the exact faces; the region's triangles only pick where to step from",
    "src/solid/Clearance.ts#Clearance.tree": "a box tree over the mesh: a search aid for the exact closest points",
    "src/solid/Clearance.ts#Clearance.treeOf": "a box tree over the mesh: a search aid for the exact closest points",
    "src/solid/Clearance.ts#BoxTree.constructor": "a box tree over the mesh: a search aid for the exact closest points",
    "src/solid/Clearance.ts#Clearance.moved": "moves a search mesh with its body; it decides nothing itself",
};

const isUse = name => name === "TriMesh" || name === "MeshBVH" || /tessellat/i.test( name );

function sources( dir ) {
    const out = [];
    if (!existsSync( dir )) return out;
    for (const e of readdirSync( dir )) {
        const p = join( dir, e );
        if (statSync( p ).isDirectory()) out.push( ...sources( p ) );
        else if (/\.tsx?$/.test( e ) && !/\.d\.ts$/.test( e )) out.push( p );
    }
    return out;
}

const posix = p => p.split( sep ).join( "/" );

// the named function a node sits in, as `name` or `Class.method`, or null at the top level of a file
function named( node ) {
    const nameOf = n => n && (ts.isIdentifier( n ) || ts.isStringLiteral( n ) || ts.isPrivateIdentifier( n )) ? n.text : null;
    for (let n = node.parent; n; n = n.parent) {
        if (ts.isFunctionDeclaration( n ) && n.name) return n.name.text;
        if (ts.isMethodDeclaration( n ) || ts.isGetAccessor( n ) || ts.isSetAccessor( n ) || ts.isConstructorDeclaration( n ) || ts.isPropertyDeclaration( n )) {
            const cls = n.parent && (ts.isClassDeclaration( n.parent ) || ts.isClassExpression( n.parent )) && n.parent.name ? n.parent.name.text : null;
            const m = ts.isConstructorDeclaration( n ) ? "constructor" : nameOf( n.name );
            if (m === null) continue;
            if (ts.isPropertyDeclaration( n ) && !(n.initializer && (ts.isArrowFunction( n.initializer ) || ts.isFunctionExpression( n.initializer )))) continue;
            return cls ? cls + "." + m : m;
        }
        if (ts.isVariableDeclaration( n ) && ts.isIdentifier( n.name ) && n.initializer && (ts.isArrowFunction( n.initializer ) || ts.isFunctionExpression( n.initializer ))) {
            // a named arrow nested in another named function belongs to the outer one, which a reader looks for
            const outer = named( n );
            return outer ?? n.name.text;
        }
    }
    return null;
}

// the mesh types: a value of one of these (or an array, a union or a promise of one) is a mesh in hand
const MESH_TYPES = new Set( [ "TriMesh", "MeshBVH", "FaceTessellation" ] );
function isMeshType( checker, type, depth = 0 ) {
    if (depth > 3) return false;
    const sym = type.aliasSymbol ?? type.getSymbol();
    if (sym && MESH_TYPES.has( sym.getName() )) return true;
    if (type.isUnionOrIntersection()) return type.types.some( t => isMeshType( checker, t, depth + 1 ) );
    // Array<TriMesh>, ReadonlyArray<…>, Promise<…>: the type arguments of a generic reference
    const args = type.flags & ts.TypeFlags.Object && type.objectFlags & ts.ObjectFlags.Reference ? checker.getTypeArguments( type ) : [];
    return args.some( t => isMeshType( checker, t, depth + 1 ) );
}

/**
 * Every function of the tree that uses a mesh: a map from `<source path>/<function>` to its source path and name. A use
 * is read by TypeScript's type checker, so a mesh reached through a property (`r.mesh.containsPoint( p )`) or a call
 * (`Clearance.tree( m )`) counts as much as one named by its type.
 */
export function meshUses( root = ROOT ) {
    const uses = new Map();
    const files = sources( join( root, "src" ) );
    const program = ts.createProgram( files, { target : ts.ScriptTarget.ES2020, module : ts.ModuleKind.NodeNext, moduleResolution : ts.ModuleResolutionKind.NodeNext,
        strict : true, skipLibCheck : true, noEmit : true, types : [] } );
    const checker = program.getTypeChecker();
    for (const file of files) {
        const sf = program.getSourceFile( file );
        if (!sf) continue;
        const path = posix( relative( root, file ) );
        const visit = node => {
            if (ts.isImportDeclaration( node ) || ts.isExportDeclaration( node )) return;
            if (ts.isIdentifier( node )) {
                let use = isUse( node.text );
                if (!use) {
                    try { use = isMeshType( checker, checker.getTypeAtLocation( node ) ); } catch { use = false; }
                }
                if (use) {
                    const fn = named( node );
                    // a use outside any function (a type alias, a top-level constant) decides nothing by itself
                    if (fn !== null) uses.set( path + "/" + fn, { path, fn } );
                }
            }
            ts.forEachChild( node, visit );
        };
        visit( sf );
    }
    return uses;
}

/** The functions listed in scripts/mesh-decisions/: a map from `<source path>/<function>` to the file's one line. */
export function listed( root = ROOT ) {
    const out = new Map(), dir = join( root, "scripts", "mesh-decisions" );
    const walk = d => {
        if (!existsSync( d )) return;
        for (const e of readdirSync( d )) {
            const p = join( d, e );
            if (statSync( p ).isDirectory()) walk( p );
            else if (e.endsWith( ".txt" )) out.set( posix( relative( dir, p ) ).replace( /\.txt$/, "" ), readFileSync( p, "utf8" ).trim() );
        }
    };
    walk( dir );
    return out;
}

const exemptReason = ( path, fn ) => EXEMPT[path + "#" + fn] ?? EXEMPT[path] ?? null;

/** The check: what fails, as lines naming the function or the stale file. Empty when the tree holds the rule. */
export function check( root = ROOT ) {
    const uses = meshUses( root ), list = listed( root ), errors = [];
    for (const [ key, { path, fn } ] of uses) {
        if (list.has( key ) || exemptReason( path, fn ) !== null) continue;
        errors.push( `${path}: ${fn} uses a mesh and is not listed: it decides with a mesh? Decide on the exact geometry instead. ` +
            `If the mesh is only an output or a search aid there, exempt it in scripts/check-mesh-decisions.mjs with its reason. ` +
            `Never add a file to scripts/mesh-decisions/.` );
    }
    for (const [ key, line ] of list) {
        if (!uses.has( key )) errors.push( `scripts/mesh-decisions/${key}.txt is stale: ${key.replace( /\/([^/]+)$/, ": $1" )} no longer uses a mesh (or no longer exists). Delete the file: the list only shrinks.` );
        else if (line === "" || line.includes( "\n" )) errors.push( `scripts/mesh-decisions/${key}.txt must hold one line: what the function decides with the mesh, and the exact way instead.` );
    }
    for (const key of Object.keys( EXEMPT )) {
        const [ path, fn ] = key.split( "#" );
        const live = fn === undefined ? [ ...uses.values() ].some( u => u.path === path ) : uses.has( path + "/" + fn );
        if (!live) errors.push( `scripts/check-mesh-decisions.mjs: the exemption "${key}" names nothing that uses a mesh any more. Remove it.` );
    }
    return errors;
}

if (resolve( process.argv[1] ?? "" ) === resolve( new URL( import.meta.url ).pathname )) {
    if (LIST) {
        const uses = meshUses(), list = listed();
        for (const [ key, { path, fn } ] of [ ...uses ].sort( ( a, b ) => a[0] < b[0] ? -1 : 1 ))
            console.log( `${list.has( key ) ? "DECIDES" : exemptReason( path, fn ) !== null ? "exempt " : "UNKNOWN"}  ${key}${list.has( key ) ? "  " + list.get( key ) : ""}` );
    }
    const errors = check();
    if (errors.length) {
        for (const e of errors) console.error( "mesh-decisions: " + e );
        process.exit( 1 );
    }
    console.log( `mesh-decisions: ${listed().size} functions still decide with a mesh (scripts/mesh-decisions/); the list only shrinks` );
}
