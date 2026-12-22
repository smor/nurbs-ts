// Pictures of the apps (#194, D-02, D-03): the 3D view of the built editor (editor/dist/index.html) and viewer
// (viewer/dist/index.html), opened from file:// in Chrome Headless Shell (Google's test-only headless build, which never
// shows in the Dock: #317, `findChrome`), drawing WebGL with SwiftShader (Chrome's CPU implementation of the GPU). See
// docs/check-pages.md, "Pictures of the apps".
//
//   node scripts/check-page/screens.mjs --app <apps> [--root <root>] [--only <sample>] [--repeat N] --out <dir>
//   node scripts/check-page/screens.mjs --app <apps> [--root <root>] --before <root> [--before-chrome <path>] [--only <sample>] [--repeat N] [--mask lines] --out <dir>
//   node scripts/check-page/screens.mjs --app <apps> [--root <root>] --only <sample> --diagnose [--flags "<flags>"]
//   node scripts/check-page/screens.mjs --app <apps> [--root <root>] --before <root> --time N --scene-times <speed.json> [--only <sample>] --out <dir>
//
// <apps> is editor, viewer or playground, or several joined by commas. Both roots' apps are built by the caller (npm run
// editor, npm run viewer, npm run playground);
// a build older than its sources is refused. --timeout <s> (600 by default) and --chrome <path> (or CHROME) are optional;
// without either, the newest Chrome Headless Shell installed is found (`findChrome`), and the run is refused when there is
// none. --before-chrome <path> shoots the before side in another browser (#317: the shell against the Chrome app).
//
// Chrome is driven through the DevTools protocol, spoken here over Node's own WebSocket (no package: the tool must not
// move with a library's release). Each shot starts Chrome on a fresh temporary profile (removed afterwards), with the
// debugging port chosen by Chrome (`--remote-debugging-port=0`, read from the profile's DevToolsActivePort) and bound to
// 127.0.0.1, a 1024 by 768 window at device scale 1, the light colour scheme, reduced motion, and every http(s) request
// failed (the apps' web fonts come from the network: a font that arrives or not would change the picture).
//
// A picture is taken only when the app has finished, seen from outside: a script run before the page's own scripts
// wraps the page's `Worker` and records the messages posted to it and from it, plus the page's errors and unhandled
// rejections. The editor is done when its engine has answered (`done`, not superseded) every evaluate request, one of
// them for the document of the link; the viewer when its worker has answered the last example asked. Then two
// animation frames, and the 3D view's element is shot; it is shot again after two more frames until two consecutive
// pictures are identical. A page that still shows "Building", reported an error, or did not finish in time is refused,
// naming the sample. The apps' code is not changed for any of this.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PACKAGE_ALIAS } from '../bundle-alias.mjs';
import { commitOf, stateOf } from './data.mjs';
import { compareRule, decode, diff, encode, maskOf } from './png.mjs';
import { SHARE_LIMIT, balanced, editedDocument, loadSamples, machine, orderLine, orderOf, runsRefusal, sameParts, sceneMsOf, selfTestLine, selfTestSummary, selfTestVerdict, spread } from './speed.mjs';

/**
 * The browser of the pictures and timings, by default, is Chrome Headless Shell (#317): Google's test-only build of
 * headless Chrome, a plain executable with no app bundle, so on macOS it never shows in the Dock. The installed Google
 * Chrome app, started headless, bounced its Dock icon for every picture and could leave ghost icons behind; it is used
 * only when named (`--chrome <path>` or CHROME), never as a silent fallback.
 */
export const SHELL_INSTALL = 'npx @puppeteer/browsers install chrome-headless-shell@stable --path ~/.cache/puppeteer';

// Puppeteer's name for this machine's platform in its cache folders (`<platform>-<version>`), from @puppeteer/browsers
const PUPPETEER_PLATFORM = { 'darwin-arm64': 'mac_arm', 'darwin-x64': 'mac', 'linux-x64': 'linux', 'linux-arm64': 'linux_arm', 'win32-x64': 'win64', 'win32-ia32': 'win32' };

