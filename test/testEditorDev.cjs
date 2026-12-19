var should = require('should');
var fs = require('fs');
var os = require('os');
var path = require('path');
var http = require('http');
var url = require('url');
var chrome = require('./support/chrome.cjs');

// The editor's dev server (editor/dev.mjs, #629): it serves the editor, rebuilds it when a watched file changes and
// tells the open pages to reload, keeps the last good page when a build fails, rebuilds the bundled packages before
// the bundle, moves to the next free port, reports TypeScript's errors, and a reload keeps the document being edited.

var ROOT = path.join(__dirname, '..');
var dev = function () { return import(url.pathToFileURL(path.join(ROOT, 'editor', 'dev.mjs')).href); };
var quiet = function () {};

var get = function (address) {
	return new Promise(function (resolve, reject) {
		http.get(address, function (res) { var body = ''; res.on('data', function (d) { body += d; }); res.on('end', function () { resolve({ status : res.statusCode, body : body }); }); }).on('error', reject);
	});
};
// the server's events, as a page's EventSource reads them: `next(name)` resolves with the next event of that name
var events = function (address) {
	var seen = [], waiting = [], req;
	var deliver = function () {
		waiting = waiting.filter(function (w) {
			var i = seen.findIndex(function (e) { return e.event === w.name; });
			if (i < 0) return true;
			w.resolve(seen.splice(i, 1)[0].data); return false;
		});
	};
	var ready = new Promise(function (resolve) {
		req = http.get(address + 'events', function (res) {
			var buf = '';
			res.on('data', function (d) {
				buf += d;
				var k;
				while ((k = buf.indexOf('\n\n')) >= 0) {
					var block = buf.slice(0, k); buf = buf.slice(k + 2);
					var ev = /^event: (.*)$/m.exec(block), data = /^data: (.*)$/m.exec(block);
					if (ev) seen.push({ event : ev[1], data : JSON.parse(data[1]) });
				}
				deliver();
			});
			resolve();
		});
	});
	return {
		ready : ready,
		next : function (name, ms) {
			return new Promise(function (resolve, reject) {
				var t = setTimeout(function () { reject(new Error('no "' + name + '" event within ' + ms + ' ms')); }, ms || 20000);
				waiting.push({ name : name, resolve : function (d) { clearTimeout(t); resolve(d); } });
				deliver();
			});
		},
		// forgets the events seen so far (a watcher may report the files written just before it started)
		drain : function () { seen.length = 0; },
		close : function () { req.destroy(); },
	};
};
// a process's state letter (R, S, Z…), or null when there is no such process: /proc on Linux, ps elsewhere
var processState = function (pid) {
	if (process.platform === 'linux') {
		// /proc/<pid>/stat is "pid (name) state …"; the name may hold spaces and parentheses, so read after the last ")"
		try { var stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3); } catch (e) { return null; }
	}
	try { return require('child_process').execSync('ps -o stat= -p ' + pid, { encoding : 'utf8' }).trim().charAt(0) || null; } catch (e) { return null; }
};
// running: it exists and is not a zombie (a zombie has exited and only waits for its parent to read its status)
var alive = function (pid) { var s = processState(pid); return s !== null && s !== 'Z'; };
var zombie = function (pid) { return processState(pid) === 'Z'; };
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
var tmp = function () { return fs.mkdtempSync(path.join(os.tmpdir(), 'editor-dev-')); };

