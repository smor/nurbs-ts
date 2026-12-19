// The node editor while you change it (#629): `npm run editor:dev`. Serves the editor on http://localhost:5173 (PORT to
// change it; the next free port when it is taken) and keeps the open pages in step with the code:
//
// * a change under editor/, src/ or packages/draw-three/src/ rebuilds the bundle (unminified, React's development
//   build, source maps inline, so DevTools shows the TypeScript files), and the pages reload once it is ready;
// * a change under packages/sketch/src/ or packages/constraints/src/ first rebuilds those packages' bundled copies
//   (build/lib, what the bundle takes for nurbs-ts/sketch and nurbs-ts/constraints: scripts/bundle-alias.cjs), then
//   the bundle;
// * a failed build leaves the last good page served, and shows its error over the page until a build succeeds;
// * TypeScript checks the editor in the background (esbuild only strips the types); its errors show in the terminal
//   and in a bar at the top of the page, and never stop a reload. `--no-types` turns it off.
//
// A reload keeps the document being edited: the page drops a #g= link from its address before reloading, as the
// document is by then in the browser's autosave (editor/storage.ts); otherwise the link's graph would come back over
// the edits. `--open` opens the page in the browser. EDITOR_START=<graph.json> opens on a document, as `npm run editor`.
// Nothing is written to disk but build/lib and the packages' dist/.
import { context } from "esbuild";
import { PACKAGE_ALIAS } from "../scripts/bundle-alias.mjs";
import { existsSync, readFileSync, watch } from "node:fs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import url from "node:url";

const here = path.dirname( url.fileURLToPath( import.meta.url ) );
const root = path.resolve( here, ".." );
/** How long the watcher waits after the last change before it rebuilds, in ms (an editor's save touches several files). */
const SETTLE_MS = 80;
/** How many ports after the asked one are tried when it is taken. */
const PORT_TRIES = 10;
// the worker's source is put into the page's bundle after each build, in place of this string
const WORKER_MARK = "__EDITOR_DEV_WORKER_SOURCE__";
/** What rebuilds build/lib from the packages' sources (the first steps of `npm run build`). */
const PACKAGES_COMMAND = "npx tsc -b packages/constraints packages/sketch && node scripts/bundle-packages.mjs";

// the page's side: reload after a good build (dropping a #g= link first), the error of a failed build over the page,
// TypeScript's errors in a bar at the top
const CLIENT = `<script>(() => {
  const es = new EventSource("/events");
  const panel = (id, css) => { let d = document.getElementById(id); if (d == null) { d = document.createElement("pre"); d.id = id; d.style.cssText = "position:fixed;left:0;right:0;max-height:40vh;overflow:auto;margin:0;padding:8px 12px;font:12px/1.4 ui-monospace,monospace;z-index:99999;white-space:pre-wrap;" + css; document.body.appendChild(d); } return d; };
  es.addEventListener("reload", () => { if (/[#&]g=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search); location.reload(); });
  es.addEventListener("failed", e => { panel("dev-error", "bottom:0;background:#300;color:#fdd").textContent = "editor:dev: the build failed, the page is the last good one\\n\\n" + JSON.parse(e.data); });
  es.addEventListener("types", e => {
    const text = JSON.parse(e.data);
    if (text === "") { document.getElementById("dev-types")?.remove(); return; }
    const d = panel("dev-types", "top:0;background:#fff4c2;color:#4a3b00;border-bottom:1px solid #d9c36a;cursor:pointer");
    d.title = "TypeScript's errors (the page still runs). Click to hide until the next check.";
    d.onclick = () => d.remove();
    d.textContent = "editor:dev: TypeScript\\n" + text;
  });
})();</script>`;

/**
 * Starts the dev server.
 * @param opts all optional: `port` (0 for any free one), `open`, `types` (false: no TypeScript check), `log`
 *   (console.log by default), and for the tests `watch` (folders that rebuild the bundle), `packages`
 *   (`{ dirs, command }`: folders that run `command` before the bundle), `entries` (`{ main, worker }`), `tsconfig`
 * @returns `{ port, url, page(), close() }` once the first build is done and the server listens
 */
