// gate:fast draws: editor/ packages/draw-three/ scripts/check-page/ test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var child = require('child_process');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');

// The editor's 3D view through the view adapters, and the overlay layer over it (#650, slice 1; XV-02, XV-03, XV-04).
// The editor is built from this tree (editor/build.mjs, into a temporary folder) and opened as the check page opens it
// (scripts/check-page/screens.mjs `openApp`: a 1024 by 768 window, headless Chrome on SwiftShader, no network), on the
// wall bracket and on a two-output document laid out on a shelf. What is read is the page itself: the View menu and the
// shading menu as a person sees them, the card the hover shows under the pointer (moved by DevTools' own input events),
// and the shelf's labels. The faces the hover names are held to the frozen copy of main's pick
// (packages/draw-three/test/legacy/main.ts) at the same pixels.
var ROOT = path.join(__dirname, '..');
/** The frozen copy of the wall bracket, which the hover test's main draws too. */
var BRACKET = 'test/fixtures/samples/wall-bracket.graph.json';
/** The grid of pixels the hover is moved over: 6 columns by 5 rows, inset from the view's edges (clear of the menus at its top). */
var COLUMNS = 6, ROWS = 5;
/** The fewest distinct faces the grid must find on the bracket, so that the comparison says something. */
var MIN_FACES = 3;
/** How long the page is given after its last edit for that edit's view mesh to arrive and be drawn, in ms. */
var SETTLE_MS = 1500;
var frames = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))';

