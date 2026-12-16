#!/usr/bin/env node
// Turns every `freeform/vessel` node into a sketch of the vessel's half-section wired into "Revolve profile" (#416): the
// node keeps its id (now the revolve, so what reads the vessel, its looks and the outputs, still reads it) and its
// label; the sketch is a new node `<id>_section` (scripts/vessel-sketch.mjs), with the parameters H and D at the
// vessel's real size. The section is one closed region: the cavity stops at the rim instead of running above it, and
// the hollow foot at the base, so the solid is one exact revolve with no Boolean.
//
//     node scripts/convert-vessels.mjs [--check] <file.json> ...
//
// It reads graph documents (version 2), their components' nodes too. A vessel whose points are wired instead of
// written cannot be converted and is refused by name, and so is a document where a face or edge pattern (a round's
// edges, a shell's open faces) names one of a vessel's faces: the old faces (`<id>/body.*`, `<id>/cavity.*`,
// `<id>/foot.*`, or `<id>.*` with no cavity) have no counterpart on the one revolve, so the pattern is the author's to
// rewrite. `--check` writes nothing and exits with 1 when a file would
// change (for a gate). Files are rewritten in place, with the indentation they had.
//
// The formats are a draft until milestone 2 closes (#229): `freeform/vessel` is removed with this conversion.

import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import * as lib from "../dist/index.js";
import { jsonText } from "./json-text.mjs";
import { parsePoints, vesselSketch } from "./vessel-sketch.mjs";

// what the removed node took for an input left out (its registry's defaults on main 47eebdd); an input written empty
// ("") stays empty: no cavity, no foot
const DEFAULTS = { outer : "30 0; 40 12; 46 30; 40 50; 44 60", cavity : "26 5; 36 14; 42 30; 36 50; 40 63", foot : "" };

// each face or edge pattern in a document: every graph's nodes, their inputs of the kind "text" that a round or a
// shell reads as names (the registry's), as [where, the pattern, the graph's nodes]
function patterns( doc, where ) {
    const graphs = [[where, doc.nodes ?? {}], ...Object.entries( doc.components ?? {} ).map( ([name, c]) => [`${where}, component "${name}"`, c.nodes ?? {}] )];
    const out = [];
    for (const [w, nodes] of graphs)
        for (const [id, node] of Object.entries( nodes )) {
            const t = Object.hasOwn( lib.Graph.REGISTRY, node?.type ) ? lib.Graph.REGISTRY[node.type] : null;
            if (t == null || t.outputs?.solid == null) continue;
            for (const [k, port] of Object.entries( t.inputs ))
                if (port.kind == "text" && typeof node.in?.[k] == "string") out.push( [`${w}: "${id}.${k}"`, node.in[k], nodes] );
        }
    return out;
}

// the feature paths a graph's patterns could name a vessel's old faces by: each vessel's id with the leaves it compiled
// to (`v`, `v/body`, `v/cavity`, `v/foot`), and through an instance of a component of the document, the instance's id
// before the paths inside it (a component met again on the way is not followed twice)
const LEAVES = ["", "/body", "/cavity", "/foot"];
function vesselPaths( nodes, comps, seen = new Set() ) {
    const out = [];
    for (const [id, node] of Object.entries( nodes )) {
        if (node?.type == "freeform/vessel") for (const leaf of LEAVES) out.push( id + leaf );
        const use = node?.type == "component" && typeof node.use == "string" && node.use.startsWith( "#" ) ? node.use.slice( 1 ) : null;
        if (use == null || !Object.hasOwn( comps, use ) || seen.has( use )) continue;
        for (const p of vesselPaths( comps[use].nodes ?? {}, comps, new Set( [...seen, use] ) )) out.push( `${id}/${p}` );
    }
    return out;
}

// the vessel path a pattern names, or null: a term whose path ("a/b" before the first "."), read as the engine reads
// it ("*" for any run of characters), matches one; a path that is "*" alone selects every face and still reads after
// the conversion
function named( pattern, paths ) {
    for (const term of pattern.split( /[|,]/ )) {
        const dot = term.indexOf( "." ), path = (dot < 0 ? term : term.slice( 0, dot )).trim();
        if (path == "" || path == "*") continue;
        const re = lib.Model.pattern( path ), hit = paths.find( p => re.test( p ) );
        if (hit != null) return hit;
    }
    return null;
}

/** The sketch node's id for a vessel's id. */
export const sectionId = ( id ) => `${id}_section`;

