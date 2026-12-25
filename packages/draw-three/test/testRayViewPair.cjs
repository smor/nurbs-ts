var should = require('should');
var path = require('path'), url = require('url');

// The two ray workers' pair (#650 slice 7c, packages/draw-three/src/RayViewPair.ts), in Node: its two views are stand-ins
// that keep what a worker's RayView keeps (the part's own program it shows or keeps aside, one at a time; the back
// compiles a program for a tree it does not hold, the front never does), so that the specs read what the pair asks of
// each worker, which canvas it shows, and how many programs were compiled, at the moment each step happens. The real
// workers are drawn by testRaysAdapter.cjs.
var PAIR = path.join(__dirname, '..', 'dist', 'RayViewPair.js');
var M;

// a promise and its resolve
var deferred = function () { var d = {}; d.promise = new Promise(function (r) { d.resolve = r; }); return d; };
var tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); };

// a stand-in canvas: its style's display and its classes
var canvasOf = function () {
	var classes = new Set();
	return { style : { display : '' }, classList : { add : function (c) { classes.add(c); }, remove : function (c) { classes.delete(c); }, contains : function (c) { return classes.has(c); } }, removed : false, remove : function () { this.removed = true; } };
};

// a stand-in for a worker's RayView: `own` is the part's own program it holds (shown, or aside while the generic program
// draws another tree), `compiles` counts each tree's programs compiled, `asked` each plan given (with the role it was
// given in); a compile's drawing waits for `finish(key)`; `settledHold` holds `settled` until let go, and `settledNone` makes
// it answer null (the GPU gave no answer in time); `lose`, `restore` and `breakNow` are the pair's own listeners
var viewOf = function (log) {
	var v = { role0 : 'whole', roles : [], own : null, ownShown : false, latest : null, compiles : {}, asked : [], waits : {}, settledHold : null, settledNone : false, renders : 0, forgot : 0, failedKey : null, noDraw : false };
	var compile = function (key) {
		v.compiles[key] = (v.compiles[key] || 0) + 1;
		var d = deferred();
		v.waits[key] = d;
		v.pending = key;
		return d.promise.then(function (ok) {
			if (v.pending !== key) return false;
			v.pending = null;
			if (ok) { v.own = key; v.ownShown = true; }
			return ok && v.latest === key;
		});
	};
	var drawn = Promise.resolve(true);
	return Object.assign(v, {
		ready : Promise.resolve(true),
		// (`ok` false: the compile failed, and `failure` says so; `lost`: it ended with the context, no failure)
		finish : function (key, ok, lost) { var d = v.waits[key]; if (d == null) throw new Error('no compile of ' + key); delete v.waits[key]; if (ok === false && !lost) v.failedKey = key; d.resolve(ok !== false); },
		failed : function () { return null; },
		onContext : function (l, r) { v.lose = l; v.restore = r; }, onBroken : function (b) { v.breakNow = b; }, loseContext : function () {},
		pickKnown : function () { return null; },
		role : function (r) { v.role0 = r; v.roles.push(r); },
		update : function (data) {
			var key = data.key;
			v.latest = key;
			v.asked.push({ key : key, role : v.role0, val : data.val });
			if (v.own === key) { v.ownShown = true; v.pending = null; drawn = Promise.resolve(true); return 'uniforms'; }
			// (in front, a plan with no tree is not drawn: no generic program can, and the front compiles none)
			if (v.role0 === 'front' || v.role0 === 'whole') { v.ownShown = false; v.pending = null; v.noDraw = data.code == null; drawn = Promise.resolve(!v.noDraw); return 'program'; }
			if (v.pending === key) return 'program';
			// (the back lets go of the program it held once it compiles another)
			drawn = compile(key);
			return 'program';
		},
		drawn : function () { return drawn; },
		kept : function () { return drawn.then(function (ok) { return ok && v.ownShown; }); },
		current : function () { return !v.noDraw; },
		keeping : function () { return v.ownShown; },
		programs : function () { return { latest : v.latest || '', shown : v.latest, drawn : true, keeping : v.ownShown, failure : null, generic : !v.ownShown }; },
		generic : function () { return Promise.resolve(true); },
		moving : function () {}, camera : function () {}, size : function () {},
		render : function () { v.renders++; },
		settled : function () { var at = function () { return v.settledNone ? null : 0; }; return v.settledHold != null ? v.settledHold.promise.then(at) : Promise.resolve(at()); },
		frameTime : function () { return Promise.resolve({ ms : 1 }); },
		motifs : function () { return Promise.resolve({}); },
		failure : function () { return v.failedKey != null && v.failedKey === v.latest ? 'did not compile' : null; },
		picture : function () { return Promise.resolve(null); },
		// (a shading given: the program being compiled is another variant's, so its wait ends unfinished, as RayView's)
		shading : function (mode) { v.shade = mode; v.pending = null; }, volume : function () { return Promise.resolve({ volume : 1, by : v, of : v.latest }); },
		pick : function () { return null; }, pickAt : function () { return Promise.resolve(null); },
		forget : function () { v.own = null; v.ownShown = false; v.forgot++; }, colors : function () {}, looks : function () {}, highlight : function () {},
		uniformVectors : function () { return 1024; }, image : function () { throw new Error('no'); }, dispose : function () {},
	});
};