export async function start( opts = {} ) {
    const log = opts.log ?? console.log;
    const watchDirs = opts.watch ?? ["editor", "src", "packages/draw-three/src"].map( d => path.join( root, d ) );
    const packages = opts.packages ?? { dirs : ["packages/sketch/src", "packages/constraints/src"].map( d => path.join( root, d ) ), command : PACKAGES_COMMAND };
    const entries = opts.entries ?? { main : path.join( here, "main.tsx" ), worker : path.join( here, "worker.ts" ) };
    const html0 = readFileSync( path.join( here, "index.html" ), "utf8" );

    // the bundled packages are made by `npm run build`; a fresh checkout has none yet
    if (opts.packages == null && !existsSync( PACKAGE_ALIAS["nurbs-ts/sketch"] )) {
        log( "editor:dev: build/lib is missing, building the packages once (npm run build makes it too)" );
        const r = await run( PACKAGES_COMMAND );
        if (r.code != 0) throw new Error( "editor:dev: could not build the packages:\n" + r.out + "\nRun `npm run build` once, then `npm run editor:dev`." );
    }

    const common = { alias : PACKAGE_ALIAS, bundle : true, minify : false, write : false, target : "es2020", logLevel : "silent", sourcemap : "inline" };
    const worker = await context( { ...common, entryPoints : [entries.worker], format : "iife" } );
    const main = await context( {
        ...common, entryPoints : [entries.main], format : "iife", jsx : "automatic", loader : { ".css" : "text" },
        define : { WORKER_SOURCE : JSON.stringify( WORKER_MARK ), "process.env.NODE_ENV" : '"development"',
            START_DOC : JSON.stringify( process.env.EDITOR_START ? readFileSync( process.env.EDITOR_START, "utf8" ) : "" ) },
    } );

    let html = "", failed = "", types = "", building = null, again = false, packagesDue = false;
    const clients = new Set();
    const send = ( event, data ) => { for (const c of clients) c.write( `event: ${event}\ndata: ${JSON.stringify( data )}\n\n` ); };

    async function rebuild() {
        if (building) { again = true; return building; }
        building = (async () => {
            const t = performance.now();
            try {
                if (packagesDue) {
                    packagesDue = false;
                    const r = await run( packages.command );
                    if (r.code != 0) throw { errors : [{ text : "the packages did not build (" + packages.command + "):\n" + r.out }] };
                }
                const [w, m] = await Promise.all( [worker.rebuild(), main.rebuild()] );
                const js = m.outputFiles[0].text.split( JSON.stringify( WORKER_MARK ) ).join( JSON.stringify( w.outputFiles[0].text ) ).replace( /<\/script/gi, "<\\/script" );
                const page = html0.replace( "<!--BUNDLE-->", () => "<script>" + js + "</script>" + CLIENT );
                const first = html === "";
                html = page; failed = "";
                log( `editor:dev: built in ${Math.round( performance.now() - t )} ms (${(page.length / 1024).toFixed( 0 )} KB)` );
                if (!first) send( "reload", "" );
            } catch (e) {
                failed = (e.errors ?? []).map( x => `${x.location ? `${x.location.file}:${x.location.line}:${x.location.column}: ` : ""}${x.text}` ).join( "\n" ) || String( e );
                log( "editor:dev: the build failed\n" + failed );
                send( "failed", failed );
            }
        })();
        await building;
        building = null;
        if (again) { again = false; await rebuild(); }
    }

    await rebuild();
    if (html === "") { await Promise.all( [worker.dispose(), main.dispose()] ); throw new Error( "editor:dev: the first build failed\n" + failed ); }

    let timer = null;
    const changed = () => { clearTimeout( timer ); timer = setTimeout( () => void rebuild(), SETTLE_MS ); };
    const ignored = ( file ) => file == null || file.startsWith( "dist" ) || file.endsWith( "~" ) || /(^|[/\\])\./.test( file );
    const watchers = [
        ...watchDirs.map( d => watch( d, { recursive : true }, ( _e, file ) => { if (!ignored( file )) changed(); } ) ),
        ...packages.dirs.map( d => watch( d, { recursive : true }, ( _e, file ) => { if (!ignored( file )) { packagesDue = true; changed(); } } ) ),
    ];

    // TypeScript, in the background: `tsc --watch` prints a block of errors then "Found N errors. Watching for file changes."
    let tsc = null;
    if (opts.types !== false) {
        const tsconfig = opts.tsconfig ?? path.join( here, "tsconfig.json" );
        tsc = spawn( process.execPath, [path.join( root, "node_modules/typescript/bin/tsc" ), "-p", tsconfig, "--watch", "--noEmit", "--preserveWatchOutput", "--pretty", "false"], { cwd : root } );
        let buf = "";
        tsc.stdout.on( "data", ( chunk ) => {
            buf += chunk;
            let m;
            while ((m = /Found (\d+) errors?\. Watching for file changes\.\r?\n/.exec( buf )) != null) {
                const block = buf.slice( 0, m.index ).split( /\r?\n/ ).filter( l => /error TS\d+/.test( l ) ).map( l => l.replace( /^.*?(\S+\(\d+,\d+\): error)/, "$1" ) );
                buf = buf.slice( m.index + m[0].length );
                const text = block.map( l => path.isAbsolute( l ) ? path.relative( root, l ) : l ).join( "\n" );
                if (text != types) log( text ? `editor:dev: TypeScript, ${m[1]} error${m[1] == "1" ? "" : "s"}:\n${text}` : "editor:dev: TypeScript, no errors" );
                types = text;
                send( "types", types );
            }
        } );
    }

    const server = createServer( ( req, res ) => {
        const u = new URL( req.url ?? "/", "http://localhost" );
        if (u.pathname === "/events") {
            res.writeHead( 200, { "Content-Type" : "text/event-stream", "Cache-Control" : "no-cache", Connection : "keep-alive" } );
            res.write( ": editor:dev\n\n" );
            if (failed) res.write( `event: failed\ndata: ${JSON.stringify( failed )}\n\n` );
            if (types) res.write( `event: types\ndata: ${JSON.stringify( types )}\n\n` );
            clients.add( res );
            req.on( "close", () => clients.delete( res ) );
            return;
        }
        if (u.pathname === "/" || u.pathname === "/index.html") {
            res.writeHead( 200, { "Content-Type" : "text/html; charset=utf-8", "Cache-Control" : "no-store" } );
            res.end( html );
            return;
        }
        res.writeHead( 404 ).end();
    } );
    const port = await listen( server, opts.port ?? 5173, log );
    const address = `http://localhost:${port}/`;
    const dirs = [...watchDirs, ...packages.dirs].map( d => path.relative( root, d ) || d ).join( ", " );
    log( `editor:dev: ${address} (watching ${dirs}${tsc ? "; TypeScript in the background" : ""})` );
    if (opts.open) spawn( process.platform == "darwin" ? "open" : process.platform == "win32" ? "explorer" : "xdg-open", [address], { stdio : "ignore", detached : true } ).unref();

    return {
        port, url : address,
        /** The page as served now (the last good build). */
        page : () => html,
        async close() {
            clearTimeout( timer );
            for (const w of watchers) w.close();
            for (const c of clients) c.end();
            tsc?.kill();
            await new Promise( r => server.close( r ) );
            await Promise.all( [worker.dispose(), main.dispose()] );
        },
    };
}

