// The node editor while you change it (#629): `npm run editor:dev`. Serves the editor on http://127.0.0.1:5173 (PORT to
// change it; the next free port when it is taken) and keeps the open pages in step with the code:
//
// * a change under editor/, src/ or packages/draw-three/src/ rebuilds the bundle (unminified, React's development
//   build, source maps served beside it, so DevTools shows the TypeScript files), and the pages reload once it is ready;
// * a change under packages/sketch/src/ or packages/constraints/src/ first rebuilds those packages' bundled copies
//   (build/lib, what the bundle takes for nurbs-ts/sketch and nurbs-ts/constraints: scripts/bundle-alias.cjs), then
//   the bundle;
// * a change to the editor's style alone (the <style> of editor/index.html) is put into the open pages without a
//   reload, so the camera, the selection and the open panels stay; any other change to the page reloads it;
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
// the rays' worker's source (editor/rayWorker.ts), put in the same way
const RAY_WORKER_MARK = "__EDITOR_DEV_RAY_WORKER_SOURCE__";
/** What rebuilds build/lib from the packages' sources (the first steps of `npm run build`). */
const PACKAGES_COMMAND = "npx tsc -b packages/constraints packages/sketch && node scripts/bundle-packages.mjs";

// the page's side: reload after a good build (dropping a #g= link first), the error of a failed build over the page,
// TypeScript's errors in a bar at the top
const CLIENT = `<script>(() => {
  const es = new EventSource("/events");
  const panel = (id, css) => { let d = document.getElementById(id); if (d == null) { d = document.createElement("pre"); d.id = id; d.style.cssText = "position:fixed;left:0;right:0;max-height:40vh;overflow:auto;margin:0;padding:8px 12px;font:12px/1.4 ui-monospace,monospace;z-index:99999;white-space:pre-wrap;" + css; document.body.appendChild(d); } return d; };
  es.addEventListener("reload", () => { if (/[#&]g=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search); location.reload(); });
  es.addEventListener("style", e => { const s = document.querySelector("style"); if (s) s.textContent = JSON.parse(e.data); document.getElementById("dev-error")?.remove(); });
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
 *   (`{ dirs, command }`: folders that run `command` before the bundle), `entries` (`{ main, worker }`), `template`
 *   (the page, with its style and a <!--BUNDLE--> mark), `tsconfig`
 * @returns `{ port, url, page(), close() }` once the first build is done and the server listens
 */
export async function start( opts = {} ) {
    const log = opts.log ?? console.log;
    const watchDirs = opts.watch ?? ["editor", "src", "packages/draw-three/src"].map( d => path.join( root, d ) );
    const packages = opts.packages ?? { dirs : ["packages/sketch/src", "packages/constraints/src"].map( d => path.join( root, d ) ), command : PACKAGES_COMMAND };
    const entries = opts.entries ?? { main : path.join( here, "main.tsx" ), worker : path.join( here, "worker.ts" ), rayWorker : path.join( here, "rayWorker.ts" ) };
    const template = opts.template ?? path.join( here, "index.html" );

    // the bundled packages are made by `npm run build`; a fresh checkout has none yet
    if (opts.packages == null && !existsSync( PACKAGE_ALIAS["nurbs-ts/sketch"] )) {
        log( "editor:dev: build/lib is missing, building the packages once (npm run build makes it too)" );
        const r = await run( PACKAGES_COMMAND );
        if (r.code != 0) throw new Error( "editor:dev: could not build the packages:\n" + r.out + "\nRun `npm run build` once, then `npm run editor:dev`." );
    }

    // the server listens first: the worker runs from a string (a blob URL), so its source map's address must be absolute
    let html = "", failed = "", types = "", building = null, again = false, packagesDue = false, closing = false;
    const maps = new Map(), clients = new Set();
    const server = createServer( ( req, res ) => serve( req, res ) );
    const port = await listen( server, opts.port ?? 5173, log );
    const address = `http://127.0.0.1:${port}/`;

    // the maps are served beside the page, not inlined: inline, the kernel's sources made every reload about 32 MB
    const common = { alias : PACKAGE_ALIAS, bundle : true, minify : false, write : false, target : "es2020", logLevel : "silent", sourcemap : "linked", outdir : path.join( root, ".editor-dev" ) };
    const worker = await context( { ...common, entryPoints : { worker : entries.worker }, format : "iife" } );
    // (a caller's entries without the rays' worker: the page gets an empty one, and its rays draw on the page)
    const rayWorker = entries.rayWorker == null ? null : await context( { ...common, entryPoints : { rayWorker : entries.rayWorker }, format : "iife" } );
    const main = await context( {
        ...common, entryPoints : { main : entries.main }, format : "iife", jsx : "automatic", loader : { ".css" : "text" },
        define : { WORKER_SOURCE : JSON.stringify( WORKER_MARK ), RAY_WORKER_SOURCE : JSON.stringify( RAY_WORKER_MARK ), "process.env.NODE_ENV" : '"development"',
            START_DOC : JSON.stringify( process.env.EDITOR_START ? readFileSync( process.env.EDITOR_START, "utf8" ) : "" ) },
    } );

    function serve( req, res ) {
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
        if (html !== "" && (u.pathname === "/" || u.pathname === "/index.html")) {
            res.writeHead( 200, { "Content-Type" : "text/html; charset=utf-8", "Cache-Control" : "no-store" } );
            res.end( html );
            return;
        }
        if (maps.has( u.pathname )) { res.writeHead( 200, { "Content-Type" : "application/json", "Cache-Control" : "no-store" } ); res.end( maps.get( u.pathname ) ); return; }
        if (html === "") { res.writeHead( 503, { "Content-Type" : "text/plain", "Retry-After" : "1" } ).end( "editor:dev: the first build is not done yet" ); return; }
        res.writeHead( 404 ).end();
    }
    const send = ( event, data ) => { for (const c of clients) c.write( `event: ${event}\ndata: ${JSON.stringify( data )}\n\n` ); };

    async function rebuild() {
        if (building) { again = true; return building; }
        building = (async () => {
            const t = performance.now();
            try {
                if (packagesDue) {
                    // cleared before the command, so a package saved while it runs makes it due again (the command may
                    // have read the file before the save); due again when it fails, so a save elsewhere does not bundle
                    // the stale build/lib
                    packagesDue = false;
                    const r = await run( packages.command );
                    if (r.code != 0) { packagesDue = true; throw { errors : [{ text : "the packages did not build (" + packages.command + "):\n" + r.out }] }; }
                }
                const [w, m, rw] = await Promise.all( [worker.rebuild(), main.rebuild(), rayWorker?.rebuild() ?? Promise.resolve( null )] );
                const out = ( r, ext ) => r.outputFiles.find( f => f.path.endsWith( ext ) ).text;
                maps.set( "/main.js.map", out( m, ".js.map" ) ); maps.set( "/worker.js.map", out( w, ".js.map" ) );
                const workerJs = out( w, ".js" ).replace( /\/\/# sourceMappingURL=worker\.js\.map\s*$/, `//# sourceMappingURL=${address}worker.js.map` );
                const rayJs = rw == null ? "" : out( rw, ".js" ).replace( /\/\/# sourceMappingURL=rayWorker\.js\.map\s*$/, `//# sourceMappingURL=${address}rayWorker.js.map` );
                if (rw != null) maps.set( "/rayWorker.js.map", out( rw, ".js.map" ) );
                const js = out( m, ".js" ).split( JSON.stringify( WORKER_MARK ) ).join( JSON.stringify( workerJs ) ).split( JSON.stringify( RAY_WORKER_MARK ) ).join( JSON.stringify( rayJs ) ).replace( /<\/script/gi, "<\\/script" );
                // the page is read at each build: the editor's style is in it
                const page = readFileSync( template, "utf8" ).replace( "<!--BUNDLE-->", () => "<script>" + js + "</script>" + CLIENT );
                const first = html === "", before = html;
                html = page; failed = "";
                log( `editor:dev: built in ${Math.round( performance.now() - t )} ms (${(page.length / 1024).toFixed( 0 )} KB)` );
                // a change to the style alone is put into the open pages as they are, keeping the camera and the selection
                if (!first && page != before && withoutStyle( page ) == withoutStyle( before )) send( "style", styleOf( page ) );
                else if (!first) send( "reload", "" );
            } catch (e) {
                if (closing) return;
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
    if (html === "") {
        await Promise.all( [worker.dispose(), main.dispose(), rayWorker?.dispose()] );
        for (const c of clients) c.end();
        await new Promise( r => server.close( r ) );
        throw new Error( "editor:dev: the first build failed\n" + failed );
    }

    let timer = null;
    const changed = () => { clearTimeout( timer ); timer = setTimeout( () => void rebuild(), SETTLE_MS ); };
    const ignored = ( file ) => file == null || /^dist([/\\]|$)/.test( file ) || file.endsWith( "~" ) || /(^|[/\\])\./.test( file );
    const watchers = [
        ...watchDirs.map( d => watch( d, { recursive : true }, ( _e, file ) => { if (!ignored( file )) changed(); } ) ),
        ...packages.dirs.map( d => watch( d, { recursive : true }, ( _e, file ) => { if (!ignored( file )) { packagesDue = true; changed(); } } ) ),
    ];

    // TypeScript, in the background: `tsc --watch` prints a block of errors then "Found N errors. Watching for file changes."
    let tsc = null;
    if (opts.types !== false) {
        const tsconfig = opts.tsconfig ?? path.join( here, "tsconfig.json" );
        tsc = spawn( process.execPath, [path.join( root, "node_modules/typescript/bin/tsc" ), "-p", tsconfig, "--watch", "--noEmit", "--preserveWatchOutput", "--pretty", "false"], { cwd : root } );
        // the check dies with the server, whatever stops it (a task's stop sends SIGTERM, not Ctrl-C's SIGINT to the group)
        const kill = () => tsc?.kill();
        process.once( "exit", kill );
        tsc.on( "exit", () => process.removeListener( "exit", kill ) );
        tsc.stderr.on( "data", d => log( "editor:dev: TypeScript: " + String( d ).trim() ) );
        let buf = "", checked = false;
        tsc.stdout.on( "data", ( chunk ) => {
            buf += chunk;
            let m;
            while ((m = /Found (\d+) errors?\. Watching for file changes\.\r?\n/.exec( buf )) != null) {
                // a diagnostic is its "file(line,col): error TS…" line and the indented lines under it; the time stamps go
                const lines = buf.slice( 0, m.index ).split( /\r?\n/ ), block = [];
                for (const l of lines) {
                    if (/error TS\d+/.test( l )) block.push( l.replace( /^.*?(\S+\(\d+,\d+\): error)/, "$1" ).replace( /^((?:[A-Za-z]:)?[\\/][^(]+)/, f => path.relative( root, f ) ) );
                    else if (/^\s+\S/.test( l ) && block.length) block.push( l );
                }
                buf = buf.slice( m.index + m[0].length );
                const text = block.join( "\n" );
                if (text != types || !checked) log( text ? `editor:dev: TypeScript, ${m[1]} error${m[1] == "1" ? "" : "s"}:\n${text}` : "editor:dev: TypeScript, no errors" );
                types = text; checked = true;
                send( "types", types );
            }
        } );
    }

    const dirs = [...watchDirs, ...packages.dirs].map( d => path.relative( root, d ) || d ).join( ", " );
    log( `editor:dev: ${address} (watching ${dirs}${tsc ? "; TypeScript in the background" : ""})` );
    if (opts.open) {
        const opener = spawn( process.platform == "darwin" ? "open" : process.platform == "win32" ? "explorer" : "xdg-open", [address], { stdio : "ignore", detached : true } );
        opener.on( "error", () => log( `editor:dev: could not open a browser; open ${address}` ) );
        opener.unref();
    }

    return {
        port, url : address,
        /** The page as served now (the last good build). */
        page : () => html,
        async close() {
            closing = true;
            clearTimeout( timer );
            if (building) await building.catch( () => {} );
            for (const w of watchers) w.close();
            for (const c of clients) c.end();
            // the check is waited for, not only signalled: the server reaps its own child, so none is left a zombie for
            // the machine's init to reap (some, like a container's, reap late)
            await Promise.all( [stopChild( tsc ), new Promise( r => server.close( r ) ), worker.dispose(), main.dispose(), rayWorker?.dispose()] );
        },
    };
}

const STYLE = /<style>([\s\S]*?)<\/style>/;
/** The page's first <style> block (the editor's style sheet, in editor/index.html), and the page without it. */
const styleOf = ( page ) => STYLE.exec( page )?.[1] ?? "";
const withoutStyle = ( page ) => page.replace( STYLE, "<style></style>" );

/** Listens on `port`, or on the next free one of PORT_TRIES (0: any free port); resolves with the port taken. */
function listen( server, port, log ) {
    return new Promise( ( resolve, reject ) => {
        let tries = 0;
        const attempt = ( p ) => {
            const failed = ( e ) => {
                if (e.code == "EADDRINUSE" && port != 0 && ++tries < PORT_TRIES && p < 65535) { log( `editor:dev: port ${p} is taken, trying ${p + 1}` ); attempt( p + 1 ); }
                else reject( e.code == "EADDRINUSE" ? new Error( `editor:dev: ports ${port} to ${p} are taken; set PORT` ) : e );
            };
            server.once( "error", failed );
            server.listen( p, "127.0.0.1", () => { server.removeListener( "error", failed ); resolve( server.address().port ); } );
        };
        attempt( port );
    } );
}

/** How long a stopped child (the TypeScript check) has to exit after SIGTERM before it gets SIGKILL, in ms. */
const STOP_MS = 2000;

/**
 * Stops a child process and resolves once it has exited, so this process has reaped it: SIGTERM, then SIGKILL if it is
 * still there after STOP_MS (a stuck child never holds the server). Resolves at once for null or a child already gone.
 */
function stopChild( child ) {
    if (child == null || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise( ( resolve ) => {
        const timer = setTimeout( () => child.kill( "SIGKILL" ), STOP_MS );
        child.once( "exit", () => { clearTimeout( timer ); resolve(); } );
        child.kill( "SIGTERM" );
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
        .then( s => { for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once( sig, () => void s.close().finally( () => process.exit( 0 ) ) ); } )
        .catch( e => { console.error( e.message ?? e ); process.exit( 1 ); } );
}
