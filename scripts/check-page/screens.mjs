// Pictures of the apps (#194, D-02, D-03): the 3D view of the built editor (editor/dist/index.html) and viewer
// (viewer/dist/index.html), opened from file:// in the Google Chrome installed on the machine, headless, drawing WebGL
// with SwiftShader (Chrome's CPU implementation of the GPU). See docs/check-pages.md, "Pictures of the apps".
//
//   node scripts/check-page/screens.mjs --app editor|viewer [--root <root>] [--only <sample>] [--repeat N] --out <dir>
//   node scripts/check-page/screens.mjs --app editor|viewer [--root <root>] --before <root> [--only <sample>] --out <dir>
//   node scripts/check-page/screens.mjs --app editor|viewer [--root <root>] --only <sample> --diagnose [--flags "<flags>"]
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
import { decode, diff } from './png.mjs';
import { loadSamples } from './speed.mjs';

/** The Chrome used when neither `--chrome` nor the CHROME variable names one. */
export const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/**
 * The flags that make headless Chrome draw WebGL on SwiftShader, found on 2026-12-11 with Chrome 159.0.8154.58 on macOS
 * (docs/check-pages.md, "Pictures of the apps"). Without them headless Chrome draws on the machine's own GPU (Metal
 * through ANGLE on a Mac), so pictures would depend on the GPU; `--disable-gpu` and the older `--use-gl=swiftshader`
 * give no WebGL context at all (three.js throws "Error creating WebGL context"); `--use-angle=swiftshader` alone works
 * but through the "automatic fallback to software WebGL", which Chrome deprecates and asks to opt in to with
 * `--enable-unsafe-swiftshader` (safe here: the browser opens only the built apps from file://, with the network off).
 */
export const GPU_FLAGS = [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ];

/** The window every shot is taken in, in CSS pixels at device scale 1. */
export const WINDOW = { width: 1024, height: 768 };

/** How long a page may take to finish, by default, in ms. */
export const DEFAULT_TIMEOUT = 60000;

/** How many times a picture is taken again, two frames apart, before a page whose picture keeps changing is refused. */
export const MAX_RESHOTS = 20;