/** Listens on `port`, or on the next free one of PORT_TRIES (0: any free port); resolves with the port taken. */
function listen( server, port, log ) {
    return new Promise( ( resolve, reject ) => {
        let tries = 0;
        const attempt = ( p ) => {
            server.once( "error", ( e ) => {
                if (e.code == "EADDRINUSE" && port != 0 && ++tries < PORT_TRIES) { log( `editor:dev: port ${p} is taken, trying ${p + 1}` ); attempt( p + 1 ); }
                else reject( e.code == "EADDRINUSE" ? new Error( `editor:dev: ports ${port} to ${p} are taken; set PORT` ) : e );
            } );
            server.listen( p, "127.0.0.1", () => resolve( server.address().port ) );
        };
        attempt( port );
    } );
}

/** Runs a shell command in the repository; resolves with its exit code and its output, both streams. */
function run( command ) {
    return new Promise( ( resolve ) => {
        const child = spawn( command, { cwd : root, shell : true } );
        let out = "";
        child.stdout.on( "data", d => out += d ); child.stderr.on( "data", d => out += d );
        child.on( "close", code => resolve( { code, out : out.trim() } ) );
    } );
}

if (process.argv[1] && path.resolve( process.argv[1] ) == url.fileURLToPath( import.meta.url )) {
    const args = process.argv.slice( 2 );
    start( { port : Number( process.env.PORT ?? 5173 ), open : args.includes( "--open" ), types : !args.includes( "--no-types" ) } )
        .catch( e => { console.error( e.message ?? e ); process.exit( 1 ); } );
}
