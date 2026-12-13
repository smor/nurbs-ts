var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');

// scripts/review-threads.mjs (#296) against a stand-in for `gh` that answers from fixtures written here: the script's
// real output and exit codes for a PR with open threads, one cleared, one CodeRabbit has not reviewed, and the
// nightly pass over merged PRs.
describe('review-threads lists the CodeRabbit threads still open', function(){
	var script = path.join(__dirname, '..', 'scripts', 'review-threads.mjs');
	var dir, stub;
	var env = function(){
		var e = Object.fromEntries(Object.entries(process.env).filter(function(v){ return !/^GIT_/.test(v[0]); }));
		e.NURBS_GH = stub; e.GH_REPO = 'smor/nurbs-ts'; e.FIXTURES = dir;
		return e;
	};
	var run = function(args){ return child.spawnSync(process.execPath, [ script ].concat(args), { cwd : dir, encoding : 'utf8', env : env() }); };
	var thread = function(login, resolved, title, file, line){
		return { isResolved : resolved, isOutdated : false, path : file || 'scripts/x.mjs', line : line || 12,
			comments : { nodes : [ { author : { login : login }, url : 'https://github.com/smor/nurbs-ts/pull/1#discussion_r' + line,
				body : '<!-- x -->\n**<picture><img alt=""></picture> Minor** · **Functional Correctness** · **Quick win**\n\n**' + title + '**\n\nDetails.' } ] } };
	};
	var pr = function(n, o){
		write('pr' + n + '.json', { data : { repository : { pullRequest : {
			number : n, title : 'PR ' + n, headRefOid : 'head' + n, mergedAt : o.mergedAt || null,
			reviews : { nodes : o.reviews || [] },
			reviewThreads : { pageInfo : { hasNextPage : !!o.more }, nodes : o.threads || [] } } } } });
	};
	var write = function(name, value){ fs.writeFileSync(path.join(dir, name), JSON.stringify(value)); };
	var rabbit = function(oid){ return { author : { login : 'coderabbitai' }, commit : { oid : oid } }; };

	beforeEach(function(){
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-review-'));
		stub = path.join(dir, 'gh');
		// answers `gh api graphql … -F n=<n>` with pr<n>.json, and `gh api repos/…/pulls?…&page=<p>` with pulls<p>.json
		fs.writeFileSync(stub, '#!' + process.execPath + '\n' +
			"var fs = require('fs'), path = require('path'), a = process.argv.slice(2), d = process.env.FIXTURES;\n" +
			"fs.appendFileSync(path.join(d, 'calls.log'), a.join(' ').replace(/\\n/g, ' ') + '\\n');\n" +
			"if (a[1] === 'graphql') { var n = a.find(function(x){ return /^n=/.test(x); }).slice(2); process.stdout.write(fs.readFileSync(path.join(d, 'pr' + n + '.json'))); }\n" +
			"else { var p = /[?&]page=(\\d+)/.exec(a[1])[1]; process.stdout.write(fs.readFileSync(path.join(d, 'pulls' + p + '.json'))); }\n");
		fs.chmodSync(stub, 0o755);
	});
	afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

	it('--pr fails while a CodeRabbit thread is unresolved, naming each one, and ignores resolved threads and other reviewers', function(){
		pr(7, { reviews : [ rabbit('head7') ], threads : [
			thread('coderabbitai', false, 'Reject quoted audit text.', 'scripts/check-ratchets.mjs', 123),
			thread('coderabbitai', true, 'Already fixed.', 'scripts/a.mjs', 5),
			thread('smor', false, 'A question from the owner.', 'scripts/b.mjs', 9),
			thread('coderabbitai', false, 'Keep the first view readable.', 'src/scene/Scene.ts', 706) ] });
		var r = run([ '--pr', '7' ]);
		r.status.should.equal(1, r.stderr);
		r.stdout.should.match(/scripts\/check-ratchets\.mjs:123 {2}Reject quoted audit text\./);
		r.stdout.should.match(/src\/scene\/Scene\.ts:706 {2}Keep the first view readable\./);
		r.stdout.should.not.match(/Already fixed|question from the owner|Minor/);
		r.stdout.should.match(/#7: 2 unresolved CodeRabbit thread\(s\)/);
		var j = JSON.parse(run([ '--pr', '7', '--json' ]).stdout);
		j.open.map(function(t){ return t.line; }).should.eql([ 123, 706 ]);
		j.reviewedHead.should.be.true();
		fs.readFileSync(path.join(dir, 'calls.log'), 'utf8').should.match(/-F owner=smor -F name=nurbs-ts -F n=7/);
	});

	it('--pr passes once every thread is resolved, and does not wait for a review that has not come', function(){
		pr(8, { reviews : [ rabbit('head8') ], threads : [ thread('coderabbitai', true, 'Fixed.') ] });
		var r = run([ '--pr', '8' ]);
		r.status.should.equal(0, r.stderr);
		r.stdout.should.match(/#8: no unresolved CodeRabbit thread/);
		r.stdout.should.not.match(/not reviewed/);
		pr(9, { reviews : [], threads : [] });
		r = run([ '--pr', '9' ]);
		r.status.should.equal(0, r.stderr);
		r.stdout.should.match(/#9: CodeRabbit has not reviewed it yet; not waiting for it/);
		pr(10, { reviews : [ rabbit('older') ], threads : [] });
		r = run([ '--pr', '10' ]);
		r.status.should.equal(0, r.stderr);
		r.stdout.should.match(/#10: CodeRabbit has not reviewed the head commit yet; not waiting for it/);
	});

	it('refuses to count a PR with more threads than one page holds, and bad arguments', function(){
		pr(11, { more : true, threads : [] });
		var r = run([ '--pr', '11' ]);
		r.status.should.equal(2);
		r.stderr.should.match(/more than 100 review threads: not counted/);
		run([]).status.should.equal(2);
		run([ '--pr', '7', '--merged-since', '2026-12-01' ]).status.should.equal(2);
		run([ '--pr', 'x' ]).status.should.equal(2);
		run([ '--merged-since', '12/01/2026' ]).stderr.should.match(/YYYY-MM-DD/);
	});

	it('--merged-since lists the merged PRs with open threads and those CodeRabbit never reviewed, and fails only on open threads', function(){
		var p = function(n, merged, updated){ return { number : n, merged_at : merged, updated_at : updated }; };
		write('pulls1.json', [ p(30, '2026-12-13T10:00:00Z', '2026-12-13T10:00:00Z'), p(29, null, '2026-12-12T09:00:00Z'),
			p(28, '2026-12-12T08:00:00Z', '2026-12-12T08:00:00Z'), p(20, '2026-12-01T08:00:00Z', '2026-12-01T08:00:00Z') ]);
		pr(30, { mergedAt : '2026-12-13T10:00:00Z', reviews : [ rabbit('head30') ], threads : [ thread('coderabbitai', false, 'Sparse accessor.', 'src/scene/Scene.ts', 680) ] });
		pr(28, { mergedAt : '2026-12-12T08:00:00Z', reviews : [], threads : [] });
		var r = run([ '--merged-since', '2026-12-12' ]);
		r.status.should.equal(1, r.stderr);
		r.stdout.should.match(/#30 PR 30: 1 unresolved\n {2}src\/scene\/Scene\.ts:680 {2}Sparse accessor\./);
		r.stdout.should.match(/2 PR\(s\) merged since 2026-12-12; 1 unresolved CodeRabbit thread\(s\) in 1; unreviewed by CodeRabbit: #28/);
		r.stdout.should.not.match(/#29|#20/);
		pr(30, { mergedAt : '2026-12-13T10:00:00Z', reviews : [ rabbit('head30') ], threads : [ thread('coderabbitai', true, 'Sparse accessor.') ] });
		r = run([ '--merged-since', '2026-12-12', '--json' ]);
		r.status.should.equal(0, r.stderr);
		JSON.parse(r.stdout).should.eql({ since : '2026-12-12', merged : 2, withOpen : [], unreviewed : [ 28 ] });
	});
});