describe('editor dev server (editor/dev.mjs)', function () {
	this.timeout(90000);

	describe('on a small bundle of its own', function () {
		var dir, server, ev;
		beforeEach(async function () {
			dir = tmp();
			fs.writeFileSync(path.join(dir, 'main.ts'), 'declare const WORKER_SOURCE : string; export const answer : string = "answer-42"; console.log(answer, WORKER_SOURCE.length);\n');
			fs.writeFileSync(path.join(dir, 'worker.ts'), 'console.log("worker");\n');
			fs.mkdirSync(path.join(dir, 'pkg'));
			fs.writeFileSync(path.join(dir, 'index.html'), '<!DOCTYPE html><html><head><style>body{color:red}</style></head><body><!--BUNDLE--></body></html>');
			server = await (await dev()).start({ port : 0, types : false, log : quiet, watch : [dir], template : path.join(dir, 'index.html'), entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') },
				packages : { dirs : [path.join(dir, 'pkg')], command : 'node -e "require(\'fs\').writeFileSync(' + JSON.stringify(path.join(dir, 'packages-built')).replace(/"/g, '\\"') + ', String(Date.now()))"' } });
			ev = events(server.url);
			await ev.ready;
			await sleep(300);
			ev.drain();
		});
		afterEach(async function () { ev.close(); await server.close(); fs.rmSync(dir, { recursive : true, force : true }); });

		it('serves the page with the live-reload client, and source maps beside it naming the TypeScript sources', async function () {
			server.url.should.match(/^http:\/\/127\.0\.0\.1:\d+\/$/);
			var r = await get(server.url);
			r.status.should.equal(200);
			r.body.should.containEql('new EventSource("/events")');
			r.body.should.not.containEql('sourceMappingURL=data:');
			r.body.should.containEql('//# sourceMappingURL=main.js.map');
			// the worker runs from a string, so its map's address is absolute
			r.body.should.containEql('sourceMappingURL=' + server.url + 'worker.js.map');
			JSON.parse((await get(server.url + 'main.js.map')).body).sources.some(function (s) { return /main\.ts$/.test(s); }).should.be.true();
			JSON.parse((await get(server.url + 'worker.js.map')).body).sources.some(function (s) { return /worker\.ts$/.test(s); }).should.be.true();
			(await get(server.url + 'nothing-here')).status.should.equal(404);
		});

		it('a change under a watched folder rebuilds the bundle and tells the pages to reload', async function () {
			fs.writeFileSync(path.join(dir, 'main.ts'), 'declare const WORKER_SOURCE : string; export const answer : string = "answer-43"; console.log(answer, WORKER_SOURCE.length);\n');
			await ev.next('reload');
			server.page().should.containEql('answer-43');
		});

		it('a change to the style alone goes into the open pages without a reload; any other change to the page reloads', async function () {
			fs.writeFileSync(path.join(dir, 'index.html'), '<!DOCTYPE html><html><head><style>body{color:blue}</style></head><body><!--BUNDLE--></body></html>');
			(await ev.next('style')).should.equal('body{color:blue}');
			server.page().should.containEql('body{color:blue}');
			ev.drain();
			fs.writeFileSync(path.join(dir, 'index.html'), '<!DOCTYPE html><html><head><title>t</title><style>body{color:blue}</style></head><body><!--BUNDLE--></body></html>');
			await ev.next('reload');
			server.page().should.containEql('<title>t</title>');
		});

		it('a failed build keeps the last good page, tells the open pages and a page opened later, and the fix clears it', async function () {
			var good = server.page();
			fs.writeFileSync(path.join(dir, 'main.ts'), 'export const answer = ;\n');
			var error = await ev.next('failed');
			ev.drain();
			error.should.match(/main\.ts:1:\d+: /);
			server.page().should.equal(good);
			// a page opened while the build is broken gets the error at once
			var late = events(server.url); await late.ready;
			(await late.next('failed', 5000)).should.equal(error);
			late.close();
			fs.writeFileSync(path.join(dir, 'main.ts'), 'declare const WORKER_SOURCE : string; export const answer : string = "answer-44"; console.log(answer, WORKER_SOURCE.length);\n');
			await ev.next('reload');
			server.page().should.containEql('answer-44');
		});

		it('a failed package build stays failed until the packages build: a save elsewhere does not clear it', async function () {
			var bad = await (await dev()).start({ port : 0, types : false, log : quiet, watch : [dir], entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') },
				packages : { dirs : [path.join(dir, 'pkg')], command : 'node -e "process.exit(require(\'fs\').existsSync(' + JSON.stringify(path.join(dir, 'pkg', 'broken')).replace(/"/g, '\\"') + ') ? 1 : 0)"' } });
			var bev = events(bad.url);
			try {
				await bev.ready; await sleep(300); bev.drain();
				fs.writeFileSync(path.join(dir, 'pkg', 'broken'), '1');
				(await bev.next('failed')).should.match(/the packages did not build/);
				bev.drain();
				fs.writeFileSync(path.join(dir, 'main.ts'), 'declare const WORKER_SOURCE : string; export const answer : string = "answer-45"; console.log(answer, WORKER_SOURCE.length);\n');
				(await bev.next('failed')).should.match(/the packages did not build/);
				bad.page().should.not.containEql('answer-45');
				bev.drain();
				fs.rmSync(path.join(dir, 'pkg', 'broken'));
				await bev.next('reload');
				bad.page().should.containEql('answer-45');
			} finally { bev.close(); await bad.close(); }
		});

		it('a package saved while the package command runs makes it run again', async function () {
			// the command counts its runs and, on its first run after the test asks (a file "hold"), waits for a file "go"
			var count = path.join(dir, 'runs'), go = path.join(dir, 'go'), hold = path.join(dir, 'hold');
			var script = path.join(dir, 'pkgcmd.js');
			fs.writeFileSync(script, 'const fs = require("fs"); const n = (fs.existsSync(' + JSON.stringify(count) + ') ? +fs.readFileSync(' + JSON.stringify(count) + ', "utf8") : 0) + 1; fs.writeFileSync(' + JSON.stringify(count) + ', String(n));' +
				'const t = Date.now(); while (n == 1 && fs.existsSync(' + JSON.stringify(hold) + ') && !fs.existsSync(' + JSON.stringify(go) + ') && Date.now() - t < 20000) { const s = Date.now(); while (Date.now() - s < 20); }');
			var slow = await (await dev()).start({ port : 0, types : false, log : quiet, watch : [], template : path.join(dir, 'index.html'), entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') },
				packages : { dirs : [path.join(dir, 'pkg')], command : JSON.stringify(process.execPath) + ' ' + JSON.stringify(script) } });
			var sev = events(slow.url);
			try {
				await sev.ready; await sleep(300);
				fs.rmSync(count, { force : true }); fs.writeFileSync(hold, '1'); sev.drain();
				fs.writeFileSync(path.join(dir, 'pkg', 'a.ts'), 'export const a = 1;\n');
				for (var k = 0; k < 200 && !fs.existsSync(count); k++) await sleep(50);
				fs.readFileSync(count, 'utf8').should.equal('1');
				fs.writeFileSync(path.join(dir, 'pkg', 'b.ts'), 'export const b = 1;\n');
				await sleep(300);
				fs.writeFileSync(go, '1');
				for (k = 0; k < 200 && fs.readFileSync(count, 'utf8') != '2'; k++) await sleep(50);
				fs.readFileSync(count, 'utf8').should.equal('2');
			} finally { sev.close(); await slow.close(); }
		});

		it('a change under a package folder runs the package command before the bundle', async function () {
			// a watcher may report the setup's folder late and run the command once already: start from no trace
			await sleep(300);
			fs.rmSync(path.join(dir, 'packages-built'), { force : true });
			ev.drain();
			fs.writeFileSync(path.join(dir, 'pkg', 'index.ts'), 'export const x = 1;\n');
			await ev.next('reload');
			fs.existsSync(path.join(dir, 'packages-built')).should.be.true();
		});

		it('a taken port moves the server to the next one', async function () {
			var other = await (await dev()).start({ port : server.port, types : false, log : quiet, watch : [dir], packages : { dirs : [], command : 'true' },
				entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') } });
			try {
				other.port.should.be.above(server.port);
				(await get(other.url)).status.should.equal(200);
			} finally { await other.close(); }
		});

		it('reports TypeScript\'s errors with their file and line, and clears them once fixed', async function () {
			fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions : { strict : true, noEmit : true, target : 'ES2020' }, files : ['typed.ts'] }));
			fs.writeFileSync(path.join(dir, 'typed.ts'), 'export const n : number = "a";\n');
			var typed = await (await dev()).start({ port : 0, log : quiet, tsconfig : path.join(dir, 'tsconfig.json'), watch : [], packages : { dirs : [], command : 'true' },
				entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') } });
			var tev = events(typed.url);
			try {
				await tev.ready;
				(await tev.next('types', 30000)).should.match(/typed\.ts\(1,14\): error TS2322/);
				fs.writeFileSync(path.join(dir, 'typed.ts'), 'export const n : number = 1;\n');
				(await tev.next('types', 30000)).should.equal('');
			} finally { tev.close(); await typed.close(); }
		});
	});

	it('stopped by SIGTERM, the server takes its TypeScript check down with it', async function () {
		var spawn = require('child_process').spawn, exec = require('child_process').execSync;
		var child = spawn(process.execPath, [path.join(ROOT, 'editor', 'dev.mjs')], { cwd : ROOT, env : Object.assign({}, process.env, { PORT : '0' }), stdio : ['ignore', 'pipe', 'pipe'] });
		var out = '';
		child.stdout.on('data', function (d) { out += d; });
		for (var k = 0; k < 600 && !/TypeScript in the background/.test(out); k++) await sleep(50);
		out.should.match(/TypeScript in the background/);
		var tscs = function () { try { return exec('pgrep -P ' + child.pid + ' -f "typescript/bin/tsc"', { encoding : 'utf8' }).trim().split('\n').filter(Boolean); } catch (e) { return []; } };
		var mine = tscs();
		try {
			mine.length.should.equal(1);
			child.kill('SIGTERM');
			await new Promise(function (r) { child.on('exit', r); });
			await sleep(500);
			alive(+mine[0]).should.be.false();
			// the server reaped its check itself: no zombie of it is left for the machine's init to reap
			zombie(+mine[0]).should.be.false();
		} finally {
			// a failed assertion must not leave a server and its check running
			if (child.exitCode === null) child.kill('SIGKILL');
			mine.forEach(function (pid) { try { process.kill(+pid, 'SIGKILL'); } catch (e) { /* gone already */ } });
		}
	});

	describe('on the editor itself', function () {
		var dir, server, b;
		before(async function () {
			dir = tmp();
			// the editor's own page, copied so the test can change its style
			fs.copyFileSync(path.join(ROOT, 'editor', 'index.html'), path.join(dir, 'index.html'));
			server = await (await dev()).start({ port : 0, types : false, log : quiet, watch : [dir], template : path.join(dir, 'index.html'), packages : { dirs : [], command : 'true' } });
			b = await chrome.chrome();
		});
		after(async function () { if (b) await chrome.close(b); if (server) await server.close(); fs.rmSync(dir, { recursive : true, force : true }); });

		it('a reload keeps the document being edited, not the one in the link it was opened from @slow', async function () {
			var t = await b.cdp.send('Target.createTarget', { url : 'about:blank' });
			var s = (await b.cdp.send('Target.attachToTarget', { targetId : t.targetId, flatten : true })).sessionId;
			var ev = async function (e) { var r = await b.cdp.send('Runtime.evaluate', { expression : e, returnByValue : true, awaitPromise : true }, s); return r.result.value; };
			await b.cdp.send('Page.enable', {}, s);
			// no WebGL 2 for the exact view spike's ray canvas (#614): headless Chrome draws by software, where one picture by
			// rays takes close to a minute of the page's thread, and the page answers nothing meanwhile. The editor then draws
			// its mesh, as with no GPU; what is checked here is the reload
			await b.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source : '(() => { const g = HTMLCanvasElement.prototype.getContext;\n' +
				'HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return this.className == "gpu-preview" ? null : g.call(this, kind, ...a); }; })();' }, s);
			// the link's document, encoded as editor/storage.ts does (deflate-raw, base64url)
			var doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'samples', 'art-nouveau-vase.graph.json'), 'utf8'));
			doc.meta.name = 'From the link';
			var link = require('zlib').deflateRawSync(Buffer.from(JSON.stringify(doc))).toString('base64url');
			await b.cdp.send('Page.navigate', { url : server.url + '#g=' + link }, s);
			var until = async function (expr) { for (var k = 0; k < 400; k++) { if (await ev(expr)) return; await sleep(50); } throw new Error('timed out: ' + expr); };
			var KEY = '"nurbs-ts/editor/document"';
			await until('(JSON.parse(localStorage.getItem(' + KEY + ') || "null") || {}).meta?.name == "From the link"');
			// an edit since the link was opened, as the autosave holds it
			await ev('(() => { const d = JSON.parse(localStorage.getItem(' + KEY + ')); d.meta.name = "Edited since"; localStorage.setItem(' + KEY + ', JSON.stringify(d)); })()');
			(await ev('window.__beforeReload = 1')).should.equal(1);
			fs.writeFileSync(path.join(dir, 'touch.txt'), String(Date.now()));
			await until('window.__beforeReload === undefined && document.readyState == "complete"');
			await sleep(1500);
			(await ev('location.hash')).should.equal('');
			(await ev('JSON.parse(localStorage.getItem(' + KEY + ')).meta.name')).should.equal('Edited since');

			// then a change to the style alone: the page takes the new sheet and is not reloaded
			(await ev('window.__stillHere = 1')).should.equal(1);
			var html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
			fs.writeFileSync(path.join(dir, 'index.html'), html.replace('</style>', 'body{outline:3px solid rgb(1, 2, 3)}\n</style>'));
			await until('getComputedStyle(document.body).outlineColor == "rgb(1, 2, 3)"');
			(await ev('window.__stillHere')).should.equal(1);
		});
	});
});
