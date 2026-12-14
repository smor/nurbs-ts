// Drives a check page's configurator band (#411) in Chrome Headless Shell, as its test and its timing do: opens the page
// from its file with every http(s) request failed (so the band can only use what the page carries), sets a slider, waits
// for every build to have built those values, reads the readouts, and downloads a build's STL.
//
//   node scripts/check-page/configurator-drive.mjs page.html [--throttle 4] [--doc <i>] --set <id>=<v>[,<id>=<v>...] ...
//
// Each `--set` is one change (its values set together, the others kept); for each the time from the change to both builds'
// readouts is printed, measured in the page (`performance.now()` from the input event to the last readout). `--throttle n`
// slows the CPU n times (DevTools' `Emulation.setCPUThrottlingRate`), as a stand-in for a phone: it is not one. It is
// asked of the page and of every worker it starts (each held at its start until then); Chrome 159 refuses it for a worker,
// and the output then says that the workers ran at full speed.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { browserLabel, findChrome, GPU_FLAGS, launch } from './screens.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Opens the page. Returns `{ value, set, ready, readouts, download, pick, drag, shot, blocked, logs, product, close }`.
 * The parts viewer's test (#427) opens a page with it too: `serve` answers the requests to the URLs it names with the
 * bodies it gives (every other http(s) request still fails), so that test can hand the page a three.js of its own, and
 * `mobile` emulates a phone's viewport (the page's viewport meta applies).
 * @param file the page's path
 * @param {{ chrome?: string, throttle?: number, width?: number, height?: number, mobile?: boolean, serve?: Record<string, { body: string, type: string }> }} o
 */
