// node tools/exact-view/redraw.cjs <document> [n]
// The GPU time of one full-resolution redraw of the preview, to a fraction of a millisecond: once the preview is drawn,
// its last draw is issued n times again (default 60), each closed by a one-pixel read, which waits for the GPU. The
// drag's own readings (latency.cjs) are whole milliseconds and mix in the page's work; this one is the shader alone.
var lib = require('./lib.cjs');
(async function () {
  var arg = process.argv[2], n = +(process.argv[3] || 60);
  if (!arg) { console.error('usage: redraw.cjs <document> [n]'); process.exit(2); }
  var p = await lib.open(arg);
  try {
    await lib.until(p.ev, '/rays/.test(document.querySelector(".readout").innerText)', 60000);
    await lib.sleep(1500);
    var ms = await p.ev('(() => { const L = window.__last; if (!L) return null; const gl = L.gl, px = new Uint8Array(4); gl.useProgram(L.prog); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);' +
      'const ms = []; for (let i = 0; i < ' + n + '; i++) { const t = performance.now(); gl.drawArrays(...L.a); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms.push(performance.now() - t); } return ms; })()');
    if (ms == null) { console.log('no GPU preview drawn'); process.exitCode = 1; return; }
    console.log(lib.show(lib.stats(ms), 3) + ' | rays ' + lib.rays(await lib.readout(p.ev)) + ' %');
  } finally { await p.close(); }
})().catch(function (e) { console.error(e); process.exit(1); });