// a pair made over two stand-ins, its first view's generic program drawn
var made = [];
var pairOf = async function () {
	var views = [], canvases = [canvasOf(), canvasOf()];
	var p = M.createRayViewPair(canvases, { maxPixelRatio : 1, fov : 35, color : '#000', background : '#fff' }, [{}, {}], function () { var v = viewOf(); views.push(v); return v; });
	made.push(p);
	(await p.ready).should.be.true();
	await tick(5);
	return { p : p, views : views, canvases : canvases };
};
// a plan of tree `key` (with a faster program unless `noFast`), and a drag's value of it (`val`)
var plan = function (key, noFast) { return Object.assign({ key : key, glsl : '// first ' + key, code : new Float32Array(4), faces : [] }, noFast ? {} : { fast : '// faster ' + key }); };
var valueOf = function (key, val) { return Object.assign(plan(key), { val : val }); };
// which canvas shows, by index (-1: none), and each canvas's display
var shown = function (o) { return o.canvases.map(function (c) { return c.style.display; }); };
// waits until `test` holds, up to `ms`
var until = async function (test, ms) { var t0 = Date.now(); while (!test() && Date.now() - t0 < ms) await tick(5); return test(); };

describe('two ray workers drawn as one: what the pair asks of each, and what it shows (#650 slice 7c)', function () {
	this.timeout(20000);
	before(async function () {
		global.requestAnimationFrame = function (f) { return setTimeout(function () { f(Date.now()); }, 1); };
		M = await import(url.pathToFileURL(PAIR).href);
	});
	afterEach(function () { made.forEach(function (p) { p.dispose(); }); made = []; });
	after(function () { delete global.requestAnimationFrame; });

	// The view is shown or hidden (the adapter: a part drawn, a lost context) while the workers change roles: what the
	// caller asked last holds on the canvas that ends up on screen, and the other is hidden.
	[ true, false ].forEach(function (on) {
		it('shown ' + on + ' while the workers change roles: the canvas on screen after the change is ' + (on ? 'shown' : 'hidden') + ', the other hidden', async function () {
			var o = await pairOf();
			o.p.display(!on);
			o.p.update(plan('X'));
			// (at rest: the back compiles the part's own program after PAIR_IDLE_MS, 1.5 s)
			(await until(function () { return o.views[1].waits.X != null; }, 4000)).should.be.true('the back compiles the part\'s program once the input rests');
			o.views[0].settledHold = deferred(); o.views[1].settledHold = deferred();
			o.views[1].finish('X');
			(await until(function () { return o.views[1].role0 === 'front'; }, 2000)).should.be.true('the back comes on screen');
			// (the change of roles under way: the back's picture not finished yet)
			o.p.display(on);
			o.views[1].settledHold.resolve(); o.views[0].settledHold.resolve();
			(await until(function () { return o.p.flips() == 1; }, 2000)).should.be.true('the workers changed roles');
			o.p.front().should.equal(o.canvases[1]);
			shown(o).should.eql(['none', on ? 'block' : 'none'], 'what was asked during the change holds on the canvas on screen');
		});
	});

	// During a change of roles, a drag's values go to the incoming view alone (drawn by both, the two pictures shared the
	// GPU), and the canvas comes on screen only once the incoming view has drawn the last value given; the front is given
	// none, and draws nothing.
	it('during a change of roles the front is given no values and draws nothing, and the canvas that comes on screen has drawn the latest value', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1];
		o.p.moving(true);
		o.p.update(valueOf('A', 0));
		(await until(function () { return v1.waits.A != null; }, 400)).should.be.true('A compiled in the back at once');
		v1.settledHold = deferred();
		v1.finish('A');
		(await until(function () { return v1.role0 === 'front'; }, 2000)).should.be.true('the back comes on screen');
		var frontAsked = v0.asked.length, frontRenders = v0.renders;
		for (var k = 1; k <= 3; k++) { o.p.update(valueOf('A', k)); o.p.render(); await tick(2); }
		console.log('      during the change: the front was given ' + (v0.asked.length - frontAsked) + ' values and drew ' + (v0.renders - frontRenders) + '; the incoming view ' + JSON.stringify(v1.asked.slice(-3).map(function (a) { return a.val; })));
		(v0.asked.length - frontAsked).should.equal(0, 'no value given to the front during the change');
		(v0.renders - frontRenders).should.equal(0, 'no picture drawn by the front during the change');
		o.p.flips().should.equal(0, 'not on screen before its picture is finished');
		v1.settledHold.resolve(); v1.settledHold = null;
		(await until(function () { return o.p.flips() == 1; }, 2000)).should.be.true('the workers changed roles');
		v1.asked[v1.asked.length - 1].val.should.equal(3, 'the canvas on screen has been given the latest value');
		o.p.front().should.equal(o.canvases[1]);
		o.p.moving(false);
	});

	// A change of roles dropped (here a context lost meanwhile): the front, given none of the drag's values during it, is
	// given the latest at once and draws it.
	it('a change of roles dropped gives the front the latest value at once', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1];
		o.p.moving(true);
		o.p.update(valueOf('A', 0));
		(await until(function () { return v1.waits.A != null; }, 400)).should.be.true('A compiled in the back at once');
		v1.settledHold = deferred();
		v1.finish('A');
		(await until(function () { return v1.role0 === 'front'; }, 2000)).should.be.true('the back comes on screen');
		o.p.update(valueOf('A', 1)); o.p.update(valueOf('A', 2)); o.p.render();
		var renders = v0.renders;
		v0.lose();
		v1.settledHold.resolve(); v1.settledHold = null;
		(await until(function () { return v0.asked[v0.asked.length - 1].val === 2; }, 2000)).should.be.true('the front given the latest value once the change is dropped');
		v0.renders.should.be.above(renders, 'and it draws it');
		o.p.flips().should.equal(0, 'no change of roles');
		o.p.moving(false);
	});

	// A drag across three trees, from a tree whose own program is not kept yet: each new tree is drawn by the generic
	// program in front and has its first program compiled in the back at once, during the drag, also a tree with no faster
	// program; the drag is never left on the generic program until it rests.
	it('a drag across three trees, from one not kept, has each new tree\'s first program compiled in the back at once, a tree with no faster program too', async function () {
		var o = await pairOf();
		// the first tree, at rest: not kept yet (the pair waits for the rest, polling)
		o.p.update(plan('A'));
		await tick(150);
		o.p.moving(true);
		var trees = [plan('B'), plan('C', true), plan('D')];
		for (var i = 0; i < trees.length; i++) {
			var t = trees[i], backIndex = o.views.indexOf(o.views[o.canvases.indexOf(o.p.front()) == 0 ? 1 : 0]);
			o.p.update(t);
			var compiled = await until(function () { return o.views[backIndex].waits[t.key] != null; }, 400);
			console.log('      ' + t.key + (t.fast == null ? ' (no faster program)' : '') + ': compiled in the back during the drag ' + compiled + ', as ' + JSON.stringify(o.views[backIndex].asked.filter(function (a) { return a.key == t.key; })));
			compiled.should.be.true(t.key + '\'s program compiled in the back at once, during the drag');
			o.views[backIndex].asked.filter(function (a) { return a.key == t.key; })[0].role.should.equal('back-first', 'its first program, not its faster one, during the drag');
			var flips = o.p.flips();
			o.views[backIndex].finish(t.key);
			(await until(function () { return o.p.flips() == flips + 1; }, 2000)).should.be.true(t.key + '\'s own program comes on screen');
			o.p.front().should.equal(o.canvases[backIndex]);
		}
		o.p.moving(false);
	});

	// X, then Y, then X again by the worker that kept it; then Z, which the back compiles and so lets X go, and Y again before
	// Z is compiled; then X: no worker holds X any more, so the front draws it at once by the generic program while the back
	// compiles it, rather than the pair waiting on a back that no longer has it.
	it('X, Y, X, then Z (the back lets X go), Y before Z is compiled, then X: drawn at once in front while the back compiles it', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1];
		var compilesOf = function (key) { return (v0.compiles[key] || 0) + '/' + (v1.compiles[key] || 0); };
		var frontView = function () { return o.views[o.canvases.indexOf(o.p.front())]; };
		var holder = function (key) { return frontView().own === key && frontView().ownShown; };
		o.p.moving(true);
		// X: compiled by the second worker, which comes on screen
		o.p.update(plan('X'));
		(await until(function () { return v1.waits.X != null; }, 1000)).should.be.true();
		v1.finish('X');
		(await until(function () { return o.p.flips() == 1 && holder('X'); }, 2000)).should.be.true('X on screen by its program');
		// Y: compiled by the first, which comes on screen; the second keeps X
		o.p.update(plan('Y'));
		(await until(function () { return v0.waits.Y != null; }, 1000)).should.be.true();
		v0.finish('Y');
		(await until(function () { return o.p.flips() == 2 && holder('Y'); }, 2000)).should.be.true('Y on screen by its program');
		// X: the second worker, which kept it, comes on screen with no compile
		o.p.update(plan('X'));
		(await until(function () { return o.p.flips() == 3 && holder('X'); }, 2000)).should.be.true('X on screen again, by the worker that kept it');
		compilesOf('X').should.equal('0/1', 'X compiled once so far');
		// Y: the first worker, which kept it, comes on screen
		o.p.update(plan('Y'));
		(await until(function () { return o.p.flips() == 4 && holder('Y'); }, 2000)).should.be.true('Y on screen again');
		// Z: the second worker compiles it, letting X go; Y again before Z is compiled (the front still holds Y)
		o.p.update(plan('Z'));
		(await until(function () { return v1.waits.Z != null; }, 1000)).should.be.true('Z compiled in the back');
		o.p.update(plan('Y'));
		(await until(function () { return holder('Y'); }, 1000)).should.be.true('Y drawn by the front, which kept it');
		v1.finish('Z');
		await tick(30);
		v1.own.should.equal('Z', 'the second worker holds Z now, not X');
		// X: held by no worker. Drawn at once in front (by the generic program), compiled in the back, which comes on screen
		var asked = v0.asked.length;
		o.p.update(plan('X'));
		var inFront = v0.asked.slice(asked).map(function (a) { return a.key; });
		console.log('      X again, held by no worker: asked of the front ' + JSON.stringify(inFront) + '; X compiled ' + compilesOf('X') + ' (first / second worker)');
		inFront.should.containEql('X', 'the front draws X at once, by the generic program');
		(await until(function () { return v1.waits.X != null; }, 1000)).should.be.true('X compiled in the back');
		v1.finish('X');
		(await until(function () { return holder('X'); }, 2000)).should.be.true('X on screen by its program');
		compilesOf('X').should.equal('0/2');
		o.p.moving(false);
	});

	// a swap under way: A compiled in the back during a drag, its picture held unfinished, with the front's values going to it
	var swapping = async function (o) {
		var v1 = o.views[1];
		o.p.moving(true);
		o.p.update(valueOf('A', 0));
		(await until(function () { return v1.waits.A != null; }, 400)).should.be.true('A compiled in the back at once');
		v1.settledHold = deferred();
		v1.finish('A');
		(await until(function () { return v1.role0 === 'front'; }, 2000)).should.be.true('the back comes on screen');
	};

	// The volume asked during a change of roles is measured by the view coming on screen, which alone has the latest values.
	it('during a change of roles, the volume is measured by the view coming on screen, which has the latest value', async function () {
		var o = await pairOf();
		await swapping(o);
		o.p.update(valueOf('A', 1));
		var got = await o.p.volume(64);
		(got.by === o.views[1]).should.be.true('measured by the incoming view');
		o.views[1].asked[o.views[1].asked.length - 1].val.should.equal(1, 'which was given the latest value');
		o.views[1].settledHold.resolve();
		o.p.moving(false);
	});

	// The end of the latest picture (`settled`, Auto's timing and a drag's) asked during a change of roles is the incoming
	// view's, which alone was given the latest value and drew it (a review's finding on #718).
	it('during a change of roles, settled() is the end of the incoming view\'s picture, which has the latest value', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1], asked = [];
		v0.settled0 = v0.settled; v1.settled0 = v1.settled;
		v0.settled = function () { asked.push(0); return v0.settled0(); };
		v1.settled = function () { asked.push(1); return v1.settled0(); };
		await swapping(o);
		o.p.update(valueOf('A', 1)); o.p.render();
		asked.length = 0;
		var end = o.p.settled();
		asked.should.eql([1], 'the incoming view fenced');
		v1.settledHold.resolve();
		(await end).should.equal(0);
		o.p.moving(false);
	});

	// A camera or a size given after the incoming view's picture was answered for, before its canvas comes on screen: its
	// new picture is waited for too, so the canvas never shows before the picture it is to show (a review's finding).
	it('a camera given during a change of roles, after the incoming picture is answered for: its picture is waited for before the swap', async function () {
		var o = await pairOf();
		var v1 = o.views[1], fenced = 0;
		v1.settled0 = v1.settled;
		v1.settled = function () { fenced++; return v1.settled0(); };
		await swapping(o);
		// (the incoming picture's fence asked, held)
		var before = fenced;
		before.should.equal(1);
		// (the camera lands between the answer and the next frame, `requestAnimationFrame`)
		var raf = global.requestAnimationFrame, moved = false;
		global.requestAnimationFrame = function (f) { if (!moved) { moved = true; o.p.camera({ position : [9, 9, 9], target : [0, 0, 0], near : 1, far : 100 }); o.p.render(); } return raf(f); };
		v1.settledHold.resolve(); v1.settledHold = null;
		(await until(function () { return o.p.flips() == 1; }, 2000)).should.be.true('the workers changed roles');
		global.requestAnimationFrame = raf;
		moved.should.be.true();
		(fenced - before).should.equal(1, 'the camera\'s picture fenced too before the swap');
		o.p.moving(false);
	});

	// A shading chosen while the back compiles the part's program (Curvature, a variant of its own): the wait for the
	// program before ends unfinished, and the back is asked for the new variant, so the shading chosen comes on screen
	// (a review's finding on #718).
	it('Curvature chosen while the back compiles: the back is asked again for its variant, which comes on screen', async function () {
		var o = await pairOf();
		var v1 = o.views[1];
		o.p.moving(true);
		o.p.update(valueOf('A', 0));
		(await until(function () { return v1.waits.A != null; }, 400)).should.be.true('A compiled in the back at once');
		o.p.shading('curvature');
		await tick(5);
		v1.finish('A');
		(await until(function () { return v1.waits.A != null; }, 1000)).should.be.true('the back asked again, for the variant chosen');
		v1.compiles.A.should.equal(2);
		v1.finish('A');
		(await until(function () { return o.p.flips() == 1; }, 2000)).should.be.true('on screen');
		o.p.moving(false);
	});

	// The programs forgotten (a context given back) during a change of roles: the change is dropped, the view that was coming
	// on screen goes back, and the next values go to the front.
	it('forget() during a change of roles drops it: the incoming view goes back, and the next values are the front\'s', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1];
		await swapping(o);
		o.p.forget();
		v1.role0.should.equal('back', 'the incoming view back to the back');
		v1.settledHold.resolve(); v1.settledHold = null;
		await tick(30);
		o.p.flips().should.equal(0, 'no change of roles');
		o.p.front().should.equal(o.canvases[0]);
		var asked = v0.asked.length;
		o.p.update(valueOf('A', 5));
		v0.asked.length.should.equal(asked + 1, 'the next value given to the front');
		v0.asked[v0.asked.length - 1].val.should.equal(5);
		o.p.moving(false);
	});

	// The incoming view's picture not answered for by the GPU (null: past the wait, or its context lost): the canvas does not
	// come on screen, the front is given the latest value, and the change is asked again, which swaps once answered.
	it('a change of roles whose picture the GPU gives no answer for does not swap, and swaps once asked again with an answer', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1];
		v1.settledNone = true;
		await swapping(o);
		o.p.update(valueOf('A', 1));
		v1.settledHold.resolve(); v1.settledHold = null;
		(await until(function () { return v0.asked[v0.asked.length - 1].val === 1; }, 2000)).should.be.true('the front given the latest value');
		// (not asked again during the drag: the front takes the values, and the GPU is not asked for another wait)
		var tries = v1.roles.filter(function (r) { return r === 'front'; }).length;
		o.p.update(valueOf('A', 2));
		await tick(400);
		var during = v1.roles.filter(function (r) { return r === 'front'; }).length - tries;
		console.log('      changes of roles tried again during the drag: ' + during);
		during.should.equal(0, 'not tried again before the rest');
		v0.asked[v0.asked.length - 1].val.should.equal(2, 'the front given the next value');
		o.p.flips().should.equal(0, 'not on screen with no answer');
		o.p.front().should.equal(o.canvases[0]);
		v1.settledNone = false;
		o.p.moving(false);
		(await until(function () { return o.p.flips() == 1; }, 4000)).should.be.true('swapped once asked again at rest, with an answer');
		o.p.front().should.equal(o.canvases[1]);
	});

	// The back worker's context lost alone: its canvas is hidden, so the front draws on and the caller is not told; the
	// back's programs are forgotten once it is back, and it compiles anew. The front's lost: the caller is told.
	it('the back worker\'s context lost alone leaves the front drawing; the front\'s is told to the caller', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1], told = [];
		o.p.onContext(function () { told.push('lost'); }, function () { told.push('restored'); });
		o.p.moving(true);
		o.p.update(valueOf('A', 0));
		(await until(function () { return v1.waits.A != null; }, 400)).should.be.true('A compiled in the back');
		v1.lose();
		told.should.eql([], 'the caller not told');
		o.p.update(valueOf('A', 1));
		v0.asked[v0.asked.length - 1].val.should.equal(1, 'the front given the next value');
		v1.finish('A');
		await tick(30);
		o.p.flips().should.equal(0, 'no change of roles while the back is lost');
		var compiles = v1.compiles.A;
		v1.restore();
		told.should.eql([], 'nor told when it is back');
		// (taken back once the input has rested: forgetting its programs compiles its generic program again, whose first
		// draw would hold the drag's pictures)
		await tick(300);
		v1.forgot.should.equal(0, 'its programs not forgotten during the drag');
		o.p.moving(false);
		(await until(function () { return v1.forgot == 1; }, 3000)).should.be.true('its programs forgotten once the input has rested');
		(await until(function () { return v1.compiles.A == compiles + 1; }, 2000)).should.be.true('A compiled anew in the back');
		v0.lose();
		told.should.eql(['lost'], 'the front\'s context lost: the caller told');
		v0.restore();
		told.should.eql(['lost', 'restored']);
	});

	// A drag back to a tree the back keeps aside is routed to the back alone, the canvas waiting for it (`drawn`); the back's
	// context lost then: the front draws the tree, and the wait is answered by the front's picture, never false (false would
	// leave the mesh on screen until the next edit).
	it('the back\'s context lost while a tree is routed to it: the wait for that tree is answered true by the front', async function () {
		var o = await pairOf();
		var v0 = o.views[0], v1 = o.views[1];
		var frontView = function () { return o.views[o.canvases.indexOf(o.p.front())]; };
		o.p.moving(true);
		o.p.update(plan('X'));
		(await until(function () { return v1.waits.X != null; }, 1000)).should.be.true();
		v1.finish('X');
		(await until(function () { return o.p.flips() == 1; }, 2000)).should.be.true('X on screen');
		o.p.update(plan('Y'));
		(await until(function () { return v0.waits.Y != null; }, 1000)).should.be.true();
		v0.finish('Y');
		(await until(function () { return o.p.flips() == 2; }, 2000)).should.be.true('Y on screen; the second worker keeps X aside');
		frontView().should.equal(v0);
		v1.settledHold = deferred();
		o.p.update(plan('X'));
		o.p.current().should.be.false('X routed to the back');
		var answer = 'pending';
		o.p.drawn().then(function (ok) { answer = ok; });
		await tick(20);
		answer.should.equal('pending');
		v1.lose();
		await until(function () { return answer !== 'pending'; }, 500);
		console.log('      the wait for the routed tree after the back\'s loss: ' + answer + '; the front drew ' + JSON.stringify(v0.asked.slice(-1).map(function (a) { return a.key; })));
		answer.should.equal(true, 'answered by the front\'s picture');
		v0.asked[v0.asked.length - 1].key.should.equal('X', 'the front drew X');
		v1.settledHold.resolve();
		o.p.moving(false);
	});

	// A tree the front cannot draw (here a plan with no tree, which no generic program draws), given while the back's context
	// is lost: the wait for it goes on, never false, and is answered true once the back is back and has drawn it.
	it('a tree the front cannot draw, given while the back\'s context is lost, is waited for and drawn once the back is back', async function () {
		var o = await pairOf();
		var v1 = o.views[1];
		v1.lose();
		var noTree = Object.assign(plan('N'), { code : null });
		o.p.update(noTree);
		var answer = 'pending';
		o.p.drawn().then(function (ok) { answer = ok; });
		await tick(100);
		console.log('      the wait while the back is lost: ' + answer);
		answer.should.equal('pending', 'not answered false while the back is lost');
		v1.restore();
		(await until(function () { return v1.waits.N != null; }, 4000)).should.be.true('compiled by the back once it is back');
		v1.finish('N');
		(await until(function () { return answer !== 'pending'; }, 2000)).should.be.true();
		answer.should.equal(true, 'drawn once the back took over');
		o.p.flips().should.equal(1);
	});

	// A failed compile in the back: the front keeps the generic program, and a wait asked after it ends at once.
	it('a part whose own program did not compile in the back: kept() asked after it answers at once', async function () {
		var o = await pairOf();
		var v1 = o.views[1];
		o.p.moving(true);
		o.p.update(valueOf('A', 0));
		(await until(function () { return v1.waits.A != null; }, 400)).should.be.true('A compiled in the back');
		v1.finish('A', false);
		await tick(30);
		var answer = await Promise.race([o.p.kept(), tick(500).then(function () { return 'no answer'; })]);
		answer.should.equal(false, 'kept() answers false at once');
		o.p.moving(false);
	});

	// The first worker broken while the second starts: the pair is not ready.
	it('with the first worker broken while the second starts, the pair is not ready', async function () {
		var canvases = [canvasOf(), canvasOf()], views = [], second = deferred();
		var p = M.createRayViewPair(canvases, { maxPixelRatio : 1, fov : 35, color : '#000', background : '#fff' }, [{}, {}], function () { var v = viewOf(); if (views.length == 1) v.ready = second.promise; views.push(v); return v; });
		made.push(p);
		await tick(5);
		views[0].breakNow('the worker stopped');
		second.resolve(true);
		(await p.ready).should.be.false('not ready');
	});

	// The second worker broken while it starts: the first draws alone, as where it cannot draw.
	it('with the second worker broken while it starts, the first draws alone and the second canvas is removed', async function () {
		var canvases = [canvasOf(), canvasOf()], views = [], second = deferred();
		var p = M.createRayViewPair(canvases, { maxPixelRatio : 1, fov : 35, color : '#000', background : '#fff' }, [{}, {}], function () { var v = viewOf(); if (views.length == 1) v.ready = second.promise; views.push(v); return v; });
		made.push(p);
		await tick(5);
		views[1].breakNow('the worker stopped');
		second.resolve(false);
		(await p.ready).should.be.true('ready, the first alone');
		canvases[1].removed.should.be.true('the second canvas removed');
		p.front().should.equal(canvases[0]);
	});

	// Where the second worker cannot draw, the first draws alone and the second canvas is removed.
	it('with the second worker unable to draw, the first draws alone and the second canvas is removed', async function () {
		var canvases = [canvasOf(), canvasOf()], n = 0;
		var p = M.createRayViewPair(canvases, { maxPixelRatio : 1, fov : 35, color : '#000', background : '#fff' }, [{}, {}], function () { var v = viewOf(); if (n++ == 1) v.ready = Promise.resolve(false); return v; });
		(await p.ready).should.be.true();
		canvases[1].removed.should.be.true('the second canvas removed');
		canvases[0].removed.should.be.false();
		p.front().should.equal(canvases[0]);
	});
});

