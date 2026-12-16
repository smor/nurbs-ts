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
// shell reads as names (the registry's), as [where, the pattern]
function patterns( doc, where ) {
    const graphs = [[where, doc.nodes ?? {}], ...Object.entries( doc.components ?? {} ).map( ([name, c]) => [`${where}, component "${name}"`, c.nodes ?? {}] )];
    const out = [];
    for (const [w, nodes] of graphs)
        for (const [id, node] of Object.entries( nodes )) {
            const t = lib.Graph.REGISTRY[node?.type];
            if (t == null || t.outputs?.solid == null) continue;
            for (const [k, port] of Object.entries( t.inputs ))
                if (port.kind == "text" && typeof node.in?.[k] == "string") out.push( [`${w}: "${id}.${k}"`, node.in[k]] );
        }
    return out;
}

// whether a pattern names a face of the node `id` by its id: a term whose path ("a/b" before the first ".") has a
// segment that is the id itself (a glob such as "*" names no node and still reads after the conversion)
const names = ( pattern, id ) => pattern.split( /[|,]/ ).some( term => {
    const dot = term.indexOf( "." );
    return (dot < 0 ? term : term.slice( 0, dot )).split( "/" ).some( seg => seg.trim() == id );
} );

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
    const vessels = [doc.nodes ?? {}, ...Object.values( comps ).map( c => c.nodes ?? {} )]
        .flatMap( nodes => Object.entries( nodes ).filter( ([, x]) => x?.type == "freeform/vessel" ).map( ([id]) => id ) );
    for (const [w, p] of patterns( doc, where ))
        for (const id of vessels)
            if (names( p, id )) throw new Error( `${w} is ${JSON.stringify( p )}, which names a face of the vessel "${id}"; the converted vessel's faces are named after its section's curves, so rewrite it before converting` );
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
        // written beside it, read back, then renamed over it: a failed write never leaves a half document
        const out = jsonText( doc, indent ), tmp = `${f}.converting`;
        try {
            writeFileSync( tmp, out );
            JSON.parse( readFileSync( tmp, "utf8" ) );
            renameSync( tmp, f );
        } catch (e) {
            rmSync( tmp, { force : true } );
            throw e;
        }
        console.log( `${f}: ${n} vessel(s) converted` );
    }
    if (check && changed > 0) process.exit( 1 );
}