// one graph's nodes (and its view), converted in place; the number of vessels converted
export function convertNodes( nodes, view, where ) {
    let n = 0;
    for (const [id, node] of Object.entries( nodes )) {
        if (node?.type != "freeform/vessel") continue;
        const field = ( k ) => {
            const v = node.in?.[k] ?? DEFAULTS[k];
            if (v != null && typeof v != "string") throw new Error( `${where}: the vessel "${id}" has its ${k} wired or not text; write its points to convert it` );
            if (typeof v == "string" && v.trim().startsWith( "@" )) throw new Error( `${where}: the vessel "${id}" has its ${k} wired; write its points to convert it` );
            return parsePoints( v );
        };
        const sid = sectionId( id );
        if (nodes[sid] != null) throw new Error( `${where}: "${sid}", the id the vessel "${id}"'s section would take, is used` );
        const sketch = vesselSketch( field( "outer" ), field( "cavity" ), field( "foot" ) );
        nodes[sid] = { type : "sketch", label : "section", sketch };
        nodes[id] = { type : "profile/revolve", ...(node.label != null ? { label : node.label } : {}), in : { region : `@${sid}.regions` } };
        const at = view?.nodes?.[id];
        if (at != null) view.nodes[sid] = { x : at.x - 560, y : at.y };
        n++;
    }
    return n;
}

/**
 * A document converted in place; the number of vessels converted. An instance that pins a component of the document
 * by its hash (`use: "#name"`, `hash`) and matched it before is pinned to the converted component; a pin that was
 * already stale stays as it was.
 */
export function convertDocument( doc, where = "document" ) {
    const comps = doc.components ?? {};
    const instances = [doc.nodes ?? {}, ...Object.values( comps ).map( c => c.nodes ?? {} )].flatMap( nodes => Object.values( nodes ) )
        .filter( x => x?.type == "component" && typeof x.use == "string" && x.use.startsWith( "#" ) && typeof x.hash == "string" );
    for (const [w, p, nodes] of patterns( doc, where )) {
        const hit = named( p, vesselPaths( nodes, comps ) );
        if (hit != null) throw new Error( `${w} is ${JSON.stringify( p )}, which names faces of the vessel "${hit.replace( /\/(body|cavity|foot)$/, "" )}"; the converted vessel's faces are named after its section's curves, so rewrite it before converting` );
    }
    const pinned = instances.filter( x => comps[x.use.slice( 1 )] != null && x.hash == lib.Graph.hash( comps[x.use.slice( 1 )] ) );
    let n = convertNodes( doc.nodes ?? {}, doc.view, where );
    for (const [name, c] of Object.entries( comps )) n += convertNodes( c.nodes ?? {}, c.view, `${where}, component "${name}"` );
    // refreshed until nothing moves: a pin inside a component changes that component's hash, so a pin on it (outside,
    // or in another component) is refreshed on a later pass; one pass per level of nesting, at most one per component
    for (let pass = 0; pass <= Object.keys( comps ).length; pass++) {
        let moved = false;
        for (const x of pinned) {
            const h = lib.Graph.hash( comps[x.use.slice( 1 )] );
            if (x.hash != h) { x.hash = h; moved = true; }
        }
        if (!moved) break;
    }
    return n;
}

if (process.argv[1] && import.meta.url.endsWith( process.argv[1].split( "/" ).pop() )) {
    const args = process.argv.slice( 2 ), check = args.includes( "--check" ), files = args.filter( a => !a.startsWith( "--" ) );
    if (files.length == 0 || args.some( a => a.startsWith( "--" ) && a != "--check" )) {
        console.error( "usage: node scripts/convert-vessels.mjs [--check] <file.json> ..." );
        process.exit( 2 );
    }
    let changed = 0;
    for (const f of files) {
        const text = readFileSync( f, "utf8" ), doc = JSON.parse( text );
        const n = convertDocument( doc, f );
        if (n == 0) { console.log( `${f}: no vessel` ); continue; }
        changed++;
        if (check) { console.log( `${f}: ${n} vessel(s) to convert` ); continue; }
        // the indentation it had
        const indent = /^\{\n( +)"/.exec( text )?.[1].length ?? 1;
        // written beside it in a file of its own (created, never taken over), read back, then renamed over it, unless
        // the file changed since it was read: a failed or raced write never leaves a half or a lost document
        const out = jsonText( doc, indent ), tmp = `${f}.converting-${process.pid}`;
        let mine = false;
        try {
            writeFileSync( tmp, out, { flag : "wx" } );
            mine = true;
            JSON.parse( readFileSync( tmp, "utf8" ) );
            if (readFileSync( f, "utf8" ) != text) throw new Error( `${f} changed while it was converted; nothing written, run again` );
            renameSync( tmp, f );
            mine = false;
        } finally {
            if (mine) rmSync( tmp, { force : true } );
        }
        console.log( `${f}: ${n} vessel(s) converted` );
    }
    if (check && changed > 0) process.exit( 1 );
}