// the shell's executable inside a cache folder: one folder down (`chrome-headless-shell-mac-arm64/` and the like)
const SHELL_NAMES = [ 'chrome-headless-shell', 'chrome-headless-shell.exe', 'headless_shell' ];
function shellIn(dir) {
	let kids;
	try { kids = readdirSync(dir, { withFileTypes: true }); } catch { return null; }
	for (const k of kids.filter(k => k.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
		for (const name of SHELL_NAMES) { const p = path.join(dir, k.name, name); if (existsSync(p) && statSync(p).isFile()) return p; }
	}
	return null;
}

// compares two dotted versions number by number ("159.0.8154.100" after "159.0.8154.59")
const byVersion = (a, b) => {
	const x = a.split('.').map(Number), y = b.split('.').map(Number);
	for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
	return 0;
};

/**
 * The folders the headless shell is looked for in, in order: Puppeteer's cache (`~/.cache/puppeteer/chrome-headless-shell`)
 * and Playwright's (`~/Library/Caches/ms-playwright` on macOS, `~/.cache/ms-playwright` elsewhere).
 */
export function shellCaches(home = os.homedir(), platform = process.platform) {
	return { puppeteer: path.join(home, '.cache', 'puppeteer', 'chrome-headless-shell'),
		playwright: platform === 'darwin' ? path.join(home, 'Library', 'Caches', 'ms-playwright') : path.join(home, '.cache', 'ms-playwright') };
}

/**
 * The browser to run when `--chrome` names none (#317), found in a fixed order: the CHROME variable; else the newest Chrome
 * Headless Shell in Puppeteer's cache for this platform (`<platform>-<version>/…/chrome-headless-shell`, by version
 * number); else the newest in Playwright's (`chromium_headless_shell-<n>/…`, by n). Returns `{ chrome, from }` (`from`:
 * 'CHROME', 'puppeteer' or 'playwright'); with none found, throws a refusal that says how to install one. It never falls
 * back to the Google Chrome app.
 */
export function findChrome({ env = process.env, home = os.homedir(), platform = process.platform, arch = process.arch } = {}) {
	if (env.CHROME) return { chrome: env.CHROME, from: 'CHROME' };
	const caches = shellCaches(home, platform), prefix = PUPPETEER_PLATFORM[`${platform}-${arch}`];
	const list = dir => { try { return readdirSync(dir); } catch { return []; } };
	if (prefix !== undefined) {
		const versions = list(caches.puppeteer).filter(d => d.startsWith(prefix + '-') && /^[\d.]+$/.test(d.slice(prefix.length + 1)))
			.sort((a, b) => byVersion(b.slice(prefix.length + 1), a.slice(prefix.length + 1)));
		for (const v of versions) { const p = shellIn(path.join(caches.puppeteer, v)); if (p !== null) return { chrome: p, from: 'puppeteer' }; }
	}
	const builds = list(caches.playwright).filter(d => /^chromium_headless_shell-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
	for (const v of builds) { const p = shellIn(path.join(caches.playwright, v)); if (p !== null) return { chrome: p, from: 'playwright' }; }
	throw new Error(`refused: no Chrome Headless Shell found (CHROME is not set, and none is in ${caches.puppeteer} or ${caches.playwright}). ` +
		`Install one with \`${SHELL_INSTALL}\`, or name a browser with --chrome <path> or CHROME. The Google Chrome app is not used unless named: each start bounces its Dock icon (#317).`);
}

/**
 * The browser a record names: the version Chrome reports (`Browser.getVersion`'s product: "HeadlessChrome/…" from the
 * shell, "Chrome/…" from the app run with `--headless=new`, seen on 2026-12-14) and which executable reported it, so that
 * a page says plainly which of the two ran.
 */
export function browserLabel(product, chrome) {
	const base = path.basename(chrome);
	const name = /^(chrome-headless-shell|headless_shell)(\.exe)?$/.test(base) ? 'Chrome Headless Shell' : chrome.includes('Google Chrome.app') ? 'the Google Chrome app' : base;
	return `${product} (${name})`;
}

/**
 * The flags that make headless Chrome draw WebGL on SwiftShader, found on 2026-12-11 with Chrome 159.0.8154.58 on macOS
 * (docs/check-pages.md, "Pictures of the apps"). Without them headless Chrome draws on the machine's own GPU (Metal
 * through ANGLE on a Mac), so pictures would depend on the GPU; `--disable-gpu` and the older `--use-gl=swiftshader`
 * give no WebGL context at all (three.js throws "Error creating WebGL context"); `--use-angle=swiftshader` alone works
 * but through the "automatic fallback to software WebGL", which Chrome deprecates and asks to opt in to with
 * `--enable-unsafe-swiftshader` (safe here: the browser opens only the built apps from file://, with the network off).
 */
export const GPU_FLAGS = [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ];

/**
 * The fonts of CSS's generic families on macOS, as the Google Chrome app has them (its defaults, from Chrome's
 * locale_settings_mac.grd; read on 2026-12-14 from Chrome 159.0.8154.58 with `CSS.getPlatformFontsForNode`). Chrome Headless
 * Shell has other defaults there (sans-serif is Arial, serif Times New Roman, fantasy Impact): with them the viewer's
 * labels, set in "Inter, sans-serif" while the web font is blocked, came out in Arial instead of Helvetica, and every
 * viewer picture differed from the app's by 634 to 2225 pixels, all in the label and the Re-frame button (#317). Set on
 * every page on macOS (`Page.setFontFamilies`), for whichever browser runs, so the shell draws text as the app does.
 * `monospace` (Menlo) and `system-ui` (.SF NS) are already the same in both. Other systems keep the browser's defaults.
 */
export const MAC_FONT_FAMILIES = { standard: 'Times', serif: 'Times', sansSerif: 'Helvetica', cursive: 'Apple Chancery', fantasy: 'Papyrus', math: 'STIX Two Math' };

/** The window every shot is taken in, in CSS pixels at device scale 1. */
export const WINDOW = { width: 1024, height: 768 };

/**
 * How long a page may take to finish, by default, in ms: it only bounds a page that never finishes. The editor's pottery
 * shelf (73 vessels) takes about 3.5 minutes in headless Chrome on an Apple M5; every other sample takes under 10 s.
 */
export const DEFAULT_TIMEOUT = 600000;

/** How many times a picture is taken again, two frames apart, before a page whose picture keeps changing is refused. */
export const MAX_RESHOTS = 20;

// the 3D view's element (the canvas's container) and the element that says "Building", per app. The editor's is the
// drawing's own host: what lies over it in the view (its shading menu, a card, the word "Preview") is hidden for the shot
const APPS = {
	editor: { view: '.view3d .viewport', status: '.readout' },
	viewer: { view: '#stage', status: '#status' },
	playground: { view: '#view', status: '#status' },
};

// ------------------------------------------------------------------------------------------------ the DevTools protocol

/** A DevTools protocol connection: `send` a command (to a session, with `flatten` attachment), `on` an event. */
export class Cdp {
	constructor(ws) {
		this.ws = ws;
		this.next = 0;
		this.pending = new Map();
		this.listeners = new Set();
		ws.addEventListener('message', e => {
			const m = JSON.parse(typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString('utf8'));
			if (m.id !== undefined) {
				const p = this.pending.get(m.id);
				if (p === undefined) return;
				this.pending.delete(m.id);
				if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}${m.error.data ? ' (' + m.error.data + ')' : ''}`));
				else p.resolve(m.result);
			} else for (const l of [ ...this.listeners ]) l(m);
		});
		ws.addEventListener('close', () => { for (const p of this.pending.values()) p.reject(new Error(`${p.method}: the browser closed the connection`)); this.pending.clear(); });
	}

	/** Opens a connection to a DevTools WebSocket URL. */
	static open(url) {
		return new Promise((resolve, reject) => {
			// Node's own WebSocket is a global from Node 22 on (#353): say so, rather than fail on a missing name
			if (typeof globalThis.WebSocket !== 'function') { reject(new Error(`refused: Node ${process.version} has no built-in WebSocket, which the DevTools connection uses: run the tool on Node 22 or later`)); return; }
			const ws = new globalThis.WebSocket(url);
			ws.addEventListener('open', () => resolve(new Cdp(ws)), { once: true });
			ws.addEventListener('error', () => reject(new Error(`could not open the DevTools connection ${url}`)), { once: true });
		});
	}

	send(method, params = {}, sessionId = undefined) {
		const id = ++this.next;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject, method });
			this.ws.send(JSON.stringify(sessionId === undefined ? { id, method, params } : { id, method, params, sessionId }));
		});
	}

	/** Calls `listener(message)` for every event; returns the function that stops it. */
	on(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }

	close() { this.ws.close(); }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Starts Chrome headless on a fresh temporary profile and connects to it. Returns `{ cdp, child, profile, close }`;
 * `close()` closes the browser, waits for its process (killing it by its pid if it does not exit) and removes the profile.
 * @param chrome the executable
 * @param flags the GPU flags (GPU_FLAGS by default)
 */
export async function launch(chrome, flags = GPU_FLAGS) {
	const profile = mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-screens-'));
	// `--headless=new` is what the Chrome app needs to run headless; Chrome Headless Shell is headless only and ignores it
	const args = [ `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--headless=new',
		'--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync',
		'--disable-extensions', '--mute-audio', '--hide-scrollbars', `--window-size=${WINDOW.width},${WINDOW.height}`, '--force-device-scale-factor=1',
		...flags, 'about:blank' ];
	const child = spawn(chrome, args, { stdio: [ 'ignore', 'ignore', 'pipe' ] });
	let stderr = '', exited = null;
	child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
	const gone = new Promise(r => child.on('exit', code => { exited = code; r(); }));
	const kill = () => { if (exited === null) child.kill('SIGKILL'); };
	process.on('exit', kill);
	const close = async (cdp = null) => {
		if (cdp !== null) { try { await Promise.race([ cdp.send('Browser.close'), sleep(3000) ]); } catch { /* the browser is closing: its connection drops */ } }
		if (exited === null) { child.kill('SIGTERM'); await Promise.race([ gone, sleep(5000) ]); }
		if (exited === null) { child.kill('SIGKILL'); await gone; }
		// Chrome's helpers that outlive it (chrome_crashpad_handler, GoogleUpdater) inherit its standard error: while one
		// holds the pipe open, reading it would keep this process alive for minutes after its work is done
		child.stderr.destroy();
		process.off('exit', kill);
		rmSync(profile, { recursive: true, force: true });
	};
	try {
		const file = path.join(profile, 'DevToolsActivePort');
		const until = Date.now() + 30000;
		while (!existsSync(file) || readFileSync(file, 'utf8').split('\n').length < 2) {
			if (exited !== null) throw new Error(`Chrome exited (code ${exited}) before opening its debugging port: ${stderr.trim()}`);
			if (Date.now() > until) throw new Error('Chrome did not open its debugging port within 30 s');
			await sleep(50);
		}
		const [ port, where ] = readFileSync(file, 'utf8').split('\n');
		const cdp = await Cdp.open(`ws://127.0.0.1:${port.trim()}${where.trim()}`);
		return { cdp, child, profile, close: () => close(cdp) };
	} catch (e) {
		await close();
		throw e;
	}
}

// ------------------------------------------------------------------------------------------------ the page's side

/**
 * The script run before the page's own scripts (`Page.addScriptToEvaluateOnNewDocument`): it records, in
 * `window.__shots`, a summary of every message posted to a `Worker` and from it (with the page's clock, `t`), and the
 * page's errors. With `storage`, it first writes those localStorage entries (the viewer reads its example there).
 *
 * It also times one edit when the tool asks (`--time`): the tool sets `window.__shots.timing` to `{ app, redraw, watch }`
 * before making the edit. The next request posted to the worker (the editor's `evaluate`, the viewer's `{ id, example }`)
 * starts the clock (`start`; for the editor, `value` is the posted document's number or text at the path `watch`, so the
 * tool can check the edit it typed is the one sent). The reply that redraws (the editor's `redraw` kind, `result` or
 * `shelf`, for a request posted since `start`; the viewer's answer with the request's `id`) is `reply`, and `handled` the
 * moment the page's own listeners of that message have returned (a listener added after theirs). Then the first WebGL draw
 * call after that reply (`drawn`): when the page's code that made it has returned (a microtask), the context's `finish()`
 * waits for the drawing to be done, and `end` is taken. When that draw is made in an animation frame (the viewer draws
 * in its animation loop), `frame` is that frame's time: from `handled` to `frame` the page had nothing to do but wait for
 * the frame. The page's own listeners are called after this one, so every draw counted comes after the reply has been
 * seen. The draw calls of both WebGL versions and `requestAnimationFrame` are wrapped; they still do as before.
 *
 * With `linesAlone` (#413, `--mask lines`), every draw call of triangles (modes TRIANGLES, TRIANGLE_STRIP and
 * TRIANGLE_FAN, 4 to 6) is made with the colour writes turned off (`colorMask`, restored after the call): the faces still
 * fill the depth buffer and hide what lies behind them, but only what is drawn as WebGL lines and points is seen, on the
 * cleared background (the viewer's lines; the editor's are triangles, three's LineSegments2, so `--mask` refuses it).
 * The page's code is not changed. A face drawn after a line hides it in the depth buffer only, so a line hidden by a face
 * drawn later is seen in such a picture: the mask is then larger than the line's visible part, never smaller.
 */
export function watcher(storage = {}, { linesAlone = false } = {}) {
	return `(() => {
	const storage = ${JSON.stringify(storage)}, linesAlone = ${linesAlone === true};
	const s = window.__shots = { posted: [], replies: [], errors: [], draws: 0, timing: null, frame: null };
	try { for (const k of Object.keys(storage)) localStorage.setItem(k, storage[k]); } catch (e) { s.errors.push('localStorage: ' + e.message); }
	const brief = m => {
		if (m === null || typeof m !== 'object') return { kind: typeof m };
		const o = {};
		for (const k of [ 'kind', 'type', 'view', 'seq', 'id', 'ok', 'superseded', 'example', 'model', 'fine', 'make', 'machine', 'error', 'message' ]) if (m[k] !== undefined) o[k] = typeof m[k] === 'object' ? String(m[k]) : m[k];
		if (m.doc && typeof m.doc === 'object' && m.doc.nodes) o.nodes = Object.keys(m.doc.nodes).sort().join(',');
		// a first answer that draws (speed.mjs drawnParts, #467): its part's name ("" for a result), when it carries a mesh
		// or the fingerprint of one the page holds, and its scene was built
		if ((m.kind === 'result' || m.kind === 'part') && !m.refine && m.sceneError === undefined && (m.scene != null || m.pos != null || typeof m.fingerprint === 'string')) o.drew = typeof m.part === 'string' ? m.part : '';
		return o;
	};
	const W = window.Worker;
	window.Worker = class extends W {
		constructor(...a) {
			super(...a);
			let late = false;
			this.addEventListener('message', e => {
				// added during the first message, so after the page's own listeners (a listener added while an event is
				// dispatched is not called for it): it sees when they have returned
				if (!late) { late = true; this.addEventListener('message', () => { const T = s.timing; if (T !== null && T.reply !== undefined && T.handled === undefined) T.handled = performance.now(); }); }
				const b = brief(e.data);
				b.t = performance.now();
				s.replies.push(b);
				const T = s.timing;
				if (T === null || T.start === undefined || T.reply !== undefined) return;
				const mine = T.app === 'viewer' ? b.id === T.ask.id
					: (b.kind === T.redraw || b.kind === 'refused') && s.posted.some(p => p.kind === 'evaluate' && p.t >= T.start && p.view === b.view && p.seq === b.seq);
				if (!mine) return;
				T.reply = b.t;
				// the request this reply answers: an earlier one may have been superseded (a live edit while typing)
				T.answered = { seq: b.seq, view: b.view };
				// a refusal, a single result that failed and a viewer answer that failed draw no new picture: the run stops
				// there. A shelf whose some outputs failed is drawn with the others, as before the change, so it is timed,
				// and its failure is kept as a note (the pottery shelf in the browser, #312)
				if (b.kind === 'refused' || (b.ok === false && b.kind !== 'shelf')) T.error = 'the reply says ' + (b.error || b.message || 'it failed');
				else if (b.ok === false) T.note = String(b.error || 'some outputs failed');
			});
			this.addEventListener('error', e => s.errors.push('worker: ' + (e.message || 'error')));
		}
		postMessage(m, t) {
			const b = brief(m);
			b.t = performance.now();
			s.posted.push(b);
			const T = s.timing;
			if (T !== null && T.start === undefined && (T.app === 'viewer' ? b.example !== undefined : b.kind === 'evaluate')) {
				T.start = b.t;
				T.ask = b;
				if (T.watch) { try { T.value = T.watch.reduce((x, k) => x[k], m.doc); } catch (e) { T.value = null; } }
			}
			return super.postMessage(m, t);
		}
	};
	const raf = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = cb => raf(ts => { s.frame = ts; try { return cb(ts); } finally { s.frame = null; } });
	for (const C of [ window.WebGL2RenderingContext, window.WebGLRenderingContext ]) {
		if (!C) continue;
		// (WebGL 1's ANGLE_instanced_arrays and WEBGL_multi_draw calls are not wrapped; three.js on WebGL 2 does not use them)
		for (const k of [ 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements' ]) {
			const f = C.prototype[k];
			if (typeof f !== 'function') continue;
			C.prototype[k] = function (...a) {
				s.draws++;
				let r;
				if (linesAlone && a[0] >= 4 && a[0] <= 6) {
					const m = this.getParameter(this.COLOR_WRITEMASK);
					this.colorMask(false, false, false, false);
					try { r = f.apply(this, a); } finally { this.colorMask(m[0], m[1], m[2], m[3]); }
				} else r = f.apply(this, a);
				const T = s.timing;
				if (T !== null && T.reply !== undefined && T.drawn === undefined) {
					T.drawn = performance.now();
					T.frame = s.frame === undefined ? null : s.frame;
					const gl = this;
					queueMicrotask(() => { gl.finish(); T.end = performance.now(); });
				}
				return r;
			};
		}
	}
	// the one error event that is not an error of the page: a ResizeObserver whose callback changed a size again in the
	// same frame has its last notifications put off to the next frame, and the browser says so with this message and no
	// error object (Resize Observer, W3C, 2020, "deliver resize loop error notification"); it is kept as a note, and the
	// picture is taken only once two shots in a row are identical anyway
	addEventListener('error', e => {
		if (e.error == null && e.message === 'ResizeObserver loop completed with undelivered notifications.') { (s.notes = s.notes || []).push(e.message); return; }
		s.errors.push(String(e.message || e.error));
	});
	addEventListener('unhandledrejection', e => s.errors.push('unhandled rejection: ' + String(e.reason && e.reason.message || e.reason)));
})();`;
}

/**
 * Whether the editor has finished, from what its worker was asked and answered: `{ ready, error }`. Done when there is
 * an evaluate request for the document of the link (its node names `nodes`), and every evaluate request of every view
 * has its `done` or `refused`, the last one of the latest request a `done` not superseded.
 * @param state `window.__shots`
 * @param nodes the link document's node names, sorted and joined with commas
 */
export function editorReady(state, nodes) {
	const asks = state.posted.filter(m => m.kind === 'evaluate');
	if (!asks.some(m => m.nodes === nodes)) return { ready: false };
	const end = m => state.replies.find(r => (r.kind === 'done' || r.kind === 'refused') && r.view === m.view && r.seq === m.seq);
	for (const m of asks) if (end(m) === undefined) return { ready: false };
	const last = asks[asks.length - 1], r = end(last);
	if (r.kind === 'refused') return { ready: false, error: `the engine refused the request: ${r.error}` };
	if (r.superseded) return { ready: false };
	if (r.error) return { ready: false, error: `the engine stopped after its first reply: ${r.error}` };
	return { ready: true };
}

/**
 * Whether the viewer has finished: its worker answered the last example asked (`{ id, example }` posted, a reply with
 * the same `id`). An answer that is not ok is an error.
 */
export function viewerReady(state, example) {
	const asks = state.posted.filter(m => m.example !== undefined);
	if (asks.length === 0) return { ready: false };
	const last = asks[asks.length - 1];
	if (last.example !== example) return { ready: false, error: `the viewer asked for ${last.example}, not ${example}` };
	const r = state.replies.find(x => x.id === last.id);
	if (r === undefined) return { ready: false };
	if (r.ok === false) return { ready: false, error: `the viewer could not show it: ${r.message}` };
	return { ready: true };
}

/**
 * Whether the playground has finished: its worker answered the last build asked (`{ id, model, fine }` posted, the reply
 * with the same `id`) with the final build (`fine`) of `model`. A coarse preview is followed by the final build, so it is
 * not the end; a final build that is not ok is an error.
 */
export function playgroundReady(state, model) {
	const asks = state.posted.filter(m => m.model !== undefined && m.type === undefined);
	if (asks.length === 0) return { ready: false };
	const last = asks[asks.length - 1];
	if (last.model !== model) return { ready: false, error: `the playground asked for ${last.model}, not ${model}` };
	const r = state.replies.find(x => x.id === last.id && x.type === undefined);
	if (r === undefined || r.fine !== true) return { ready: false };
	if (r.ok === false) return { ready: false, error: `the playground could not build it: ${r.message}` };
	return { ready: true };
}

// ------------------------------------------------------------------------------------------------ the samples

const require = (await import('node:module')).createRequire(import.meta.url);

/** The viewer's examples (viewer/examples.ts of `root`): `{ id, group, name }`. */
export async function loadExamples(root) {
	const out = await build({ alias: PACKAGE_ALIAS, entryPoints: [ path.join(root, 'viewer', 'examples.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' });
	const m = { exports: {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	return m.exports.EXAMPLES;
}

/** editor/storage.ts's `encode` of `root`: a document as the text of a link fragment. */
export async function linkEncoder(root) {
	const out = await build({ alias: PACKAGE_ALIAS, entryPoints: [ path.join(root, 'editor', 'storage.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' });
	const m = { exports: {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	return { encode: m.exports.encode, key: m.exports.LINK_KEY };
}

/**
 * What can be shot in an app of `root`: `{ id, title, url, storage, ready }` per sample, in the app's order. The editor's
 * samples open from their link (`#g=`), with no saved state; the viewer's examples from its saved example.
 */
export async function shotsOf(app, root) {
	root = path.resolve(root);
	const page = pathToFileURL(path.join(root, app, 'dist', 'index.html')).href;
	if (app === 'editor') {
		const { encode: enc, key } = await linkEncoder(root);
		const out = [];
		for (const s of await loadSamples(root)) {
			const nodes = Object.keys(s.doc.nodes).sort().join(',');
			out.push({ id: slug(s.title), title: s.title, url: `${page}#${key}=${await enc(s.doc)}`, storage: {}, ready: st => editorReady(st, nodes) });
		}
		return out;
	}
	if (app === 'viewer') {
		return (await loadExamples(root)).map(e => ({ id: e.id, title: e.name, url: page, storage: { 'verb-viewer': JSON.stringify({ example: e.id }) }, ready: st => viewerReady(st, e.id) }));
	}
	if (app === 'playground') {
		return playgroundSamples(readFileSync(path.join(root, 'playground', 'main.ts'), 'utf8')).map(p => ({ id: p.id, title: p.title, url: page,
			storage: { 'verb-playground': JSON.stringify(p.machine === null ? { current: p.model, mode: 'free' } : { current: p.model, mode: 'make', machine: p.machine }) }, ready: st => playgroundReady(st, p.model) }));
	}
	throw new Error(`no app "${app}": give --app editor, viewer or playground`);
}

/**
 * The playground's samples, read from the source of playground/main.ts: each model of its `MODELS` in the "free" mode at
 * its default values (id the model's key, title its name), then the vessel in the "make" mode for each machine of its
 * `MACHINES` (id `vessel-<machine>`). `{ id, title, model, machine }`, `machine` null in the free mode. Refuses a source
 * where either list cannot be found.
 */
export function playgroundSamples(source) {
	const models = /const MODELS\b[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source), machines = /const MACHINES\b[^=]*=\s*\[([\s\S]*?)\];/.exec(source);
	if (models === null || machines === null) throw new Error('playground/main.ts: its MODELS or MACHINES list was not found');
	const list = [ ...models[1].matchAll(/^ {4}(\w+) : \{\s*name : "([^"]+)"/gm) ].map(m => ({ id: m[1], title: m[2], model: m[1], machine: null }));
	const kinds = [ ...machines[1].matchAll(/\[\s*"(\w+)",\s*"([^"]+)"\s*\]/g) ];
	if (list.length === 0 || kinds.length === 0) throw new Error('playground/main.ts: its MODELS or MACHINES list is empty');
	const vessel = list.find(m => m.id === 'vessel');
	if (vessel === undefined) throw new Error('playground/main.ts: no vessel model to make for each machine');
	return [ ...list, ...kinds.map(k => ({ id: `vessel-${k[1]}`, title: `${vessel.title}, made: ${k[2]}`, model: 'vessel', machine: k[1] })) ];
}

/** A sample's title as a file name: lower case, letters and digits, words joined by "-". */
export const slug = t => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The samples `--only` names: a title or an id (case ignored), or `first`. Refuses a name that matches none. */
export function pick(list, only) {
	if (only === null) return list;
	if (only === 'first') return list.slice(0, 1);
	const want = only.toLowerCase();
	const hit = list.filter(s => s.id.toLowerCase() === want || s.title.toLowerCase() === want);
	if (hit.length === 0) throw new Error(`no sample "${only}": the samples are ${list.map(s => `"${s.title}" (${s.id})`).join(', ')}`);
	return hit;
}

// ------------------------------------------------------------------------------------------------ one shot

/**
 * A page expression that hides (`visibility: hidden`) every element drawn over or under the 3D view's box that is
 * neither inside the view nor one of its ancestors, the outermost such element of each branch, and gives their
 * descriptions (`tag.class`, with a count when several share one; an element clipped away by its parent, such as a node
 * of the editor's graph beyond the graph's edge, is hidden too, which changes nothing in the picture). The picture is then of the 3D view alone. Found on the editor's pottery shelf
 * (2026-12-11): in the large view the editor's toolbar, from the graph's side, overflows onto the 3D view, and its sample
 * menu was 358 px wide in some runs of Chrome and 362 px in others, which moved its edge over the view's labels (39 to
 * 147 differing pixels between runs, none in the 3D drawing).
 * @param view the 3D view's selector
 */
export function hideOverlaps(view) {
	return `(() => {
	const v = document.querySelector(${JSON.stringify(view)}), r = v.getBoundingClientRect(), hid = [];
	const over = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; };
	const visit = e => {
		for (const c of e.children) {
			if (c === v || c.contains(v)) { if (c !== v) visit(c); continue; }
			if (getComputedStyle(c).visibility === 'hidden') continue;
			if (over(c)) { c.style.setProperty('visibility', 'hidden', 'important'); hid.push(c.tagName.toLowerCase() + (c.classList.length ? '.' + [ ...c.classList ].join('.') : '')); }
			else visit(c);
		}
	};
	visit(document.body);
	const count = {};
	for (const h of hid) count[h] = (count[h] || 0) + 1;
	return Object.keys(count).map(h => count[h] > 1 ? count[h] + ' x ' + h : h);
})()`;
}

const frames = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))';

/**
 * Opens one sample in a fresh Chrome and waits until the app has finished (`shot.ready`), as a shot does. Returns
 * `{ b, send, value, product, blocked, logs, t0 }` (`b` the browser, closed by the caller with `b.close()`), or throws a
 * refusal naming the sample (an error, a time-out); the browser is then closed.
 */
export async function openApp(app, shot, { chrome = findChrome().chrome, flags = GPU_FLAGS, timeout = DEFAULT_TIMEOUT, linesAlone = false } = {}) {
	const t0 = Date.now();
	const b = await launch(chrome, flags);
	const blocked = [], logs = [];
	try {
		const { cdp } = b;
		const product = browserLabel((await cdp.send('Browser.getVersion')).product, chrome);
		const { targetInfos } = await cdp.send('Target.getTargets');
		const page = targetInfos.find(t => t.type === 'page');
		const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
		const send = (m, p) => cdp.send(m, p, sessionId);
		cdp.on(m => {
			if (m.sessionId !== sessionId) return;
			if (m.method === 'Fetch.requestPaused') {
				blocked.push(m.params.request.url);
				send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }).catch(e => logs.push('blocking ' + m.params.request.url + ': ' + e.message));
			} else if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
			else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) logs.push(`console.${m.params.type}: ` + m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
		});
		await send('Runtime.enable');
		await send('Page.enable');
		if (process.platform === 'darwin') await send('Page.setFontFamilies', { fontFamilies: MAC_FONT_FAMILIES });
		await send('Fetch.enable', { patterns: [ { urlPattern: 'http://*' }, { urlPattern: 'https://*' } ] });
		await send('Emulation.setDeviceMetricsOverride', { width: WINDOW.width, height: WINDOW.height, deviceScaleFactor: 1, mobile: false });
		await send('Emulation.setEmulatedMedia', { features: [ { name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' } ] });
		await send('Page.addScriptToEvaluateOnNewDocument', { source: watcher(shot.storage, { linesAlone }) });
		await send('Page.navigate', { url: shot.url });
		const value = async expr => {
			const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
			if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
			return r.result.value;
		};
		await settled(app, shot, value, t0 + timeout, logs, timeout);
		return { b, send, value, product, blocked, logs, t0 };
	} catch (e) {
		await b.close();
		throw e;
	}
}

// waits until the page's app has finished (`shot.ready` on window.__shots) by `until` (a Date.now() time), or throws a
// refusal: an error of the page, an error `ready` reports, or the time-out
async function settled(app, shot, value, until, logs = [], timeout = DEFAULT_TIMEOUT) {
	for (;;) {
		const st = await value('window.__shots ? JSON.stringify({ posted: window.__shots.posted, replies: window.__shots.replies, errors: window.__shots.errors }) : null');
		if (st !== null) {
			const state = JSON.parse(st);
			if (state.errors.length > 0) throw new Error(`refused: ${app} "${shot.title}" reported an error: ${state.errors.join('; ')}`);
			const r = shot.ready(state);
			if (r.error) throw new Error(`refused: ${app} "${shot.title}": ${r.error}`);
			if (r.ready) return;
		}
		if (Date.now() > until) throw new Error(`refused: ${app} "${shot.title}" did not finish within ${timeout / 1000} s${logs.length ? ' (' + logs.slice(0, 5).join('; ') + ')' : ''}`);
		await sleep(100);
	}
}

/**
 * Opens one sample in a fresh Chrome and shoots its 3D view (with `linesAlone`, its lines alone: see `watcher`). Returns `{ png, width, height, ms, reshots, blocked, chrome, notes, markup, window, hidden }` (`window`: the whole window, for tracing a difference; `hidden`: what `hideOverlaps` hid),
 * or throws a refusal naming the sample (still "Building", an error, a time-out, a picture that keeps changing).
 */
export async function shoot(app, shot, { chrome = findChrome().chrome, flags = GPU_FLAGS, timeout = DEFAULT_TIMEOUT, linesAlone = false } = {}) {
	const { b, send, value, product, blocked, t0 } = await openApp(app, shot, { chrome, flags, timeout, linesAlone });
	try {
		await value(frames);
		const { view, status } = APPS[app];
		const said = await value(`(document.querySelector(${JSON.stringify(status)}) || document.body).innerText`);
		if (/Building/.test(said)) throw new Error(`refused: ${app} "${shot.title}" still shows "${said.trim().slice(0, 80)}"`);
		const box = await value(`(() => { const r = document.querySelector(${JSON.stringify(view)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
		const clip = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height), scale: 1 };
		if (!(clip.width > 0 && clip.height > 0)) throw new Error(`refused: ${app} "${shot.title}": the 3D view ${view} has no size`);
		const hidden = await value(hideOverlaps(view));
		await value(frames);
		let previous = null, reshots = 0;
		for (;;) {
			const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false });
			const png = Buffer.from(data, 'base64');
			if (previous !== null && previous.equals(png)) {
				const late = JSON.parse(await value('JSON.stringify(window.__shots.errors)'));
				if (late.length > 0) throw new Error(`refused: ${app} "${shot.title}" reported an error: ${late.join('; ')}`);
				const { width, height } = decode(png);
				const notes = JSON.parse(await value('JSON.stringify(window.__shots.notes || [])'));
				// the 3D view's own markup (the canvas's attributes, the labels and their positions), to tell, when two
				// pictures differ, whether the page differed or only its drawing
				const markup = await value(`document.querySelector(${JSON.stringify(view)}).innerHTML`);
				const whole = Buffer.from((await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })).data, 'base64');
				return { png, width, height, ms: Date.now() - t0, reshots, blocked, chrome: product, notes, markup, window: whole, hidden };
			}
			if (previous !== null) reshots++;
			if (reshots > MAX_RESHOTS) throw new Error(`refused: ${app} "${shot.title}": its picture still changed after ${MAX_RESHOTS} shots two frames apart`);
			previous = png;
			await value(frames);
		}
	} finally {
		await b.close();
	}
}

// ------------------------------------------------------------------------------------------------ the diagnosis

/**
 * What the browser itself reports on one sample (how the 2026-12-10 stall was found): the console, the exceptions, the
 * page's errors, whether a `webgl2` and a `webgl` context can be made, the WebGL renderer's name, the GPU report
 * (`SystemInfo.getInfo`), what the page shows after `seconds`, and whether it finished.
 */
export async function diagnose(app, shot, { chrome = findChrome().chrome, flags = GPU_FLAGS, seconds = 30 } = {}) {
	const b = await launch(chrome, flags);
	const report = { flags, console: [], exceptions: [], blocked: [] };
	try {
		const { cdp } = b;
		const version = await cdp.send('Browser.getVersion');
		report.chrome = browserLabel(version.product, chrome);
		const info = await cdp.send('SystemInfo.getInfo').catch(e => ({ error: e.message }));
		report.gpu = info.error ? { error: info.error } : { devices: info.gpu.devices.map(d => `${d.vendorString} ${d.deviceString}`.trim()),
			featureStatus: info.gpu.featureStatus, driverBugWorkarounds: info.gpu.driverBugWorkarounds.length, auxAttributes: { glRenderer: info.gpu.auxAttributes?.glRenderer, glVersion: info.gpu.auxAttributes?.glVersion } };
		const { targetInfos } = await cdp.send('Target.getTargets');
		const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId, flatten: true });
		const send = (m, p) => cdp.send(m, p, sessionId);
		cdp.on(m => {
			if (m.sessionId !== sessionId) return;
			if (m.method === 'Fetch.requestPaused') { report.blocked.push(m.params.request.url); send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }).catch(e => report.console.push('blocking: ' + e.message)); }
			if (m.method === 'Runtime.consoleAPICalled') report.console.push(`${m.params.type}: ` + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
			if (m.method === 'Log.entryAdded') report.console.push(`log ${m.params.entry.level} (${m.params.entry.source}): ${m.params.entry.text.slice(0, 300)}`);
			if (m.method === 'Runtime.exceptionThrown') report.exceptions.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 500));
		});
		await send('Runtime.enable');
		await send('Log.enable');
		await send('Page.enable');
		if (process.platform === 'darwin') await send('Page.setFontFamilies', { fontFamilies: MAC_FONT_FAMILIES });
		await send('Fetch.enable', { patterns: [ { urlPattern: 'http://*' }, { urlPattern: 'https://*' } ] });
		await send('Emulation.setDeviceMetricsOverride', { width: WINDOW.width, height: WINDOW.height, deviceScaleFactor: 1, mobile: false });
		await send('Page.addScriptToEvaluateOnNewDocument', { source: watcher(shot.storage) });
		await send('Page.navigate', { url: shot.url });
		const value = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
		const t0 = Date.now();
		let ready = { ready: false };
		while (Date.now() - t0 < seconds * 1000) {
			const st = await value('window.__shots ? JSON.stringify(window.__shots) : null');
			if (st !== null) { ready = shot.ready(JSON.parse(st)); if (ready.ready || ready.error) break; }
			await sleep(200);
		}
		report.finished = ready.ready ? `in ${((Date.now() - t0) / 1000).toFixed(1)} s` : ready.error ?? `not within ${seconds} s`;
		report.webgl = await value(`(() => { const o = {}; for (const k of [ 'webgl2', 'webgl' ]) { const c = document.createElement('canvas').getContext(k); o[k] = c === null ? null : (c.getParameter(c.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? c.RENDERER) || 'a context'); } return o; })()`);
		report.shows = (await value(`(document.querySelector(${JSON.stringify(APPS[app].status)}) || document.body).innerText`) || '').trim().slice(0, 200);
		report.state = JSON.parse(await value('JSON.stringify(window.__shots || null)'));
		if (report.state) report.state = { posted: report.state.posted.length, replies: report.state.replies.map(r => r.kind ?? r.id), errors: report.state.errors };
		return report;
	} finally {
		await b.close();
	}
}

// ------------------------------------------------------------------------------------------------ the time of an edit (--time)

/** How long a page is left after it wakes, before an edit is made on it, in ms: its pending frames and tasks run first. */
export const WAKE_MS = 500;

/** The warm-up edits per build, dropped, before the timed ones (as speed.mjs). */
export const TIME_WARMUPS = 2;

/**
 * The order the builds take turns in, in the browser (speed.mjs `ORDERS`): the Thue-Morse sequence (`thueMorse`, the
 * owner's decision of 2026-12-13 on #194, issuecomment-7670186422). The alternating order lined up with a worker that
 * collects its garbage every 2nd edit: on the viewer's "Appliance lid" the after build timed against itself read +0.48%
 * in one order and +40.66% in the other (docs/check-pages.md, "How speed is measured"). The Node table keeps `order`.
 */
export const BROWSER_ORDER = 'thue-morse';

/**
 * One row of the browser's times (#194, D-07, plan 02-08): from the runs of the two builds (ms, in `order`'s order, run i
 * of one paired with run i of the other, an even count) and the scene's own time measured in Node for the same edit
 * (`sceneMs`, its balanced median, or null), the medians and spreads, the paired differences, what the after build adds
 * to the edit (balanced over the order the builds ran in, speed.mjs `balanced`: the verdict, the owner's decisions of
 * 2026-12-11 and 2026-12-12), both orders' medians (`orders`), and the scene's share (the Node scene time over the
 * browser's balanced after time minus it). `ok` when both are at most `limit`; `why` says what is not. `order` names the
 * run order the runs were made in (`BROWSER_ORDER` by default; a times.json without one ran `alternating`).
 */
export function timeRow({ before, after, sceneMs, limit = SHARE_LIMIT, order = BROWSER_ORDER }) {
	const bal = balanced(before, after, orderOf(order));
	const pairs = after.map((x, i) => x - before[i]), b = spread(before), a = spread(after);
	const added = bal.added;
	// the share of the scene in what is not the scene: a scene time as long as the browser's whole edit, or longer, leaves
	// nothing that is not the scene, so no share can be read (a negative one would pass the limit, #353)
	const rest = sceneMs === null ? null : bal.after - sceneMs;
	const share = rest === null || !(rest > 0) ? null : sceneMs / rest;
	const why = [];
	if (!(added <= limit)) why.push(`adds ${(100 * added).toFixed(2)}% to the edit, over ${100 * limit}%`);
	if (sceneMs !== null && share === null) why.push(`the scene's ${sceneMs.toFixed(1)} ms in Node is not less than the browser's ${bal.after.toFixed(1)} ms: no share can be read`);
	else if (share === null) why.push('no scene time measured in Node for this edit');
	else if (!(share <= limit)) why.push(`the scene's share is ${(100 * share).toFixed(2)}%, over ${100 * limit}%`);
	return { runs: after.length, before: { ...b, all: before }, after: { ...a, all: after }, diff: a.median - b.median, pairDiff: spread(pairs), added,
		orders: { beforeFirst: bal.beforeFirst, afterFirst: bal.afterFirst }, afterBalanced: bal.after, sceneMs, share, ok: why.length === 0, why };
}

/**
 * The scene's own time in Node (ms) for a sample, from a speed.json (speed.mjs on this branch): an editor sample's
 * balanced median by title (`sceneMsOf`: its runs ran in both orders), a viewer example's median by id (`--apps viewer`:
 * the viewer's scene is timed on one build, with no order to balance). null when the file has none, and for a sample
 * timed on opening (`how` "open": the browser reloads the page, which is not the edit Node timed).
 */
export function nodeSceneTime(speed, app, sample, how = null) {
	// a sample timed on opening (the page reloaded, #353) does no edit: Node's time of an edit is not its scene's time
	if (how === 'open') return null;
	if (app === 'editor') {
		const row = (speed.samples || []).find(r => r.title === sample.title && r.edit != null);
		return row === undefined ? null : sceneMsOf(row).balanced;
	}
	const row = ((speed.viewer || {}).examples || []).find(r => r.id === sample.id);
	return row === undefined ? null : row.sceneMs.median;
}

/**
 * How the editor's edit of a sample is made: the number or text the speed table edits for it (`row.edit.path`, which is
 * `nodes.<id>.in.<key>`), so that the browser and Node time the same change, or else the first `number` node's value.
 * `{ path, node, key, given }`, or null when neither is there.
 */
export function editorEdit(doc, row) {
	let p = row != null && row.edit != null ? row.edit.path.split('.') : null;
	if (p === null) {
		const id = Object.keys(doc.nodes).find(k => doc.nodes[k].type === 'number' && Number.isFinite(doc.nodes[k].in?.value));
		if (id !== undefined) p = [ 'nodes', id, 'in', 'value' ];
	}
	if (p === null || p.length !== 4 || p[0] !== 'nodes' || p[2] !== 'in' || doc.nodes[p[1]]?.in?.[p[3]] === undefined) return null;
	return { path: p, node: p[1], key: p[3], given: row != null && row.edit != null && row.edit.given === true };
}

// A page expression that finds the field showing a node's input and returns `{ selector, index }` to find it again, or
// null: the number field `#p-<node>-<key>` (editor/main.tsx's ParamControl), else the input of the node's box in the graph
// whose text is the document's (a profile written as text).
const fieldOf = (node, key, text) => `(() => {
	const byId = document.getElementById(${JSON.stringify(`p-${node}-${key}`)});
	if (byId !== null && byId.tagName === 'INPUT') return { selector: '#' + CSS.escape(byId.id), index: 0 };
	const selector = '.react-flow__node[data-id=' + JSON.stringify(${JSON.stringify(node)}) + '] input';
	const all = [ ...document.querySelectorAll(selector) ], index = all.findIndex(e => e.value.trim() === ${JSON.stringify(String(text).trim())});
	return index < 0 ? null : { selector, index };
})()`;

/**
 * Times the edit of each sample of `apps` in the browser, before and after (`--time N`): per sample, one Chrome per build
 * on a fresh profile, both opening the sample; then `TIME_WARMUPS` edits per build, dropped, and N timed ones, the builds
 * taking turns in `BROWSER_ORDER` (the Thue-Morse sequence), each edit made from outside through the app's own control. The editor's: the
 * field showing the number or text the speed table edits (`editorEdit`), focused, its text selected and replaced
 * (`Input.insertText`) with the value of run k (`editedDocument`: times 1 + k/1000, as in Node), and committed with an
 * Enter key; the page must send exactly that value. The viewer's: its example menu set to the example and its change
 * event sent, as choosing it does. A sample with no such field is timed on opening (the page reloaded) and says so.
 * The time of an edit is the watcher's (see `watcher`, `timeOf`): from the app's request to its worker to the end of the
 * first drawing after the reply that redraws, less the page's wait for the animation frame it drew in. Between its edits a build's page is set aside (its window minimized, so the page is
 * hidden and draws no frame: the viewer draws every frame), so that it takes no processor time from the other's. Writes `<out>/times.json`.
 */
async function times(opt, root, before, { chrome, flags, timeout }, log) {
	const speed = JSON.parse(readFileSync(opt['scene-times'], 'utf8'));
	const runs = Number(opt.time), out = path.resolve(opt.out);
	mkdirSync(out, { recursive: true });
	const record = { chrome: null, flags, window: WINDOW, machine: machine(), made: new Date().toISOString(), runs, warmups: TIME_WARMUPS, order: BROWSER_ORDER, limit: SHARE_LIMIT,
		before: { commit: commitOf(before) }, after: { commit: commitOf(root) }, sceneTimes: { file: path.basename(opt['scene-times']), commit: speed.commit ?? null, viewer: speed.viewer ? speed.viewer.commit : null }, asleep: true, rows: [] };
	const samples = { before: await loadSamples(before), after: await loadSamples(root) };
	// the self-test first (speed.mjs `selfTest`, the owner's decision of 2026-12-12 on #194): the after build timed against
	// itself, two browsers of it, exactly as two builds are timed below; no row is timed unless it passes
	const app0 = opt.apps[0], s0 = quickest(app0, pick(await shotsOf(app0, root), opt.only), speed, samples.after);
	const t = await timeSample(app0, { before: s0, after: s0 }, { samples, speed, runs, record }, { chrome, flags, timeout }, log);
	const tested = { app: app0, id: s0.id, title: s0.title, runs: t.runs, before: t.before, after: t.after, orders: t.orders, added: t.added, ...selfTestVerdict(t.orders) };
	record.selfTest = selfTestSummary([ tested ]);
	writeFileSync(path.join(out, 'times.json'), JSON.stringify(record, null, 2) + '\n');
	log(selfTestLine(tested));
	if (!record.selfTest.ok) throw new Error(`refused: ${record.selfTest.why}`);
	for (const app of opt.apps) {
		const lists = { before: await shotsOf(app, before), after: pick(await shotsOf(app, root), opt.only) };
		for (const s of lists.after) {
			const other = lists.before.find(x => x.id === s.id);
			if (other === undefined) { record.rows.push({ app, id: s.id, title: s.title, refused: 'not in the before build' }); continue; }
			try {
				record.rows.push(await timeSample(app, { before: other, after: s }, { samples, speed, runs, record }, { chrome, flags, timeout }, log));
			} catch (e) {
				record.rows.push({ app, id: s.id, title: s.title, refused: e.message });
				log(`${app} "${s.title}": ${e.message}`);
			}
			writeFileSync(path.join(out, 'times.json'), JSON.stringify(record, null, 2) + '\n');
		}
	}
	writeFileSync(path.join(out, 'times.json'), JSON.stringify(record, null, 2) + '\n');
	const bad = record.rows.filter(r => r.refused).map(r => `${r.app} "${r.title}": ${r.refused}`);
	if (bad.length > 0) throw new Error(`times.json written to ${out}, but some samples could not be timed:\n${bad.join('\n')}`);
	return record;
}

/**
 * The sample of `list` (shotsOf's, for `app`) with the quickest edit in Node, from the scene times' speed.json (the
 * editor's before median, the viewer worker's median), where the self-test runs: an order effect from what an edit leaves
 * running weighs most on the quickest edit. The first of the list when speed.json times none of them.
 */
export function quickest(app, list, speed, samples) {
	const msOf = s => {
		if (app === 'viewer') { const e = ((speed.viewer || {}).examples || []).find(x => x.id === s.id); return e ? e.workerMs.median : Infinity; }
		const sample = samples.find(x => slug(x.title) === s.id), row = sample && (speed.samples || []).find(r => r.title === sample.title && r.edit != null);
		return row ? row.before.median : Infinity;
	};
	if (list.length === 0) throw new Error(`no ${app} sample to run the self-test on`);
	return list.reduce((a, s) => msOf(s) < msOf(a) ? s : a);
}

// one sample on both builds: the two pages opened, the edit found, the warm-ups and the timed runs
async function timeSample(app, shots, { samples, speed, runs, record }, { chrome, flags, timeout }, log) {
	const s = shots.after;
	let plan = { how: app === 'viewer' ? 'example' : 'open', control: app === 'viewer' ? '#example' : null, path: null, given: false };
	let doc = null, redraw = null;
	if (app === 'editor') {
		const sample = samples.after.find(x => slug(x.title) === s.id);
		doc = sample.doc;
		redraw = doc.view != null && doc.view.shelf != null ? 'shelf' : 'result';
		const row = (speed.samples || []).find(r => r.title === sample.title) ?? null;
		const e = editorEdit(doc, row);
		if (e !== null) plan = { how: 'field', control: null, path: e.path, given: e.given, node: e.node, key: e.key };
	}
	const pages = {};
	try {
		// both open at once; when one is refused, the other's browser is closed too (finally, below)
		const tries = await Promise.allSettled([ 'before', 'after' ].map(side => openApp(app, shots[side], { chrome, flags, timeout })));
		tries.forEach((t, i) => { if (t.status === 'fulfilled') pages[i === 0 ? 'before' : 'after'] = t.value; });
		const failed = tries.find(t => t.status === 'rejected');
		if (failed !== undefined) throw failed.reason;
		const opened = [ pages.before, pages.after ];
		record.chrome = opened[1].product;
		log(`${app} "${s.title}": opened on both builds in ${((Date.now() - Math.min(opened[0].t0, opened[1].t0)) / 1000).toFixed(1)} s`);
		if (plan.how === 'field') {
			const base = plan.path.reduce((x, k) => x[k], doc);
			const found = {};
			for (const side of [ 'before', 'after' ]) found[side] = await pages[side].value(fieldOf(plan.node, plan.key, base));
			if (found.before === null || found.after === null || JSON.stringify(found.before) !== JSON.stringify(found.after)) {
				log(`${app} "${s.title}": no field shows ${plan.path.join('.')} on ${found.before === null ? 'the before' : 'the after'} build; timed on opening`);
				plan = { how: 'open', control: null, path: plan.path, given: plan.given, missing: true };
			} else plan.control = found.after;
		}
		for (const side of [ 'before', 'after' ]) await lifecycle(pages[side], 'asleep', record);
		const got = { before: [], after: [] }, reply = { before: [], after: [] }, page = { before: [], after: [] }, raw = { before: [], after: [] }, wait = { before: [], after: [] };
		// the parts each build drew at each edit, warm-ups included (speed.mjs sameParts, #467)
		const drew = [];
		const total = TIME_WARMUPS + runs, notes = new Set();
		for (let j = 0; j < total; j++) {
			const timed = j >= TIME_WARMUPS, sequence = timed ? orderOf(BROWSER_ORDER)(runs)[j - TIME_WARMUPS] : [ 'before', 'after' ];
			const sides = {};
			for (const side of sequence) {
				const r = await timeOne(app, shots[side], pages[side], plan, { doc, redraw, k: j + 1, timeout, record });
				sides[side] = r.drew;
				if (r.note) notes.add(`${side}: ${r.note}`);
				if (timed) { got[side].push(r.ms); reply[side].push(r.reply); page[side].push(r.page); raw[side].push(r.raw); wait[side].push(r.wait); }
				log(`${app} "${s.title}" ${side} ${timed ? 'run ' + (j - TIME_WARMUPS + 1) + '/' + runs : 'warm-up ' + (j + 1)}: ${r.ms.toFixed(1)} ms (reply ${r.reply.toFixed(1)}, page ${r.page.toFixed(1)}, frame wait ${r.wait.toFixed(1)} left out)`);
			}
			if (sides.before !== null && sides.after !== null) drew.push(sides);
		}
		const row = timeRow({ before: got.before, after: got.after, sceneMs: nodeSceneTime(speed, app, s, plan.how) });
		// a before build that draws other parts than the after build times another shelf: the row gives no verdict (#467)
		const beforeDraws = sameParts(drew);
		if (!beforeDraws.ok) log(`${app} "${s.title}": no verdict: the before build does not draw this sample: ${beforeDraws.why}`);
		const edit = { how: plan.how, control: plan.control, path: plan.path === null ? null : plan.path.join('.'), given: plan.given, ...(plan.missing ? { missing: true } : {}) };
		log(`${app} "${s.title}": before ${row.before.median.toFixed(1)} ms, after ${row.after.median.toFixed(1)} ms, added ${(100 * row.added).toFixed(2)}% balanced (${orderLine(row.orders)}), share ${row.share === null ? 'none' : (100 * row.share).toFixed(2) + '%'}, ${row.ok ? 'ok' : row.why.join('; ')}`);
		return { app, id: s.id, title: s.title, edit, ...row, beforeDraws, notes: [ ...notes ], reply: { before: spread(reply.before), after: spread(reply.after) }, page: { before: spread(page.before), after: spread(page.after) },
			raw: { before: { ...spread(raw.before), all: raw.before }, after: { ...spread(raw.after), all: raw.after } }, wait: { before: spread(wait.before), after: spread(wait.after) } };
	} finally {
		for (const p of Object.values(pages)) await p.b.close();
	}
}

// a build's page set aside between its edits (its window minimized, so the page is hidden and draws no frame), or woken
// for one (the window restored, and the page visible again); when the browser refuses, the run goes on with every page
// awake, and times.json says so (`asleep: false`)
async function lifecycle(p, state, record) {
	if (!record.asleep) return;
	try {
		const cdp = p.b.cdp;
		if (p.windowId === undefined) {
			const { targetInfos } = await cdp.send('Target.getTargets');
			p.windowId = (await cdp.send('Browser.getWindowForTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId })).windowId;
		}
		await cdp.send('Browser.setWindowBounds', { windowId: p.windowId, bounds: { windowState: state === 'asleep' ? 'minimized' : 'normal' } });
		if (state === 'awake') {
			const until = Date.now() + 10000;
			while (await p.value('document.visibilityState') !== 'visible') {
				if (Date.now() > until) throw new Error('the page stayed hidden');
				await sleep(20);
			}
		}
	} catch { record.asleep = false; }
}

// one edit on one build's page: woken, the timing asked of the watcher, the edit made, its time read, the page left idle
async function timeOne(app, shot, p, plan, { doc, redraw, k, timeout, record }) {
	await lifecycle(p, 'awake', record);
	await p.value(frames);
	await sleep(WAKE_MS);
	const want = plan.path === null ? null : plan.path.reduce((x, key) => x[key], editedDocument(doc, plan.path, k));
	await p.value(`(window.__shots.timing = ${JSON.stringify({ app, redraw, watch: plan.how === 'field' ? plan.path : null })}, true)`);
	if (plan.how === 'field') {
		const focused = await p.value(`(() => { const e = document.querySelectorAll(${JSON.stringify(plan.control.selector)})[${plan.control.index}]; if (!e) return false; e.focus(); e.select(); return document.activeElement === e; })()`);
		if (!focused) throw new Error(`the field ${plan.control.selector} could not be focused`);
		await p.send('Input.insertText', { text: String(want) });
		const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
		await p.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...enter });
		await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
	} else if (plan.how === 'example') {
		await p.value(`(() => { const e = document.getElementById('example'); e.value = ${JSON.stringify(shot.id)}; e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()`);
	} else {
		// timed on opening: the watcher's timing is set again by a script run before the page's, then the page reloads
		if (p.openScript === undefined) p.openScript = (await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__shots.timing = ${JSON.stringify({ app, redraw, watch: null })};` })).identifier;
		await p.send('Page.reload', {});
	}
	const until = Date.now() + timeout;
	let T = null;
	for (;;) {
		const st = await p.value('window.__shots ? JSON.stringify({ timing: window.__shots.timing, errors: window.__shots.errors }) : null').catch(() => null);
		if (st !== null) {
			const x = JSON.parse(st);
			if (x.errors.length > 0) throw new Error(`the page reported an error: ${x.errors.join('; ')}`);
			T = x.timing;
			if (T !== null && T.error) throw new Error(T.error);
			if (T !== null && T.end !== undefined) break;
		}
		if (Date.now() > until) throw new Error(`no redrawn picture within ${timeout / 1000} s (${T === null || T.start === undefined ? 'no request was sent' : T.reply === undefined ? 'no reply' : 'nothing drawn after the reply'})`);
		await sleep(50);
	}
	if (plan.how === 'field' && T.value !== want) throw new Error(`the page sent ${JSON.stringify(T.value)} for ${plan.path.join('.')}, not the ${JSON.stringify(want)} typed`);
	if (app === 'viewer' && T.ask.example !== shot.id) throw new Error(`the page asked for ${T.ask.example}, not ${shot.id}`);
	await settled(app, shot, p.value, Date.now() + timeout, [], timeout);
	// the parts this edit drew (#467), from the replies to the request that redrew (not a superseded one): what the before
	// build is held to; the viewer's answers carry no parts, so its rows are not held to it
	const drew = app === 'editor' ? JSON.parse(await p.value(`JSON.stringify(window.__shots.replies.filter(b => b.seq === ${JSON.stringify(T.answered.seq)} && b.view === ${JSON.stringify(T.answered.view)} && b.drew !== undefined).map(b => b.drew).sort())`)) : null;
	await p.value('(window.__shots.timing = null, true)');
	await lifecycle(p, 'asleep', record);
	return { ...timeOf(T), ...(T.note ? { note: T.note } : {}), drew };
}

/**
 * An edit's time from the watcher's timing record (see `watcher`), in ms: from the request to the end of the drawing, less
 * the time the page only waited for the animation frame it drew in (`wait`: from the moment its listeners of the reply
 * returned to the frame's time, when the drawing was in a frame that began after them; 0 otherwise). That wait is set by
 * where the reply fell in the display's frame (0 to 16.7 ms at 60 Hz), not by either build, so it is left out of `ms` and
 * kept as `raw` and `wait`. `reply`: the request to the reply; `page`: the reply to the end of the drawing, less the wait.
 */
export function timeOf(T) {
	const handled = T.handled ?? T.reply;
	const wait = T.frame !== null && T.frame !== undefined && T.frame > handled ? T.frame - handled : 0;
	return { ms: T.end - T.start - wait, raw: T.end - T.start, wait, reply: T.reply - T.start, page: T.end - T.reply - wait };
}

// ------------------------------------------------------------------------------------------------ the builds

/** The newest modification time of the files under `dir`, skipping the directories named in `skip`. */
function newest(dir, skip = new Set()) {
	let t = 0;
	if (!existsSync(dir)) return t;
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		if (skip.has(e.name)) continue;
		const p = path.join(dir, e.name);
		t = Math.max(t, e.isDirectory() ? newest(p, skip) : statSync(p).mtimeMs);
	}
	return t;
}

/**
 * Why the built app of `root` cannot be shot, or null: no `<app>/dist/index.html`, or one older than the sources it
 * bundles (the app's own files, src/ and the test fixtures the editor's samples import), by file times.
 */
export function staleApp(app, root) {
	const html = path.join(root, app, 'dist', 'index.html');
	if (!existsSync(html)) return `no ${app}/dist/index.html in ${root}: run npm run ${app} there`;
	const sources = Math.max(newest(path.join(root, app), new Set([ 'dist' ])), newest(path.join(root, 'src')), app === 'editor' ? newest(path.join(root, 'test', 'fixtures')) : 0);
	if (statSync(html).mtimeMs < sources) return `${app}/dist/index.html in ${root} is older than its sources: run npm run ${app} there`;
	return null;
}

// ------------------------------------------------------------------------------------------------ the command

function options(argv) {
	const opt = { app: null, root: '.', before: null, only: null, repeat: '1', out: null, chrome: null, 'before-chrome': null, timeout: String(DEFAULT_TIMEOUT / 1000), diagnose: false, flags: null, seconds: '30', time: null, 'scene-times': null, mask: null };
	for (let i = 0; i < argv.length; i++) {
		const k = argv[i].replace(/^--/, '');
		if (!argv[i].startsWith('--') || !(k in opt)) throw new Error(`unknown argument ${argv[i]}`);
		if (k === 'diagnose') opt.diagnose = true;
		else opt[k] = argv[++i];
	}
	if (opt.app === null) throw new Error('give --app with editor, viewer or playground, or several joined by commas');
	opt.apps = opt.app.split(',');
	for (const a of opt.apps) if (!(a in APPS)) throw new Error(`no app "${a}": give --app with editor, viewer or playground, or several joined by commas`);
	if (opt['before-chrome'] !== null && (opt.before === null || opt.time !== null || opt.diagnose)) throw new Error('refused: --before-chrome shoots the before side of the pictures in another browser: give it with --before <root>, without --time or --diagnose');
	if (opt.mask !== null) {
		if (!MASK_KINDS.includes(opt.mask)) throw new Error(`refused: --mask ${opt.mask}: the masks are ${MASK_KINDS.join(', ')}`);
		if (opt.before === null || opt.time !== null || opt.diagnose || opt['before-chrome'] !== null) throw new Error('refused: --mask shoots the masks of the pairs that differ: give it with --before <root>, without --time, --diagnose or --before-chrome (two browsers would put every line in the mask)');
		const fat = opt.apps.filter(a => a !== 'viewer');
		if (fat.length > 0) throw new Error(`refused: --mask lines works on the viewer only, whose lines are WebGL lines; the ${fat.join(' and ')} draw${fat.length === 1 ? 's' : ''} lines as triangles (three's LineSegments2), which the lines-alone picture hides`);
	}
	if (opt.time !== null) {
		const n = Number(opt.time);
		const why = runsRefusal(n);
		if (why !== null) throw new Error(`refused: --time ${opt.time} timed runs per build; ${why}`);
		if (opt.before === null) throw new Error('refused: --time compares two builds: give --before <root>');
		if (opt['scene-times'] === null) throw new Error('refused: --time needs the scene times measured in Node: give --scene-times <speed.json>');
	}
	return opt;
}

/**
 * The masks `--mask` can shoot (#413): `lines`, each build's view drawn with its lines alone (`watcher`'s `linesAlone`),
 * whose differing pixels are the mask (png.mjs `maskOf`).
 */
export const MASK_KINDS = [ 'lines' ];

/** The counts of a `compareRule` result that a pair's record keeps (its pixel list and picture go in files). */
export const ruleCounts = r => ({ differing: r.differing, over: r.over, offEdge: r.offEdge, wide: r.wide, faint: r.faint, pass: r.pass, failing: r.failing });

/** A pixel count in words: "0 pixels differ", "1 pixel differs", "12 pixels differ". */
export const differWords = n => n === 1 ? '1 pixel differs' : `${n} pixels differ`;

/**
 * Shoots each sample of `apps` on the two roots, alternating which goes first from one sample to the next so that a
 * drift of the machine falls on both (with `--repeat N`, each build N times, its shots required identical), and writes
 * `<out>/<app>/<id>.before.png`, `.after.png`, `.diff.png` when they
 * differ, and `<out>/screens.json`: the browser (with `--before-chrome`, the before side's too, as `beforeChrome`), the flags, both roots' commits, and per app and sample the two
 * pictures' paths (relative to screens.json), their size and the count of differing pixels. A sample missing from one
 * root is recorded with `missing` naming the root; one that could not be shot with `refused` and its reason, and the run
 * then fails once every sample has been tried. With `--mask lines` (#413), each pair whose pictures differ is shot again
 * on both builds with its lines alone (`<id>.before.lines.png`, `<id>.after.lines.png`, each in its side's browser), and
 * its row gets `mask: { kind, before, after, pixels }` (`pixels`: the mask's count, png.mjs `maskOf`), or
 * `mask: { kind, refused }` when those could not be shot.
 */
async function pairs(opt, root, before, { chrome, beforeChrome = chrome, flags, timeout }, log) {
	const out = path.resolve(opt.out);
	const roots = { before, after: root }, browsers = { before: beforeChrome, after: chrome };
	const repeat = Number(opt.repeat);
	const record = { chrome: null, ...(beforeChrome !== chrome ? { beforeChrome: null } : {}), flags, window: WINDOW, repeat, made: new Date().toISOString(), before: { commit: commitOf(before) }, after: { commit: commitOf(root) }, apps: [] };
	let n = 0;
	for (const app of opt.apps) {
		const dir = path.join(out, app);
		mkdirSync(dir, { recursive: true });
		const lists = { before: await shotsOf(app, before), after: pick(await shotsOf(app, root), opt.only) };
		const samples = [];
		for (const s of lists.after) {
			const other = lists.before.find(x => x.id === s.id);
			if (other === undefined) { samples.push({ id: s.id, title: s.title, missing: 'before' }); log(`${app} "${s.title}": not in the before build`); continue; }
			const got = {}, shotMs = {};
			let refused = null;
			for (const side of n++ % 2 === 0 ? [ 'before', 'after' ] : [ 'after', 'before' ]) {
				try {
					// with --repeat N, each build is shot N times and its shots must be identical before the pair is compared
					const shots = [];
					for (let k = 0; k < repeat; k++) {
						const r = await shoot(app, side === 'before' ? other : s, { chrome: browsers[side], flags, timeout });
						record[side === 'before' && beforeChrome !== chrome ? 'beforeChrome' : 'chrome'] = r.chrome;
						shots.push(r);
						log(`${app} "${s.title}" ${side} (${roots[side]})${repeat > 1 ? ` shot ${k + 1}/${repeat}` : ''}: ${r.width} by ${r.height}, ${(r.ms / 1000).toFixed(1)} s${r.notes.length ? ', note: ' + r.notes[0] : ''}`);
					}
					const first = decode(shots[0].png), counts = shots.slice(1).map(x => diff(first, decode(x.png)).count);
					if (counts.some(c => c > 0)) throw new Error(`its ${repeat} shots of the same build differ, by ${counts.join(', ')} pixels against the first`);
					writeFileSync(path.join(dir, `${s.id}.${side}.png`), shots[0].png);
					got[side] = shots[0];
					shotMs[side] = shots.map(x => x.ms);
				} catch (e) {
					refused = `${side}: ${e.message}`;
					log(`${app} "${s.title}" ${refused}`);
					break;
				}
			}
			if (refused !== null) { samples.push({ id: s.id, title: s.title, refused }); continue; }
			const a = decode(got.before.png), b = decode(got.after.png);
			const sized = a.width === b.width && a.height === b.height;
			const d = sized ? diff(a, b) : null;
			const row = { id: s.id, title: s.title, before: `${app}/${s.id}.before.png`, after: `${app}/${s.id}.after.png`, width: b.width, height: b.height,
				differing: d === null ? b.width * b.height : d.count, sizes: sized ? null : `${a.width} by ${a.height} before, ${b.width} by ${b.height} after`, diff: null, hidden: got.after.hidden, shotMs, rule: null };
			if (sized) {
				// the owner's rule (a), computed (png.mjs compareRule): its counts here, its pixel list beside the pictures
				const r = compareRule(a, b);
				row.rule = ruleCounts(r);
				row.rulePixels = `${app}/${s.id}.rule.json`;
				writeFileSync(path.join(out, row.rulePixels), JSON.stringify(r.pixels) + '\n');
				if (r.differing > 0) { row.rulePng = `${app}/${s.id}.rule.png`; writeFileSync(path.join(out, row.rulePng), encode(r.image)); }
				if (r.differing > 0 && opt.mask !== null) {
					try {
						const lines = {}, pics = {};
						for (const side of [ 'before', 'after' ]) {
							// shot --repeat times, like the pictures: a lines picture that changes between shots would widen the mask
							const xs = [];
							for (let k = 0; k < repeat; k++) xs.push(await shoot(app, side === 'before' ? other : s, { chrome: browsers[side], flags, timeout, linesAlone: true }));
							pics[side] = decode(xs[0].png);
							const counts = xs.slice(1).map(x => diff(pics[side], decode(x.png)).count);
							if (counts.some(c => c > 0)) throw new Error(`its ${repeat} lines-alone shots of the ${side} build differ, by ${counts.join(', ')} pixels against the first`);
							lines[side] = `${app}/${s.id}.${side}.lines.png`;
							writeFileSync(path.join(out, lines[side]), xs[0].png);
						}
						const m = maskOf(pics.before, pics.after);
						row.mask = { kind: opt.mask, before: lines.before, after: lines.after, pixels: m.pixels };
						log(`${app} "${s.title}": its mask (${opt.mask} alone) holds ${m.pixels} pixels`);
					} catch (e) {
						row.mask = { kind: opt.mask, refused: e.message };
						log(`${app} "${s.title}": its mask could not be shot: ${e.message}`);
					}
				}
			}
			if (d !== null && d.count > 0) {
				row.diff = `${app}/${s.id}.diff.png`;
				writeFileSync(path.join(out, row.diff), encode(d.image));
				row.sameMarkup = got.before.markup === got.after.markup;
				for (const side of [ 'before', 'after' ]) { writeFileSync(path.join(dir, `${s.id}.${side}.html`), got[side].markup); writeFileSync(path.join(dir, `${s.id}.${side}.window.png`), got[side].window); }
			}
			samples.push(row);
			log(`${app} "${s.title}": ${row.sizes ?? differWords(row.differing)}`);
		}
		record.apps.push({ app, samples });
	}
	writeFileSync(path.join(out, 'screens.json'), JSON.stringify(record, null, 2) + '\n');
	const bad = record.apps.flatMap(a => a.samples.filter(x => x.refused).map(x => `${a.app} "${x.title}" ${x.refused}`));
	if (bad.length > 0) throw new Error(`screens.json written to ${out}, but some samples could not be shot:\n${bad.join('\n')}`);
	const same = sameBuildDiffers(record);
	if (same.length > 0) throw new Error(`screens.json written to ${out}, but one build pictured against itself differs (${record.beforeChrome ? '#317: the build pictured in two browsers' : '#169: the same build'} must give the same pixels):\n${same.join('\n')}`);
	return record;
}

/**
 * When both sides of a record are the same commit (`--root . --before .`, #169's determinism run), the pairs whose
 * pictures differ, one line each naming the sample and its count (or that it is missing from one side); else none. The
 * run fails on any: the same build must give the same pixels.
 * @param record the record `pairs` writes to screens.json
 */
export function sameBuildDiffers(record) {
	if (record.before.commit.sha !== record.after.commit.sha) return [];
	return record.apps.flatMap(a => a.samples.filter(x => !x.refused && (x.missing || x.differing !== 0))
		.map(x => `${a.app} "${x.title}": ${x.missing ? `not in the ${x.missing} side` : x.sizes ?? differWords(x.differing)}`));
}

/**
 * Runs the command. Without `--before`: each sample shot `--repeat` times, the shots compared; every sample is tried,
 * then the run fails if any of them was refused or had a differing pixel, naming each with its counts. With `--before <root>`: the
 * pairs (`pairs`), refusing a root whose tree is dirty. Either refuses an app build older than its sources. Returns the
 * summary (with `--before`, the record written to screens.json).
 */
export async function run(argv, log = () => {}) {
	const opt = options(argv);
	const root = path.resolve(opt.root), before = opt.before === null ? null : path.resolve(opt.before);
	const chrome = opt.chrome ?? findChrome().chrome, timeout = Number(opt.timeout) * 1000;
	if (!existsSync(chrome)) throw new Error(`no browser at ${chrome}: give --chrome <path> or set CHROME`);
	if (opt['before-chrome'] !== null && !existsSync(opt['before-chrome'])) throw new Error(`no browser at ${opt['before-chrome']}: give --before-chrome <path> an existing browser`);
	const flags = opt.flags === null ? GPU_FLAGS : opt.flags.split(/\s+/).filter(f => f !== '');
	for (const r of before === null ? [ root ] : [ root, before ]) {
		for (const app of opt.apps) { const why = staleApp(app, r); if (why !== null) throw new Error(`refused: ${why}`); }
	}
	if (opt.diagnose) {
		const out = [];
		for (const app of opt.apps) for (const s of pick(await shotsOf(app, root), opt.only)) out.push({ app, sample: s.title, ...await diagnose(app, s, { chrome, flags, seconds: Number(opt.seconds) }) });
		return out;
	}
	if (opt.out === null) throw new Error('give --out <dir>');
	const repeat = Number(opt.repeat);
	if (!Number.isInteger(repeat) || repeat < 1) throw new Error(`--repeat ${opt.repeat}: give a whole number of shots, 1 or more`);
	if (before !== null) {
		for (const r of [ root, before ]) {
			const dirty = stateOf(r).dirty;
			if (dirty.length > 0) throw new Error(`refused: the tree at ${r} has uncommitted changes (${dirty.slice(0, 3).join('; ')}): the pictures must describe one commit`);
		}
		return opt.time !== null ? times(opt, root, before, { chrome, flags, timeout }, log) : pairs(opt, root, before, { chrome, beforeChrome: opt['before-chrome'] ?? chrome, flags, timeout }, log);
	}
	const results = [], unstable = [];
	for (const app of opt.apps) {
		const dir = path.join(path.resolve(opt.out), app);
		mkdirSync(dir, { recursive: true });
		for (const s of pick(await shotsOf(app, root), opt.only)) {
			const shots = [];
			try {
				for (let k = 0; k < repeat; k++) {
					const r = await shoot(app, s, { chrome, flags, timeout });
					const file = path.join(dir, repeat === 1 ? `${s.id}.png` : `${s.id}.${k + 1}.png`);
					writeFileSync(file, r.png);
					shots.push({ file, ...r });
					log(`${app} "${s.title}" shot ${k + 1}/${repeat}: ${r.width} by ${r.height}, ${(r.ms / 1000).toFixed(1)} s, ${r.reshots} reshots${r.notes.length ? ', note: ' + r.notes[0] : ''}`);
				}
			} catch (e) {
				unstable.push(e.message);
				log(e.message);
				continue;
			}
			const first = decode(shots[0].png), counts = shots.slice(1).map(x => diff(first, decode(x.png)).count);
			results.push({ app, id: s.id, title: s.title, width: shots[0].width, height: shots[0].height, shots: shots.length, differing: counts, seconds: shots.map(x => x.ms / 1000), reshots: shots.map(x => x.reshots), notes: [ ...new Set(shots.flatMap(x => x.notes)) ], hidden: shots[0].hidden, chrome: shots[0].chrome });
			if (counts.some(c => c > 0)) {
				const same = shots.every(x => x.markup === shots[0].markup);
				for (const x of shots) { writeFileSync(x.file.replace(/\.png$/, '.html'), x.markup); writeFileSync(x.file.replace(/\.png$/, '.window.png'), x.window); }
				unstable.push(`${app} "${s.title}": its ${repeat} shots of the same build differ, by ${counts.join(', ')} pixels against the first (${shots.map(x => x.file).join(', ')}); the 3D view's markup is ${same ? 'the same in every shot' : 'not the same'} (written beside each picture, .html, with the whole window, .window.png)`);
			}
			log(`${app} "${s.title}": ${repeat} shots, ${repeat === 1 ? 'one shot' : counts.every(c => c === 0) ? 'all identical' : 'NOT identical'}`);
		}
	}
	if (unstable.length > 0) throw new Error(unstable.join('\n'));
	return { apps: opt.apps, root, chrome, flags, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		const out = await run(process.argv.slice(2), m => console.error(m));
		console.log(JSON.stringify(out, null, 2));
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}