// the 3D view's element (the canvas's container) and the element that says "Building", per app
const APPS = {
	editor: { view: '.view3d', status: '.readout' },
	viewer: { view: '#stage', status: '#status' },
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
			const ws = new WebSocket(url);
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
 * `window.__shots`, a summary of every message posted to a `Worker` and from it, and the page's errors. With `storage`,
 * it first writes those localStorage entries (the viewer reads its example there).
 */
export function watcher(storage = {}) {
	return `(() => {
	const storage = ${JSON.stringify(storage)};
	const s = window.__shots = { posted: [], replies: [], errors: [] };
	try { for (const k of Object.keys(storage)) localStorage.setItem(k, storage[k]); } catch (e) { s.errors.push('localStorage: ' + e.message); }
	const brief = m => {
		if (m === null || typeof m !== 'object') return { kind: typeof m };
		const o = {};
		for (const k of [ 'kind', 'view', 'seq', 'id', 'ok', 'superseded', 'example', 'error', 'message' ]) if (m[k] !== undefined) o[k] = typeof m[k] === 'object' ? String(m[k]) : m[k];
		if (m.doc && typeof m.doc === 'object' && m.doc.nodes) o.nodes = Object.keys(m.doc.nodes).sort().join(',');
		return o;
	};
	const W = window.Worker;
	window.Worker = class extends W {
		constructor(...a) {
			super(...a);
			this.addEventListener('message', e => s.replies.push(brief(e.data)));
			this.addEventListener('error', e => s.errors.push('worker: ' + (e.message || 'error')));
		}
		postMessage(m, t) { s.posted.push(brief(m)); return super.postMessage(m, t); }
	};
	addEventListener('error', e => s.errors.push(String(e.message || e.error)));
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

// ------------------------------------------------------------------------------------------------ the samples

const require = (await import('node:module')).createRequire(import.meta.url);

/** The viewer's examples (viewer/examples.ts of `root`): `{ id, group, name }`. */
export async function loadExamples(root) {
	const out = await build({ entryPoints: [ path.join(root, 'viewer', 'examples.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' });
	const m = { exports: {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	return m.exports.EXAMPLES;
}

/** editor/storage.ts's `encode` of `root`: a document as the text of a link fragment. */
export async function linkEncoder(root) {
	const out = await build({ entryPoints: [ path.join(root, 'editor', 'storage.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' });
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
	throw new Error(`no app "${app}": give --app editor or --app viewer`);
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

const frames = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))';

/**
 * Opens one sample in a fresh Chrome and shoots its 3D view. Returns `{ png, width, height, ms, reshots, blocked }`,
 * or throws a refusal naming the sample (still "Building", an error, a time-out, a picture that keeps changing).
 */
export async function shoot(app, shot, { chrome = DEFAULT_CHROME, flags = GPU_FLAGS, timeout = DEFAULT_TIMEOUT } = {}) {
	const t0 = Date.now();
	const b = await launch(chrome, flags);
	const blocked = [], logs = [];
	try {
		const { cdp } = b;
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
		await send('Fetch.enable', { patterns: [ { urlPattern: 'http://*' }, { urlPattern: 'https://*' } ] });
		await send('Emulation.setDeviceMetricsOverride', { width: WINDOW.width, height: WINDOW.height, deviceScaleFactor: 1, mobile: false });
		await send('Emulation.setEmulatedMedia', { features: [ { name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' } ] });
		await send('Page.addScriptToEvaluateOnNewDocument', { source: watcher(shot.storage) });
		await send('Page.navigate', { url: shot.url });
		const value = async expr => {
			const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
			if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
			return r.result.value;
		};
		const until = t0 + timeout;
		for (;;) {
			const st = await value('window.__shots ? JSON.stringify(window.__shots) : null');
			if (st !== null) {
				const state = JSON.parse(st);
				if (state.errors.length > 0) throw new Error(`refused: ${app} "${shot.title}" reported an error: ${state.errors.join('; ')}`);
				const r = shot.ready(state);
				if (r.error) throw new Error(`refused: ${app} "${shot.title}": ${r.error}`);
				if (r.ready) break;
			}
			if (Date.now() > until) throw new Error(`refused: ${app} "${shot.title}" did not finish within ${timeout / 1000} s${logs.length ? ' (' + logs.slice(0, 5).join('; ') + ')' : ''}`);
			await sleep(100);
		}
		await value(frames);
		const { view, status } = APPS[app];
		const said = await value(`(document.querySelector(${JSON.stringify(status)}) || document.body).innerText`);
		if (/Building/.test(said)) throw new Error(`refused: ${app} "${shot.title}" still shows "${said.trim().slice(0, 80)}"`);
		const box = await value(`(() => { const r = document.querySelector(${JSON.stringify(view)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
		const clip = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height), scale: 1 };
		if (!(clip.width > 0 && clip.height > 0)) throw new Error(`refused: ${app} "${shot.title}": the 3D view ${view} has no size`);
		let previous = null, reshots = 0;
		for (;;) {
			const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false });
			const png = Buffer.from(data, 'base64');
			if (previous !== null && previous.equals(png)) {
				const late = JSON.parse(await value('JSON.stringify(window.__shots.errors)'));
				if (late.length > 0) throw new Error(`refused: ${app} "${shot.title}" reported an error: ${late.join('; ')}`);
				const { width, height } = decode(png);
				return { png, width, height, ms: Date.now() - t0, reshots, blocked };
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
export async function diagnose(app, shot, { chrome = DEFAULT_CHROME, flags = GPU_FLAGS, seconds = 30 } = {}) {
	const b = await launch(chrome, flags);
	const report = { flags, console: [], exceptions: [], blocked: [] };
	try {
		const { cdp } = b;
		const version = await cdp.send('Browser.getVersion');
		report.chrome = version.product;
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
	const opt = { app: null, root: '.', before: null, only: null, repeat: '1', out: null, chrome: process.env.CHROME || DEFAULT_CHROME, timeout: String(DEFAULT_TIMEOUT / 1000), diagnose: false, flags: null, seconds: '30' };
	for (let i = 0; i < argv.length; i++) {
		const k = argv[i].replace(/^--/, '');
		if (!argv[i].startsWith('--') || !(k in opt)) throw new Error(`unknown argument ${argv[i]}`);
		if (k === 'diagnose') opt.diagnose = true;
		else opt[k] = argv[++i];
	}
	if (opt.app === null) throw new Error('give --app editor or --app viewer');
	return opt;
}

/**
 * Runs the command. Without `--before`: each sample shot `--repeat` times, the shots compared, any differing pixel
 * failing the run. With `--before`: each sample shot on both roots, alternating, and `screens.json` written with the
 * pair, their size and the count of differing pixels. Returns the summary.
 */
export async function run(argv, log = () => {}) {
	const opt = options(argv);
	const root = path.resolve(opt.root);
	const chrome = opt.chrome, timeout = Number(opt.timeout) * 1000;
	if (!existsSync(chrome)) throw new Error(`no Chrome at ${chrome}: give --chrome <path> or set CHROME`);
	const flags = opt.flags === null ? GPU_FLAGS : opt.flags.split(/\s+/).filter(f => f !== '');
	const why = staleApp(opt.app, root);
	if (why !== null) throw new Error(`refused: ${why}`);
	const list = pick(await shotsOf(opt.app, root), opt.only);
	if (opt.diagnose) {
		const out = [];
		for (const s of list) out.push({ sample: s.title, ...await diagnose(opt.app, s, { chrome, flags, seconds: Number(opt.seconds) }) });
		return out;
	}
	if (opt.out === null) throw new Error('give --out <dir>');
	const dir = path.join(path.resolve(opt.out), opt.app);
	mkdirSync(dir, { recursive: true });
	const repeat = Number(opt.repeat);
	if (!Number.isInteger(repeat) || repeat < 1) throw new Error(`--repeat ${opt.repeat}: give a whole number of shots, 1 or more`);
	const results = [];
	for (const s of list) {
		const shots = [];
		for (let k = 0; k < repeat; k++) {
			const r = await shoot(opt.app, s, { chrome, flags, timeout });
			const file = path.join(dir, repeat === 1 ? `${s.id}.png` : `${s.id}.${k + 1}.png`);
			writeFileSync(file, r.png);
			shots.push({ file, ...r });
			log(`${opt.app} "${s.title}" shot ${k + 1}/${repeat}: ${r.width} by ${r.height}, ${(r.ms / 1000).toFixed(1)} s, ${r.reshots} reshots`);
		}
		const first = decode(shots[0].png), counts = shots.slice(1).map(x => diff(first, decode(x.png)).count);
		const worst = Math.max(0, ...counts);
		results.push({ id: s.id, title: s.title, width: shots[0].width, height: shots[0].height, shots: shots.length, differing: counts, seconds: shots.map(x => x.ms / 1000) });
		if (worst > 0) throw new Error(`${opt.app} "${s.title}": its ${repeat} shots of the same build differ, by ${counts.join(', ')} pixels against the first (${shots.map(x => x.file).join(', ')})`);
		log(`${opt.app} "${s.title}": ${repeat} shots, ${repeat > 1 ? 'all identical' : 'one shot'}`);
	}
	return { app: opt.app, root, chrome, flags, results };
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