// The page's side of a worker's view (packages/draw-three/src/RayViewWorker.ts), over a stand-in worker that records the
// calls posted and answers them when the spec says: what is posted, and in which order.
describe('a worker\'s view on the page: the pictures it asks and their answers (#650 slice 7c)', function () {
	var W;
	before(async function () { W = await import(url.pathToFileURL(path.join(__dirname, '..', 'dist', 'RayViewWorker.js')).href); });
	var workerOf = function () {
		var w = { posted : [], listeners : {} };
		w.postMessage = function (m) { w.posted.push(m); };
		w.addEventListener = function (t, f) { (w.listeners[t] = w.listeners[t] || []).push(f); };
		w.terminate = function () {};
		w.send = function (m) { (w.listeners.message || []).forEach(function (f) { f({ data : m }); }); };
		w.calls = function () { return w.posted.filter(function (m) { return m.t == 'call'; }); };
		return w;
	};

	// A render asked while a picture is in flight waits for its answer; `settled` asked then is for that waiting picture:
	// posted after it, not before (else it answers for the picture before, and a change of roles shows that one).
	it('settled asked while a picture waits behind the one in flight is posted after that picture', async function () {
		var w = workerOf(), canvas = { transferControlToOffscreen : function () { return {}; } };
		var v = W.createWorkerRayView(canvas, { maxPixelRatio : 1, fov : 35, color : '#000', background : '#fff', pixelRatio : 1 }, w);
		w.send({ t : 'ready', vectors : 1024 });
		(await v.ready).should.be.true();
		v.render();
		var first = w.calls().filter(function (m) { return m.m == 'render'; });
		first.length.should.equal(1, 'the first picture asked');
		v.render();
		var answered = false;
		v.settled().then(function () { answered = true; });
		await tick(5);
		var before = w.calls().map(function (m) { return m.m; });
		console.log('      posted before the first picture is answered: ' + JSON.stringify(before));
		before.should.not.containEql('settled', 'settled waits for the picture behind the one in flight');
		w.send({ t : 'reply', id : first[0].id, v : 0 });
		await tick(5);
		var after = w.calls().map(function (m) { return m.m; });
		console.log('      posted once it is answered: ' + JSON.stringify(after));
		after.lastIndexOf('render').should.be.below(after.indexOf('settled'), 'posted after the waiting picture');
		var s = w.calls().filter(function (m) { return m.m == 'settled'; })[0];
		w.send({ t : 'reply', id : s.id, v : 1 });
		await tick(5);
		answered.should.be.true();
		v.dispose();
	});
});