describe('the editor draws its 3D view through a view adapter, with the overlay layer and the View menu over it (#650)', function () {
	this.timeout(budget(600000));
	var dir, page, screens, where;

	before(async function () {
		screens = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'screens.mjs')).href);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-editor-view-'));
		page = path.join(dir, 'editor.html');
		child.execFileSync(process.execPath, [ path.join(ROOT, 'editor', 'build.mjs') ], { env : Object.assign({}, process.env, { EDITOR_OUT : page }), stdio : 'pipe' });
		where = await chrome.chromePath();
	});
	after(function () { if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

	// the frozen wall bracket's shot (test/fixtures/samples, never the live gallery, which may change: CodeRabbit on #653), on
	// this tree's build; the hover test's main draws the same file
	var bracket = async function () {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, BRACKET), 'utf8'));
		var link = await screens.linkEncoder(ROOT), nodes = Object.keys(doc.nodes).sort().join(',');
		return { id : 'wall-bracket', title : doc.meta.name, url : url.pathToFileURL(page).href + '#' + link.key + '=' + await link.encode(doc), storage : {},
			ready : function (st) { return screens.editorReady(st, nodes); } };
	};

	it('shows the View menu over the view, with Auto chosen among Auto, Rays and Mesh; on SwiftShader Auto draws the mesh, says why, asks the view mesh as main does, and offers what the mesh can draw @slow', async function () {
		var o = await screens.openApp('editor', await bracket(), { chrome : where });
		try {
			await o.value(frames);
			var menu = await o.value('(() => { const m = document.querySelector(".view3d .view-tools details.view-menu"); if (!m) return null;\n' +
				'const s = document.querySelector(".view3d .view-tools select.shading");\n' +
				'return { summary : m.querySelector("summary").textContent, inView : !!m.closest(".viewport"), open : m.open,\n' +
				'  radios : [...m.querySelectorAll("input[type=radio]")].map(r => ({ value : r.value, label : r.parentElement.textContent.trim(), checked : r.checked, name : r.name })),\n' +
				'  can : [...m.querySelectorAll(".view-can li")].map(l => l.textContent), title : (m.querySelector(".view-can-title") || {}).textContent,\n' +
				'  status : (m.querySelector(".view-status") || {}).textContent, note : (document.querySelector(".view3d .view-note") || {}).textContent || null,\n' +
				'  rays : [...document.querySelectorAll(".view3d .rays-view")].length,\n' +
				'  shading : s ? [...s.options].map(x => [x.value, x.textContent]) : null }; })()');
			should.exist(menu, 'the View menu is in the overlay over the 3D view');
			menu.inView.should.be.false('the menu is beside the drawing, not inside the adapter\'s view element');
			menu.summary.should.equal('View: Auto');
			menu.open.should.be.false('the menu starts closed');
			menu.radios.should.eql([ { value : 'auto', label : 'Auto', checked : true, name : 'view-adapter' }, { value : 'rays', label : 'Rays', checked : false, name : 'view-adapter' },
				{ value : 'mesh', label : 'Mesh', checked : false, name : 'view-adapter' } ], 'Auto, Rays and Mesh since slice 7, Auto first and chosen (#650, XV-24)');
			// on a software GPU Auto draws the mesh: it says so in its menu, with the renderer, and lays no note over the view
			should(menu.status).match(/^Drawn as the mesh: the GPU is emulated in software here \(SwiftShader\)/, 'Auto names how it draws and why');
			should(menu.note).equal(null, 'no note over the view under Auto');
			menu.rays.should.equal(0, 'no canvas is made for the rays on a software GPU');
			// the mesh is drawn as on main: the view mesh is asked and drawn (XV-25)
			var t0 = Date.now(), line = '';
			while (!/^View mesh: /m.test(line) && Date.now() - t0 < 30000) { line = await o.value('(document.querySelector(".readout") || {}).innerText || ""'); await new Promise(function (ok) { setTimeout(ok, 100); }); }
			line.should.match(/^View mesh: [0-9,]+ triangles/m, 'the view mesh comes, as on main');
			menu.title.should.equal('Auto can draw:');
			// what the mesh draws, as Auto draws the mesh here: main's mesh view's capabilities (MESH_CAPABILITIES), in words: its three shadings, its picks, previews, the shelf
			menu.can.should.eql([ 'Shading: Studio, Zebra, Curvature', 'Names the faces, previewed values and shelf pieces under the pointer',
				'Previews of values beside the part', 'The shelf: every output at once' ]);
			menu.shading.should.eql([ [ 'studio', 'Studio' ], [ 'zebra', 'Zebra' ], [ 'curvature', 'Curvature' ] ], 'the shading menu offers the active adapter\'s shadings');
			// a person opens it: the panel shows, over the view, under the button
			var box = await o.value('(() => { const r = document.querySelector(".view3d details.view-menu summary").getBoundingClientRect(); return { x : r.x + r.width / 2, y : r.y + r.height / 2 }; })()');
			await o.send('Input.dispatchMouseEvent', { type : 'mousePressed', x : box.x, y : box.y, button : 'left', buttons : 1, clickCount : 1 });
			await o.send('Input.dispatchMouseEvent', { type : 'mouseReleased', x : box.x, y : box.y, button : 'left', buttons : 0, clickCount : 1 });
			await o.value(frames);
			var opened = await o.value('(() => { const m = document.querySelector(".view3d details.view-menu"), p = m.querySelector(".view-menu-panel").getBoundingClientRect(), v = document.querySelector(".view3d .viewport").getBoundingClientRect();\n' +
				'return { open : m.open, width : p.width, height : p.height, inside : p.left >= v.left && p.right <= v.right && p.top >= v.top && p.bottom <= v.bottom, p : [p.left, p.top, p.right, p.bottom], v : [v.left, v.top, v.right, v.bottom] }; })()');
			opened.open.should.be.true();
			opened.height.should.be.above(40); opened.width.should.be.above(100);
			opened.inside.should.be.true('the open menu lies over the 3D view: ' + JSON.stringify(opened));
			// the open panel draws above everything around it: the Curvature note (shown for a part with no exact surfaces),
			// which sits under the menus at the view's top right, and the graph's toolbar. The bracket has exact surfaces, so the note is put where the editor renders it
			// (main.tsx: right after .view-tools in .view3d, same class and text) and the editor's own CSS decides the stacking;
			var over = await o.value('(() => { const tools = document.querySelector(".view3d .view-tools"), n = document.createElement("div");\n' +
				'n.className = "shading-note"; n.setAttribute("role", "status"); n.textContent = "No exact surfaces for this part: its curvature is not measured, it is drawn lit";\n' +
				// the note lets the pointer through (pointer-events: none), which elementFromPoint honours: it is made hit-testable
				// here so that the element found is the one drawn on top
				'n.style.pointerEvents = "auto"; tools.after(n); const p = document.querySelector(".view3d .view-menu-panel"), P = p.getBoundingClientRect(), N = n.getBoundingClientRect();\n' +
				'const x = (Math.max(P.left, N.left) + Math.min(P.right, N.right)) / 2, y = (Math.max(P.top, N.top) + Math.min(P.bottom, N.bottom)) / 2;\n' +
				'const atCentre = document.elementFromPoint(P.left + P.width / 2, P.top + P.height / 2), atOverlap = document.elementFromPoint(x, y);\n' +
				'const r = { overlaps : P.left < N.right && N.left < P.right && P.top < N.bottom && N.top < P.bottom, centre : p.contains(atCentre), overlap : p.contains(atOverlap),\n' +
				'  centreIs : atCentre && atCentre.className, overlapIs : atOverlap && atOverlap.className, P : [P.left, P.top, P.right, P.bottom], N : [N.left, N.top, N.right, N.bottom] };\n' +
				// every point of a 6 by 6 grid over the panel (inset 2 px) belongs to the panel: nothing of the page draws over it
				// (at 1024 px the graph's toolbar, z-index 5, runs past its column into the view's top left)
				'r.covered = []; for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { const gx = P.left + 2 + (P.width - 4) * i / 5, gy = P.top + 2 + (P.height - 4) * j / 5, e = document.elementFromPoint(gx, gy);\n' +
				'  if (!p.contains(e)) r.covered.push([Math.round(gx), Math.round(gy), e && (e.tagName + "." + e.className + " in " + (e.parentElement && e.parentElement.className))]); }\n' +
				'n.remove(); return r; })()');
			over.overlaps.should.be.true('the note and the open panel share pixels, so the order matters: ' + JSON.stringify(over));
			over.centre.should.be.true('the element at the panel\'s centre belongs to the panel, not the note: ' + JSON.stringify(over));
			over.overlap.should.be.true('the panel draws above the note where they overlap: ' + JSON.stringify(over));
			over.covered.should.eql([], 'no point of the open panel is covered by another element: ' + JSON.stringify(over));
		} finally { await o.b.close(); }
	});

	// The fallback on a software GPU (#650, slice 2; XV-09): headless Chrome draws WebGL with SwiftShader, where one picture
	// by rays takes the page's thread for seconds to a minute (#614). Under Rays the editor must say so, keep the mesh, and
	// keep the page answering: what is timed is the page's own thread (its long tasks, and a round trip through it while a
	// build runs in the worker), not the worker's build of the exact part, which takes the CPU's time whatever the view.
	it('under Rays on SwiftShader, says why the mesh is drawn, draws no rays, names faces from the mesh, and the page never holds its thread for 200 ms @slow', async function () {
		var o = await screens.openApp('editor', await bracket(), { chrome : where });
		try {
			await o.value(frames);
			var click = async function (selector) {
				var c = await o.value('(() => { const e = document.querySelector(' + JSON.stringify(selector) + '); if (!e) return null; const r = e.getBoundingClientRect(); return { x : r.x + r.width / 2, y : r.y + r.height / 2 }; })()');
				should.exist(c, selector + ' is on the page');
				await o.send('Input.dispatchMouseEvent', { type : 'mousePressed', x : c.x, y : c.y, button : 'left', buttons : 1, clickCount : 1 });
				await o.send('Input.dispatchMouseEvent', { type : 'mouseReleased', x : c.x, y : c.y, button : 'left', buttons : 0, clickCount : 1 });
			};
			// edits of the width, as a short slider gesture commits them (press, one value, release): right after each, while the
			// worker builds, a round trip through the page's thread; then the edit's own volume in the readout (liveness only)
			var slider = 'document.getElementById("p-width-value-panel").closest(".nf.full").querySelector("input[type=range]")';
			var volumeOf = function (text) { return (/[0-9.]+ cm³/.exec(text) || [ null ])[0]; };
			var edits = async function (widths) {
				var out = [];
				for (var k = 0; k < widths.length; k++) {
					var was = volumeOf(await o.value('(document.querySelector(".readout") || {}).innerText || ""')), t0 = Date.now();
					await o.value('(() => { const r = ' + slider + '; r.dispatchEvent(new PointerEvent("pointerdown", { bubbles : true, pointerId : 1, isPrimary : true }));\n' +
						'Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, "' + widths[k] + '"); r.dispatchEvent(new Event("input", { bubbles : true }));\n' +
						'r.dispatchEvent(new PointerEvent("pointerup", { bubbles : true, pointerId : 1, isPrimary : true })); })()');
					var r0 = Date.now();
					await o.value('1');
					var trip = Date.now() - r0, now = was;
					while ((now == was || now == null) && Date.now() - t0 < 5000) now = volumeOf(await o.value('(document.querySelector(".readout") || {}).innerText || ""'));
					out.push({ width : widths[k], trip : trip, ms : Date.now() - t0, volume : now, was : was });
				}
				return out;
			};
			var median = function (xs) { var a = xs.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; };
			var say = function (what, list) { return what + ': ' + list.map(function (a) { return a.width + ' mm -> ' + a.volume + ' in ' + a.ms + ' ms (round trip ' + a.trip + ' ms)'; }).join(', '); };
			// the page's long tasks (buffered: those of the page's opening too, which are not counted)
			await o.value('(() => { window.__long = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type : "longtask", buffered : true }); window.__mesh = performance.now(); return true; })()');
			// under Mesh first (chosen: Auto is the default since slice 7): the same kind of edits, the bar for "the fallback costs nothing"
			await click('.view3d details.view-menu summary');
			await o.value(frames);
			await click('.view3d details.view-menu input[value=mesh]');
			await click('.view3d details.view-menu summary');
			await o.value(frames);
			var mesh = await edits([ 62, 64, 66, 68 ]);
			// (the last edit's view mesh arrives after its volume: the page draws it before Rays is chosen)
			await new Promise(function (ok) { setTimeout(ok, SETTLE_MS); });
			await o.value('window.__from = performance.now()');
			await click('.view3d details.view-menu summary');
			await o.value(frames);
			await click('.view3d details.view-menu input[value=rays]');
			var t0 = Date.now();
			await o.value('1');
			var answer = Date.now() - t0;
			await o.value(frames);
			var seen = await o.value('(() => { const n = document.querySelector(".view3d .view-note"), m = document.querySelector(".view3d details.view-menu"), s = document.querySelector(".view3d select.shading");\n' +
				'return { note : n ? n.textContent : null, summary : m.querySelector("summary").textContent, can : [...m.querySelectorAll(".view-can li")].map(l => l.textContent),\n' +
				'  shading : s ? [...s.options].map(x => x.value) : null, rays : [...document.querySelectorAll(".view3d .rays-view")].map(c => c.style.display) }; })()');
			console.log('      the note: "' + seen.note + '"; the page answered in ' + answer + ' ms');
			answer.should.be.below(1000, 'the page answers within 1 s of choosing Rays');
			seen.summary.should.equal('View: Rays');
			// (slice 5 of #650: the rays shade Studio, Zebra and Curvature, from the exact surfaces they meet; slice 6: they draw
			// the shelf, and name the piece under the pointer there)
			seen.can.should.eql([ 'Shading: Studio, Zebra, Curvature', 'Names the faces and shelf pieces under the pointer', 'The shelf: every output at once' ], 'the Rays adapter\'s capabilities, in words');
			seen.shading.should.eql([ 'studio', 'zebra', 'curvature' ], 'the shading menu offers the Rays adapter\'s three shadings');
			should(seen.note).match(/^Rays: the GPU is emulated in software here \(SwiftShader\): .*so the mesh is drawn$/, 'the note names the renderer and why');
			seen.rays.should.eql([], 'no canvas is made for the rays on a software GPU: the mesh is what is seen');
			// the mesh's pick answers through the Rays adapter: the pointer at the view's centre names a face
			await click('.view3d details.view-menu summary');
			var v = await o.value('(() => { const r = document.querySelector(".view3d .viewport").getBoundingClientRect(); return { x : r.x + r.width / 2, y : r.y + r.height / 2 }; })()');
			// the 1 s runs from the event's delivery: under load the call that sends it took 5 s once, before the page saw it
			await o.send('Input.dispatchMouseEvent', { type : 'mouseMoved', x : v.x, y : v.y, button : 'none', buttons : 0 });
			t0 = Date.now();
			var card = null;
			while (card == null && Date.now() - t0 < 1000) card = await o.value('(() => { const c = document.querySelector(".view3d .piece-card.face"); return c ? c.textContent : null; })()');
			console.log('      the hover named "' + card + '" in ' + (Date.now() - t0) + ' ms');
			should(card).match(/^face /, 'the pointer over the part names a face within 1 s');
			var rays = await edits([ 70, 72, 74, 76 ]);
			await new Promise(function (ok) { setTimeout(ok, SETTLE_MS); });
			await o.value(frames);
			var long = await o.value('window.__long.filter(e => e[0] >= window.__from).map(e => Math.round(e[1]))');
			var meshLong = await o.value('window.__long.filter(e => e[0] >= window.__mesh && e[0] < window.__from).map(e => Math.round(e[1]))');
			console.log('      ' + say('under Mesh', mesh));
			console.log('      ' + say('under Rays', rays));
			console.log('      the page\'s long tasks during the edits under Mesh: ' + (meshLong.length == 0 ? 'none' : meshLong.join(', ') + ' ms'));
			console.log('      the page\'s long tasks after choosing Rays: ' + (long.length == 0 ? 'none' : long.join(', ') + ' ms') + '; the edits\' medians: Mesh ' + median(mesh.map(function (a) { return a.ms; })) + ' ms, Rays ' + median(rays.map(function (a) { return a.ms; })) + ' ms');
			long.forEach(function (d) { d.should.be.below(200, 'no task holds the page\'s thread for 200 ms or more'); });
			mesh.concat(rays).forEach(function (a) {
				a.trip.should.be.below(1000, 'the page answers within 1 s while the worker builds ' + a.width + ' mm');
				a.ms.should.be.below(5000, 'the result at ' + a.width + ' mm reaches the readout');
				should(a.volume).not.equal(a.was, 'the edit to ' + a.width + ' mm gives its own volume');
			});
			median(rays.map(function (a) { return a.ms; })).should.be.belowOrEqual(median(mesh.map(function (a) { return a.ms; })) + 100, 'the fallback costs the edits nothing');
		} finally { await o.b.close(); }
	});

	it('names, under the pointer, the face main\'s pick names at the same pixel, through the adapter\'s pick @slow', async function () {
		var o = await screens.openApp('editor', await bracket(), { chrome : where });
		var browser = null;
		try {
			await o.value(frames);
			var v = await o.value('(() => { const r = document.querySelector(".view3d .viewport").getBoundingClientRect(), c = document.querySelector(".view3d .viewport canvas");\n' +
				'return { x : r.x, y : r.y, width : c.width, height : c.height }; })()');
			var grid = [];
			for (var i = 1; i <= COLUMNS; i++) for (var j = 1; j <= ROWS; j++) grid.push([ Math.round(v.width * i / (COLUMNS + 1)), Math.round(v.height * j / (ROWS + 1)) ]);
			// the editor: the pointer moved there by the browser's own input, then the card read ("face <name>", or nothing)
			var named = [];
			for (var k = 0; k < grid.length; k++) {
				await o.send('Input.dispatchMouseEvent', { type : 'mouseMoved', x : v.x + grid[k][0], y : v.y + grid[k][1], button : 'none', buttons : 0 });
				await o.value(frames);
				named.push(await o.value('(() => { const c = document.querySelector(".view3d .piece-card.face"); return c ? c.textContent : null; })()'));
			}
			// main: the frozen copy of main's drawing at the size of the editor's canvas, drawing the same output, picking the same pixels
			var spec = await pages.specOf(BRACKET);
			var legacy = pages.bundle('legacy/main.ts', dir, 'legacy', { width : v.width, height : v.height, background : '#ffffff' });
			browser = await chrome.chrome();
			var p = await chrome.page(browser, legacy);
			await p.send('Emulation.setDeviceMetricsOverride', { width : v.width, height : v.height, deviceScaleFactor : 1, mobile : false });
			await p.value('window.view.draw(' + JSON.stringify(spec) + ')');
			var faces = new Set();
			for (var g = 0; g < grid.length; g++) {
				var main = await p.value('window.view.pick(' + grid[g][0] + ',' + grid[g][1] + ')');
				// main's pick says "face <name>"; the editor's card says "face" then the name in bold: the same words
				should(named[g]).equal(main, 'the pixel ' + grid[g].join(', ') + ' of the view');
				if (main != null) faces.add(main);
			}
			faces.size.should.be.aboveOrEqual(MIN_FACES, 'the grid finds faces: ' + [ ...faces ].join(', '));
			console.log('      ' + grid.length + ' pixels: the same name as main\'s pick at each (' + faces.size + ' faces, ' + named.filter(function (n) { return n == null; }).length + ' pixels on nothing)');
			// the pointer leaves the view: the card goes
			await o.send('Input.dispatchMouseEvent', { type : 'mouseMoved', x : 2, y : 2, button : 'none', buttons : 0 });
			await o.value(frames);
			should(await o.value('document.querySelector(".view3d .piece-card")')).be.null();
		} finally { await o.b.close(); if (browser) await chrome.close(browser); }
	});

	it('lays the shelf\'s row and column labels over the view, in the overlay\'s labels layer inside the view, the view\'s size @slow', async function () {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, BRACKET), 'utf8'));
		doc.outputs = { bracket : '@bracket', base : '@base' };
		doc.view = Object.assign({}, doc.view, { shelf : { rows : [ { key : 'r1', label : 'Workshop', note : 'steel' } ], columns : [ { key : 'c1', label : 'Brackets' }, { key : 'c2', label : 'Plates' } ],
			place : { bracket : [ 'r1', 'c1' ], base : [ 'r1', 'c2' ] } } });
		var link = await screens.linkEncoder(ROOT), nodes = Object.keys(doc.nodes).sort().join(',');
		var shot = { id : 'shelf', title : 'a shelf of two outputs', url : url.pathToFileURL(page).href + '#' + link.key + '=' + await link.encode(doc), storage : {},
			ready : function (st) { return screens.editorReady(st, nodes); } };
		var o = await screens.openApp('editor', shot, { chrome : where });
		try {
			var read = '(() => { const v = document.querySelector(".view3d .viewport").getBoundingClientRect(), layer = document.querySelector(".view3d .viewport > .labels");\n' +
				'if (!layer) return null; const L = layer.getBoundingClientRect();\n' +
				'return { layer : { dx : L.left - v.left, dy : L.top - v.top, width : layer.style.width, height : layer.style.height, w : v.width, h : v.height },\n' +
				'  pieces : document.querySelector(".view3d .viewport").getAttribute("aria-label"),\n' +
				'  labels : [...layer.querySelectorAll(".shelf-label")].map(e => { const r = e.getBoundingClientRect(); return { className : e.className, text : e.firstChild.textContent, note : (e.querySelector("small") || {}).textContent || null,\n' +
				'    display : e.style.display, box : [r.left, r.top, r.right, r.bottom], v : [v.left, v.top, v.right, v.bottom], \n' +
				'    inside : (e.classList.contains("row") ? r.right : (r.left + r.right) / 2) > v.left && (e.classList.contains("row") ? r.right : (r.left + r.right) / 2) < v.right && (r.top + r.bottom) / 2 > v.top && (r.top + r.bottom) / 2 < v.bottom }; }) }; })()';
			var r = null;
			for (var tries = 0; tries < 100; tries++) {
				await o.value(frames);
				r = await o.value(read);
				if (r != null && r.labels.length == 3 && r.labels.every(function (l) { return l.display == ''; })) break;
				await new Promise(function (ok) { setTimeout(ok, 100); });
			}
			should.exist(r, 'the overlay\'s labels layer is in the view');
			r.pieces.should.equal('3D view of every output, on a shelf');
			r.labels.map(function (l) { return [ l.className, l.text, l.note, l.display ]; }).should.eql([
				[ 'shelf-label row', 'Workshop', 'steel', '' ], [ 'shelf-label col', 'Brackets', null, '' ], [ 'shelf-label col', 'Plates', null, '' ] ]);
			// (each label's anchor lies in the view; a row's label may run past the view's left edge, where the layer clips it, as on main)
			r.labels.forEach(function (l) { l.inside.should.be.true(l.text + '\'s anchor lies in the view: ' + JSON.stringify(l)); });
			// the layer covers the view from its top left, at the view's size, the labels placed in the view's own pixels
			r.layer.dx.should.equal(0); r.layer.dy.should.equal(0);
			r.layer.width.should.equal(r.layer.w + 'px');
			Math.abs(parseFloat(r.layer.height) - r.layer.h).should.be.belowOrEqual(1, 'the layer is the view\'s height (the view\'s border below it aside)');
		} finally { await o.b.close(); }
	});
});
// The View menu as main.tsx wires it (#650 slice 7e; editor/liveViewMenu.tsx over editor/viewStatus.ts): the rays' feed
// tells the status after each timed value, and the menu, reading it through useSyncExternalStore, is rendered again only
// when its words change. Rendered by React in Chrome, the real module with a counting stand-in for the overlay's menu.
describe('the live View menu renders again only when its words change, through main.tsx\'s wiring (#650 slice 7e)', function () {
	this.timeout(budget(120000));
	it('15 tells of the status, two changes of its words: the menu rendered three times, its words the last told', async function () {
		var esbuild = require('esbuild');
		var stub = { name : 'counted-menu', setup : function (b) {
			b.onResolve({ filter : /overlay\/ViewMenu\.js$/ }, function () { return { path : 'menu', namespace : 'counted-menu' }; });
			b.onLoad({ filter : /.*/, namespace : 'counted-menu' }, function () {
				return { contents : 'import { createElement } from "react"; export function ViewMenu(p) { window.__menuRenders = (window.__menuRenders || 0) + 1; return createElement("div", { id : "menu" }, p.status == null ? "" : p.status); }',
					loader : 'js', resolveDir : path.join(ROOT, 'editor') };
			});
		} };
		var entry = 'import { createElement } from "react"; import { createRoot } from "react-dom/client";\n'
			+ 'import { LiveViewMenu, RaysNote } from "./liveViewMenu.tsx"; import { ViewStatus } from "./viewStatus.ts"; import { autoWords } from "./auto.ts";\n'
			+ 'const status = new ViewStatus(), host = document.createElement("div"); document.body.appendChild(host);\n'
			+ 'createRoot(host).render(createElement("div", null, createElement(LiveViewMenu, { adapters : [], active : { id : "auto" }, onChoose : () => {}, status }), createElement(RaysNote, { status })));\n'
			+ 'const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));\n'
			+ 'const a = { rays : true, ms : 30, estimated : true, timesDrag : true }, b = { rays : true, ms : 30, estimated : false, live : true, timesDrag : true };\n'
			+ 'window.run = async () => { await frame(); const first = window.__menuRenders; let changed = 0;\n'
			+ '  for (const s of [a, a, a, a, a, b, b, b, b, b, b, b, b, b, b]) { if (status.tell(null, s)) changed++; await frame(); }\n'
			+ '  return { first, renders : window.__menuRenders, changed, changes : status.changes, words : document.getElementById("menu").textContent, last : autoWords(b), note : host.querySelector(".view-note") != null }; };\n';
		var out = await esbuild.build({ stdin : { contents : entry, resolveDir : path.join(ROOT, 'editor'), loader : 'ts' }, bundle : true, format : 'iife', platform : 'browser', write : false, logLevel : 'error',
			jsx : 'automatic', define : { 'process.env.NODE_ENV' : '"production"' }, plugins : [stub] });
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-live-menu-')), file = path.join(dir, 'menu.html');
		fs.writeFileSync(file, '<!doctype html><html><body><script>' + out.outputFiles[0].text.replace(/<\/script/g, '<\\/script') + '</script></body></html>');
		var browser = await chrome.chrome();
		try {
			var p = await chrome.page(browser, url.pathToFileURL(file).href);
			var r = await p.value('window.run()');
			r.first.should.equal(1, 'rendered once at first');
			r.changed.should.equal(2);
			r.changes.should.equal(2);
			r.renders.should.equal(r.first + 2, 'once more for each change of the words, not for each of the 15 tells');
			r.words.should.equal(r.last);
			r.note.should.equal(false, 'no note while the rays draw their own way');
		} finally { await chrome.close(browser); fs.rmSync(dir, { recursive : true, force : true }); }
	});
});