export async function openPage(file, { chrome = findChrome().chrome, throttle = 1, width = 1024, height = 900, mobile = false, serve = {} } = {}) {
	const b = await launch(chrome, GPU_FLAGS);
	const blocked = [], logs = [], workers = [], downloads = mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-configurator-'));
	try {
		const { cdp } = b;
		const product = browserLabel((await cdp.send('Browser.getVersion')).product, chrome);
		const { targetInfos } = await cdp.send('Target.getTargets');
		const target = targetInfos.find(t => t.type === 'page');
		const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
		const send = (m, p) => cdp.send(m, p, sessionId);
		cdp.on(m => {
			if (m.sessionId !== sessionId) return;
			if (m.method === 'Fetch.requestPaused' && Object.hasOwn(serve, m.params.request.url)) {
				const { body, type } = serve[m.params.request.url];
				send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [ { name: 'Content-Type', value: type } ], body: Buffer.from(body).toString('base64') }).catch(e => logs.push('serving ' + m.params.request.url + ': ' + e.message));
			} else if (m.method === 'Fetch.requestPaused') {
				blocked.push(m.params.request.url);
				send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
			} else if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
			else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('console.error: ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
		});
		await send('Runtime.enable');
		await send('Page.enable');
		await send('Fetch.enable', { patterns: [ { urlPattern: 'http://*' }, { urlPattern: 'https://*' } ] });
		await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
		await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
		if (throttle !== 1) {
			// the page's own thread, and each worker it starts: a worker is held at its start until it is throttled too
			await send('Emulation.setCPUThrottlingRate', { rate: throttle });
			cdp.on(m => {
				if (m.method !== 'Target.attachedToTarget' || m.sessionId !== sessionId) return;
				const w = m.params.sessionId;
				const go = () => cdp.send('Runtime.runIfWaitingForDebugger', {}, w).catch(() => {});
				if (m.params.targetInfo.type !== 'worker') { go(); return; }
				// Chrome 159 refuses it ("only supported for pages, not workers"): the worker then runs at full speed, and says so
				cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle }, w).then(() => { workers.push({ url: m.params.targetInfo.url, throttled: true }); }, e => { workers.push({ url: m.params.targetInfo.url, throttled: false, why: e.message }); }).then(go);
			});
			await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
		}
		// the time of the last input event, read by `set` to time a change from the event to the readouts
		await send('Page.addScriptToEvaluateOnNewDocument', { source: 'addEventListener("input", () => { window.__changedAt = performance.now(); }, true); addEventListener("change", () => { window.__changedAt = performance.now(); }, true);' });
		await send('Page.navigate', { url: pathToFileURL(path.resolve(file)).href });
		const value = async expr => {
			const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
			if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
			return r.result.value;
		};
		const until = async (expr, timeout, what) => {
			const end = Date.now() + timeout;
			for (;;) {
				if (logs.length) throw new Error(`the page failed: ${logs.join('; ')}`);
				let v = null;
				try { v = await value(expr); } catch { /* the page is loading */ }
				if (v) return v;
				if (Date.now() > end) throw new Error(`${what} did not happen within ${timeout / 1000} s`);
				await sleep(50);
			}
		};
		// every build's column, with its state, the values it built and its readouts (each value as the page holds it, in
		// full: `data-v` is its JSON)
		const READ = `[...document.querySelectorAll('#cfg-sides .cfg-side')].map(c => ({ side: c.dataset.side, state: c.dataset.state, key: c.dataset.key,
			fields: Object.fromEntries([...c.querySelectorAll('dd')].map(d => [ d.dataset.k, { v: d.dataset.v === 'null' ? null : JSON.parse(d.dataset.v), text: d.textContent, changed: d.classList.contains('chg') } ])) }))`;
		const keyNow = 'JSON.stringify(Object.fromEntries([...document.querySelectorAll("#cfg-inputs input[type=range]")].map(s => [ s.dataset.id, Number(document.querySelector("#cfg-inputs input[type=text][data-id=\\"" + s.dataset.id + "\\"]").value) ])))';
		const ready = (timeout = 120000) => until(`(() => { const k = ${keyNow}; const c = ${READ}; return c.length > 0 && c.every(x => x.state !== 'building' && x.state !== 'idle' && x.key === k) && c; })()`, timeout, 'every build\'s readout');
		const api = {
			product, blocked, logs, workers, value, ready,
			readouts: () => value(READ),
			/** Sets inputs by typing their exact values (the field's change), then waits; returns the readouts and the time in ms. */
			async set(values, timeout = 120000) {
				await value(`(() => { for (const [ id, v ] of Object.entries(${JSON.stringify(values)})) { const f = document.querySelector('#cfg-inputs input[type=text][data-id="' + id + '"]'); if (!f) throw new Error('no input ' + id); f.value = String(v); f.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
				const cols = await ready(timeout);
				const ms = await value(`(() => { const t = [...document.querySelectorAll('#cfg-sides .cfg-side')].map(c => Number(c.dataset.at)); return Math.max(...t) - window.__changedAt; })()`);
				return { cols, ms };
			},
			/** Moves a slider to a value (its input event), as a finger does. */
			slide: (id, v) => value(`(() => { const s = document.querySelector('#cfg-inputs input[type=range][data-id="${id}"]'); s.value = String(${Number(v)}); s.dispatchEvent(new Event('input', { bubbles: true })); })()`),
			/** Picks the document `i` (its button, once the band has made it). */
			pick: async (i, timeout = 120000) => { await until(`(() => { const b = document.querySelector('#cfg-pick button[data-i="${i}"]'); if (b) b.click(); return !!b; })()`, timeout, `the button of document ${i}`); },
			/** Clicks a build's "Download STL" and returns the file's name and bytes once the browser has written it. */
			async download(side, timeout = 120000) {
				const before = new Set(readdirSync(downloads));
				await value(`document.querySelector('#cfg-sides .cfg-side[data-side="${side}"] button').click()`);
				const end = Date.now() + timeout;
				for (;;) {
					const got = readdirSync(downloads).filter(f => !before.has(f) && !f.endsWith('.crdownload'));
					if (got.length) { await sleep(200); return { name: got[0], bytes: readFileSync(path.join(downloads, got[0])) }; }
					if (logs.length) throw new Error(`the page failed: ${logs.join('; ')}`);
					if (Date.now() > end) throw new Error(`no STL was downloaded within ${timeout / 1000} s`);
					await sleep(100);
				}
			},
			/** Drags the mouse from (x0, y0) to (x1, y1), in the page's CSS pixels, in `steps` moves, as a finger turning a view. */
			async drag(x0, y0, x1, y1, steps = 10) {
				await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
				for (let i = 1; i <= steps; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps, button: 'left', buttons: 1 });
				await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
			},
			/** A PNG of the box `{ x, y, width, height }` (CSS pixels, the page's own coordinates), at scale 1. */
			shot: async clip => Buffer.from((await send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 }, captureBeyondViewport: false })).data, 'base64'),
			close: async () => { await b.close(); rmSync(downloads, { recursive: true, force: true }); },
		};
		return api;
	} catch (e) {
		await b.close();
		rmSync(downloads, { recursive: true, force: true });
		throw e;
	}
}

/** The volume a binary STL encloses: the sum over its triangles of the signed volumes of the tetrahedra they make with the origin. */
export function stlVolume(bytes) {
	const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = v.getUint32(80, true);
	if (bytes.byteLength !== 84 + 50 * n) throw new Error(`the STL says ${n} triangles but holds ${bytes.byteLength} bytes`);
	let vol = 0;
	for (let i = 0; i < n; i++) {
		const o = 84 + 50 * i + 12, p = k => v.getFloat32(o + 4 * k, true);
		const [ ax, ay, az, bx, by, bz, cx, cy, cz ] = [ 0, 1, 2, 3, 4, 5, 6, 7, 8 ].map(p);
		vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
	}
	return { triangles: n, volume: vol };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const argv = process.argv.slice(2), sets = [];
	let file = null, throttle = 1, doc = 0;
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === '--throttle') throttle = Number(argv[++i]);
		else if (argv[i] === '--doc') doc = Number(argv[++i]);
		else if (argv[i] === '--set') sets.push(Object.fromEntries(argv[++i].split(',').map(kv => { const [ k, v ] = kv.split('='); return [ k, Number(v) ]; })));
		else file = argv[i];
	}
	const p = await openPage(file, { throttle });
	try {
		const t0 = Date.now();
		if (doc !== 0) await p.pick(doc);
		const first = await p.ready(600000);
		console.log(`${p.product}, CPU throttled ${throttle}x${throttle !== 1 ? ` (the page's thread; ${p.workers.filter(w => w.throttled).length} of ${p.workers.length} workers: ${[ ...new Set(p.workers.filter(w => !w.throttled).map(w => w.why)) ].join('; ') || 'all throttled'})` : ''}; first build of every side: ${((Date.now() - t0) / 1000).toFixed(1)} s from opening the page`);
		const show = cols => cols.map(c => `${c.side}: ${c.state === 'error' ? 'refused' : `${c.fields.closed.text}, holes ${c.fields.genus.text}, ${c.fields.volume.text}`}${Object.values(c.fields).some(f => f.changed) ? ' (differs)' : ''}`).join(' | ');
		console.log('  at the defaults: ' + show(first));
		for (const s of sets) {
			const { cols, ms } = await p.set(s, 600000);
			console.log(`  ${JSON.stringify(s)}${throttle !== 1 ? ` (${p.workers.filter(w => w.throttled).length} of ${p.workers.length} workers throttled)` : ''}: ${(ms / 1000).toFixed(2)} s from the change to both readouts; ${show(cols)}`);
		}
		if (p.blocked.length) console.log(`  requests failed, as the page may load nothing: ${[ ...new Set(p.blocked) ].join(', ')}`);
	} finally {
		await p.close();
	}
}
