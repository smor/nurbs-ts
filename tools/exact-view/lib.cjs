// What the exact view's measuring tools share (#614, #650): open the editor in a real Chrome with the GPU on, find a
// document or a sample, choose the View menu's Rays where the editor has one, time the draws of the picture over the
// mesh (the spike's GPU preview canvas, `gpu-preview`, or the Rays adapter's, `rays-view`), force shaders never
// compiled before. See README.md.
var path = require('path'), fs = require('fs'), zlib = require('zlib');

var ROOT = path.join(__dirname, '..', '..');
/** The editor's address: a server with live reload by default, or EDITOR_URL (the built page: file://…/editor/dist/index.html). */
var BASE = process.env.EDITOR_URL || 'http://localhost:5173/';

/**
 * The address of a document: a URL, a file holding one, a graph document (.json, encoded as the editor's #g=), or
 * `sample:<part of a title>`, opened from the editor's samples menu once the page is up.
 */
function address(arg) {
  if (/^sample:/.test(arg)) return { url : BASE, sample : arg.slice(7) };
  if (/^(https?|file):/.test(arg)) return { url : arg };
  var text = fs.readFileSync(arg, 'utf8').trim();
  if (/\.json$/.test(arg)) return { url : BASE.replace(/#.*$/, '') + '#g=' + zlib.deflateRawSync(Buffer.from(JSON.stringify(JSON.parse(text)))).toString('base64url') };
  return { url : text };
}

// Installed in the page before its scripts. Every draw of the GPU preview's or the rays' canvas is counted and kept (window.__last,
// to be drawn again by redraw.cjs). With window.__timeDraws, each draw is closed by a one-pixel read and timed: a read
// waits for the GPU, where finish() returned at once (0 ms) in Chrome. With fresh, each fragment shader of that canvas
// gets a test on a number never used before: the driver keeps compiled programs across Chrome profiles and runs, so
// without it a "first compile" is often the cache's 0.1 s. The test is never true and only costs a compare.
function hook(fresh) {
  // the same counts in a worker that draws on an OffscreenCanvas (the rays since #650 slice 7b, D-09): its draws are timed
  // there and told to the page, which counts them as its own; every worker the page makes runs this first (the engine's
  // draws nothing). Each draw is told with the number of plans the worker had taken by then (`up`), so that a value is
  // timed by its own picture: a draw told after its input may be the previous value's, still in flight
  var inWorker = 'self.__up = 0; self.addEventListener("message", e => { if (e.data != null && e.data.t == "call" && e.data.m == "update") self.__up++; });' +
    'const draw = WebGL2RenderingContext.prototype.drawArrays;' +
    'WebGL2RenderingContext.prototype.drawArrays = function (...a) {' +
    '  if (!(this.canvas instanceof OffscreenCanvas)) return draw.apply(this, a);' +
    '  const t0 = performance.now();' +
    '  if (self.__fenceDraws) { draw.apply(this, a); const up = self.__up, gl = this, f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); const look = () => { if (!gl.isContextLost() && gl.clientWaitSync(f, 0, 0) == gl.TIMEOUT_EXPIRED) { setTimeout(look, 1); return; } gl.deleteSync(f); self.postMessage({ __draw : 1, up, end : performance.now() + performance.timeOrigin }); }; look(); return; }' +
    '  if (!self.__timeDraws) { draw.apply(this, a); self.postMessage({ __draw : 1, up : self.__up, from : t0 + performance.timeOrigin, to : performance.now() + performance.timeOrigin }); return; }' +
    '  const t = performance.now(); draw.apply(this, a); this.readPixels(0, 0, 1, 1, this.RGBA, this.UNSIGNED_BYTE, new Uint8Array(4)); self.postMessage({ __draw : 1, up : self.__up, gpu : performance.now() - t });' +
    '};' +
    (fresh ?
    'let nonce = ' + (Date.now() % 1e9 + 5e8) + ';' +
    'const source = WebGL2RenderingContext.prototype.shaderSource;' +
    'WebGL2RenderingContext.prototype.shaderSource = function (sh, src) {' +
    '  if (this.canvas instanceof OffscreenCanvas && this.getShaderParameter(sh, this.SHADER_TYPE) == this.FRAGMENT_SHADER) src = src.replace(/void\\s+main\\s*\\(\\s*\\)\\s*\\{/, (m) => m + " if (gl_FragCoord.x < -" + (nonce++) + ".5) discard;");' +
    '  return source.call(this, sh, src);' +
    '};' : '');
  return '(() => {' +
    'window.__draws = 0; window.__gpu = []; window.__drawn = []; window.__ups = 0; window.__upDrawn = 0; window.__ends = []; window.__drawUps = [];' +
    'const preview = (gl) => gl.canvas && gl.canvas.classList && (gl.canvas.classList.contains("gpu-preview") || gl.canvas.classList.contains("rays-view"));' +
    'const draw = WebGL2RenderingContext.prototype.drawArrays;' +
    'WebGL2RenderingContext.prototype.drawArrays = function (...a) {' +
    '  if (!preview(this)) return draw.apply(this, a);' +
    '  window.__last = { gl : this, a, prog : this.getParameter(this.CURRENT_PROGRAM) }; window.__draws++;' +
    '  if (window.__fenceDraws) { const k = window.__draws, r = draw.apply(this, a), gl = this, f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); const look = () => { if (!gl.isContextLost() && gl.clientWaitSync(f, 0, 0) == gl.TIMEOUT_EXPIRED) { setTimeout(look, 1); return; } gl.deleteSync(f); window.__ends[k] = performance.now(); }; look(); return r; }' +
    '  if (!window.__timeDraws) { const t0 = performance.now(), r = draw.apply(this, a); window.__drawn.push([t0, performance.now()]); return r; }' +
    '  const t = performance.now(); draw.apply(this, a); this.readPixels(0, 0, 1, 1, this.RGBA, this.UNSIGNED_BYTE, new Uint8Array(4)); window.__gpu.push(performance.now() - t);' +
    '};' +
    'const W = window.Worker;' +
    'window.Worker = function (url, o) {' +
    // (the worker's source read here: a worker of a file:// page may not import the page's blob URLs)
    '  const x = new XMLHttpRequest(); x.open("GET", String(url), false); x.send();' +
    '  const src = "self.__timeDraws = " + (window.__timeDraws === true) + "; self.__fenceDraws = " + (window.__fenceDraws === true) + ";" + ' + JSON.stringify(inWorker) + ' + x.responseText;' +
    '  const w = new W(URL.createObjectURL(new Blob([src], { type : "text/javascript" })), o);' +
    // (the plans the page sent this worker, counted as the worker counts them; and the latest plan a draw was of)
    '  const post = w.postMessage; w.postMessage = function (m, t) { if (m != null && m.t == "call" && m.m == "update") window.__ups++; return post.call(this, m, t); };' +
    '  w.addEventListener("message", e => { if (e.data != null && e.data.__draw === 1) { window.__draws++; if (e.data.up != null) window.__upDrawn = e.data.up; window.__drawUps[window.__draws] = e.data.up; if (e.data.end != null) window.__ends[window.__draws] = e.data.end - performance.timeOrigin; if (e.data.from != null) window.__drawn.push([e.data.from - performance.timeOrigin, e.data.to - performance.timeOrigin]); if (e.data.gpu != null) window.__gpu.push(e.data.gpu); e.stopImmediatePropagation(); } });' +
    '  return w;' +
    '};' +
    (fresh ?
    'let nonce = ' + (Date.now() % 1e9) + ';' +
    'const source = WebGL2RenderingContext.prototype.shaderSource;' +
    'WebGL2RenderingContext.prototype.shaderSource = function (sh, src) {' +
    '  if (preview(this) && this.getShaderParameter(sh, this.SHADER_TYPE) == this.FRAGMENT_SHADER) src = src.replace(/void\\s+main\\s*\\(\\s*\\)\\s*\\{/, (m) => m + " if (gl_FragCoord.x < -" + (nonce++) + ".5) discard;");' +
    '  return source.call(this, sh, src);' +
    '};' : '') +
    '})();';
}

/**
 * Opens `arg` (see address) in a headless Chrome drawing on the GPU, at 1280 × 800 and device scale 2 (a retina screen).
 * @param opts `{ fresh, timeDraws, fenceDraws, console, script }`: fresh shaders (hook), every draw timed by a read-back, or
 *   by a fence that nothing waits for (`drag` then times a value to its own draw's end), the page's warnings printed,
 *   and more script run before the page's own (a tool's own instrumentation)
 * @returns `{ ev, send, browser, close }`: ev(expression) its value, promises awaited
 */
async function open(arg, opts) {
  opts = opts || {};
  var chrome = require(path.join(ROOT, 'test/support/chrome.cjs'));
  var b = await chrome.chrome(['--enable-gpu']);
  var t = await b.cdp.send('Target.createTarget', { url : 'about:blank' });
  var s = (await b.cdp.send('Target.attachToTarget', { targetId : t.targetId, flatten : true })).sessionId;
  var send = function (m, p) { return b.cdp.send(m, p || {}, s); };
  var ev = async function (e) {
    var r = await send('Runtime.evaluate', { expression : e, returnByValue : true, awaitPromise : true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  if (opts.console !== false) b.cdp.on(function (m) { if (m.sessionId === s && m.method === 'Runtime.consoleAPICalled' && /warn|error/.test(m.params.type)) console.log('  console', m.params.args.map(function (a) { return a.value || a.description; }).join(' ').slice(0, 300)); });
  await send('Emulation.setDeviceMetricsOverride', { width : 1280, height : 800, deviceScaleFactor : 2, mobile : false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source : hook(!!opts.fresh) + (opts.timeDraws ? 'window.__timeDraws = true;' : '') + (opts.fenceDraws ? 'window.__fenceDraws = true;' : '') + (opts.script || '') });
  var a = address(arg);
  await send('Page.navigate', { url : a.url });
  await until(ev, 'document.querySelector(".readout") != null', 30000);
  if (a.sample != null) await pick(ev, a.sample);
  return { ev : ev, send : send, browser : b, close : function () { return chrome.close(b); } };
}

/** Resolves once `expression` is true in the page, polled every 50 ms; rejects after `ms`. */
async function until(ev, expression, ms) {
  var t0 = Date.now();
  while (!(await ev('!!(' + expression + ')'))) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + expression);
    await sleep(50);
  }
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/** The samples menu's entries, `index:title`. */
function samples(ev) { return ev('[...document.querySelector(\'select[aria-label="Open a sample"]\').options].map(o => o.value + ":" + o.textContent)'); }

/** Opens the first sample whose title holds `part` (or whose index is `part`) from the menu, as a person would. */
async function pick(ev, part) {
  var list = (await samples(ev)).filter(function (x) { return !/^:/.test(x); });
  var hit = list.find(function (x) { return x.split(':')[0] === part; }) || list.find(function (x) { return x.toLowerCase().indexOf(part.toLowerCase()) >= 0; });
  if (hit == null) throw new Error('no sample "' + part + '" in ' + list.join(', '));
  await ev('(() => { const el = document.querySelector(\'select[aria-label="Open a sample"]\'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ' + JSON.stringify(hit.split(':')[0]) + '); el.dispatchEvent(new Event("change", { bubbles : true })); })()');
  return hit;
}

/**
 * Chooses "Rays" in the View menu (#650), where the editor has one: the rays then draw the part and a drag. Resolves with
 * whether it was there (the spike drew rays at all times, with no menu).
 */
function chooseRays(ev) {
  return ev('(() => { const r = document.querySelector(\'.view-menu input[name="view-adapter"][value="rays"]\'); if (!r) return false; r.click(); return true; })()');
}

/** The readout's text: the verdict, the volume and the view line ("rays 0.04 % off the exact volume", or "By rays: …"). */
function readout(ev) { return ev('(document.querySelector(".readout") || {}).innerText || ""'); }
/** The preview's volume off the exact one, in percent, from the readout; null while the GPU preview is not drawn. */
function rays(text) { var m = /rays (-?[0-9.]+) %/.exec(text); return m ? +m[1] : null; }

/** A node's slider in the node panel, by the number node's id, as an expression. */
function slider(id) { return 'document.getElementById("p-' + id + '-value-panel").closest(".nf.full").querySelector("input[type=range]")'; }
function press(ev, id) { return ev('(' + slider(id) + ').dispatchEvent(new PointerEvent("pointerdown", { bubbles : true, pointerId : 1, isPrimary : true }))'); }
function release(ev, id) { return ev('(() => { const r = ' + slider(id) + '; r.dispatchEvent(new PointerEvent("pointerup", { bubbles : true, pointerId : 1, isPrimary : true })); r.dispatchEvent(new Event("change", { bubbles : true })); })()'); }
/**
 * Sets the slider as a drag does (an input event), and resolves with the ms until the value's own picture is drawn: with
 * fenced draws (`open`'s fenceDraws), until the GPU has finished that draw, read by a fence the same way on the page and in
 * a worker, nothing waiting for it; else until the frame the draw was seen in.
 */
function drag(ev, id, v) {
  return ev('(async () => { const fenced = window.__fenceDraws === true; if (!fenced) return null; const r = ' + slider(id) + ', n = window.__draws, u = window.__ups, t = performance.now(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, "' + v + '"); r.dispatchEvent(new Event("input", { bubbles : true }));' +
    // (the value's draw: on the page, the next one, made in the task that takes its plan; in a worker, the first of a plan
    // sent after the input, `up`)
    'const own = () => { for (let k = n + 1; k <= window.__draws; k++) { const up = window.__drawUps[k]; if (up == null || up > u) return k; } return 0; };' +
    'let k = 0; const t0 = performance.now(); while (performance.now() - t0 < 5000 && ((k = own()) == 0 || window.__ends[k] == null)) await new Promise(ok => setTimeout(ok, 1));' +
    'await new Promise(ok => requestAnimationFrame(ok)); return k == 0 || window.__ends[k] == null ? 5000 : window.__ends[k] - t; })()').then(function (ms) { return ms != null ? ms : dragFramed(ev, id, v); });
}
function dragFramed(ev, id, v) {
  // (in a worker, a draw counts only once it is of a plan sent after the input: `up`, see `hook`; on the page, a value's
  // draw is made in the task that takes its plan, so the next draw is its own)
  return ev('(async () => { const r = ' + slider(id) + ', n = window.__draws, u = window.__ups, t = performance.now(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, "' + v + '"); r.dispatchEvent(new Event("input", { bubbles : true }));' +
    'const mine = () => window.__draws != n && (window.__ups == u ? window.__upDrawn == 0 : window.__upDrawn > u);' +
    'for (let k = 0; k < 300 && !mine(); k++) await new Promise(ok => requestAnimationFrame(ok)); return performance.now() - t; })()');
}

/** n, median, first quartile, minimum and mean of a list of times. */
function stats(xs) {
  var a = xs.slice().sort(function (x, y) { return x - y; });
  if (a.length === 0) return { n : 0 };
  return { n : a.length, median : a[a.length >> 1], p25 : a[a.length >> 2], min : a[0], mean : a.reduce(function (x, y) { return x + y; }, 0) / a.length };
}
function show(st, digits) { var d = digits == null ? 2 : digits; return st.n === 0 ? 'n 0' : 'n ' + st.n + ' median ' + st.median.toFixed(d) + ' p25 ' + st.p25.toFixed(d) + ' min ' + st.min.toFixed(d) + ' mean ' + st.mean.toFixed(d); }

module.exports = { ROOT : ROOT, BASE : BASE, address : address, open : open, until : until, sleep : sleep, samples : samples, pick : pick, chooseRays : chooseRays, readout : readout, rays : rays, slider : slider, press : press, release : release, drag : drag, stats : stats, show : show };
