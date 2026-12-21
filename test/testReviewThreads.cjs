var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');

// scripts/review-threads.mjs (#296) against a stand-in for `gh` that answers from fixtures written here: the script's
// real output and exit codes for a PR with open threads, one cleared, one CodeRabbit has not reviewed, and the
// pass over the labelled merged PRs.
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
			"if (a[1] === 'graphql' && fs.existsSync(path.join(d, 'rest'))) { process.stderr.write('gh: GitHub GraphQL is not available from Claude Code sessions; use the REST API (HTTP 403)\\n'); process.exit(1); }\n" +
			"var m = /^repos\\/smor\\/nurbs-ts\\/pulls\\/(\\d+)(\\/[\\w\\/]+)?(?:\\?.*?page=(\\d+))?$/.exec(a[1] || '');\n" +
			"if (m) { var f = 'rest' + m[1] + (m[2] || '').replace(/\\//g, '_') + (m[3] && m[3] !== '1' ? '_p' + m[3] : '') + '.json'; process.stdout.write(fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f)) : '[]'); process.exit(0); }\n" +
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
		r.stdout.should.match(/#10: CodeRabbit has not reviewed the head commit yet; not waiting for that review/);
	});

	it('reads the same through REST where gh refuses GraphQL, as in a cloud session, comments past the first page included', function(){
		write('rest', true);
		var c = function(id, login, title){ return { id : id, user : { login : login }, html_url : 'https://github.com/smor/nurbs-ts/pull/12#discussion_r' + id,
			body : '**<img alt=""> Minor** · **Quick win**\n\n**' + title + '**\n\nDetails.' }; };
		write('rest12.json', { number : 12, title : 'PR 12', merged_at : null, head : { sha : 'head12' } });
		var page1 = []; for (var i = 1; i <= 100; i++) page1.push(c(i, 'smor', 'filler'));
		write('rest12_comments.json', page1);
		write('rest12_comments_p2.json', [ c(101, 'coderabbitai[bot]', 'Reject quoted audit text.'), c(102, 'coderabbitai[bot]', 'Already fixed.') ]);
		write('rest12_reviews.json', [ { user : { login : 'coderabbitai[bot]' }, commit_id : 'older' } ]);
		write('rest12_ccr_review_threads.json', [
			{ resolved : false, outdated : false, path : 'scripts/check-ratchets.mjs', line : 123, comment_ids : [ 101 ] },
			{ resolved : true, outdated : false, path : 'scripts/a.mjs', line : 5, comment_ids : [ 102 ] },
			{ resolved : false, outdated : false, path : 'scripts/b.mjs', line : 9, comment_ids : [ 7 ] } ]);
		var r = run([ '--pr', '12' ]);
		r.status.should.equal(1, r.stderr);
		r.stdout.should.match(/scripts\/check-ratchets\.mjs:123 {2}Reject quoted audit text\.\n {4}https:\/\/github\.com\/smor\/nurbs-ts\/pull\/12#discussion_r101/);
		r.stdout.should.not.match(/Already fixed|filler/);
		r.stdout.should.match(/#12: CodeRabbit has not reviewed the head commit yet/);
		r.stdout.should.match(/#12: 1 unresolved CodeRabbit thread\(s\)/);
		write('rest12_reviews.json', [ { user : { login : 'coderabbitai[bot]' }, commit_id : 'head12' } ]);
		write('rest12_ccr_review_threads.json', [ { resolved : true, path : 'scripts/check-ratchets.mjs', line : 123, comment_ids : [ 101 ] } ]);
		r = run([ '--pr', '12' ]);
		r.status.should.equal(0, r.stderr);
		r.stdout.should.equal('#12: no unresolved CodeRabbit thread\n');
		// a thread whose first comment is not among the PR's comments is refused, not dropped
		write('rest12_ccr_review_threads.json', [ { resolved : false, path : 'x.mjs', line : 1, comment_ids : [ 999 ] } ]);
		r = run([ '--pr', '12' ]);
		r.status.should.equal(2);
		r.stderr.should.match(/the first comment of the thread on x\.mjs:1 is not among the PR's comments/);
	});

	it('runs from a checkout whose path holds a space, and still fails on an earlier review\'s open thread while the head is not reviewed', function(){
		var spaced = path.join(dir, 'a b');
		fs.mkdirSync(spaced);
		var copy = path.join(spaced, 'review-threads.mjs');
		fs.copyFileSync(script, copy);
		pr(13, { reviews : [ rabbit('older') ], threads : [ thread('coderabbitai', false, 'Still open from the first review.', 'x.mjs', 3) ] });
		var r = child.spawnSync(process.execPath, [ copy, '--pr', '13' ], { cwd : dir, encoding : 'utf8', env : env() });
		r.status.should.equal(1, r.stderr);
		r.stdout.should.match(/x\.mjs:3 {2}Still open from the first review\./);
		r.stdout.should.match(/not waiting for that review \(the threads of its earlier ones still count\)/);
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
		var p = function(n, merged, updated){ return { number : n, merged_at : merged, updated_at : updated, labels : [ { name : 'coderabbit' } ] }; };
		write('pulls1.json', [ p(30, '2026-12-13T10:00:00Z', '2026-12-13T10:00:00Z'), p(29, null, '2026-12-12T09:00:00Z'),
			p(28, '2026-12-12T08:00:00Z', '2026-12-12T08:00:00Z'), p(20, '2026-12-01T08:00:00Z', '2026-12-01T08:00:00Z') ]);
		pr(30, { mergedAt : '2026-12-13T10:00:00Z', reviews : [ rabbit('head30') ], threads : [ thread('coderabbitai', false, 'Sparse accessor.', 'src/scene/Scene.ts', 680) ] });
		pr(28, { mergedAt : '2026-12-12T08:00:00Z', reviews : [], threads : [] });
		var r = run([ '--merged-since', '2026-12-12' ]);
		r.status.should.equal(1, r.stderr);
		r.stdout.should.match(/#30 PR 30: 1 unresolved\n {2}src\/scene\/Scene\.ts:680 {2}Sparse accessor\./);
		r.stdout.should.match(/2 PR\(s\) labelled coderabbit merged since 2026-12-12; 1 unresolved CodeRabbit thread\(s\) in 1; unreviewed by CodeRabbit: #28/);
		r.stdout.should.not.match(/#29|#20/);
		pr(30, { mergedAt : '2026-12-13T10:00:00Z', reviews : [ rabbit('head30') ], threads : [ thread('coderabbitai', true, 'Sparse accessor.') ] });
		r = run([ '--merged-since', '2026-12-12', '--json' ]);
		r.status.should.equal(0, r.stderr);
		JSON.parse(r.stdout).should.eql({ since : '2026-12-12', merged : 2, withOpen : [], unreviewed : [ 28 ], unread : [] });
		// a PR that can't be read fails the run, named, without hiding what the others hold
		pr(30, { mergedAt : '2026-12-13T10:00:00Z', reviews : [ rabbit('head30') ], threads : [ thread('coderabbitai', false, 'Sparse accessor.', 'src/scene/Scene.ts', 680) ] });
		pr(28, { mergedAt : '2026-12-12T08:00:00Z', more : true });
		r = run([ '--merged-since', '2026-12-12' ]);
		r.status.should.equal(2);
		r.stdout.should.match(/#30 PR 30: 1 unresolved/);
		r.stderr.should.match(/not read: PR #28 has more than 100 review threads/);
	});

	it('--merged-since leaves out a merged PR without the coderabbit label, and still reports a labelled one CodeRabbit never reviewed', function(){
		var p = function(n, labels){ return { number : n, merged_at : '2026-12-20T10:00:00Z', updated_at : '2026-12-20T10:00:00Z',
			labels : labels.map(function(name){ return { name : name }; }) }; };
		write('pulls1.json', [ p(42, [ 'quality' ]), p(41, [ 'quality', 'coderabbit' ]), p(40, []) ]);
		// none of the three was reviewed; only #41 asked for a review
		pr(42, { mergedAt : '2026-12-20T10:00:00Z', reviews : [], threads : [] });
		pr(41, { mergedAt : '2026-12-20T10:00:00Z', reviews : [], threads : [] });
		pr(40, { mergedAt : '2026-12-20T10:00:00Z', reviews : [], threads : [] });
		var r = run([ '--merged-since', '2026-12-20' ]);
		r.status.should.equal(0, r.stderr);
		r.stdout.should.equal('1 PR(s) labelled coderabbit merged since 2026-12-20; 0 unresolved CodeRabbit thread(s) in 0; unreviewed by CodeRabbit: #41\n');
		r = run([ '--merged-since', '2026-12-20', '--json' ]);
		r.status.should.equal(0, r.stderr);
		JSON.parse(r.stdout).should.eql({ since : '2026-12-20', merged : 1, withOpen : [], unreviewed : [ 41 ], unread : [] });
		// the unlabelled PRs are not even read
		var calls = fs.readFileSync(path.join(dir, 'calls.log'), 'utf8');
		calls.should.match(/n=41/);
		calls.should.not.match(/n=4[02]\b/);
	});

	it('--merged-since does not read a PR with a look-alike label or no labels field, and still fails on a labelled PR\'s open thread', function(){
		var p = function(n, labels){ return { number : n, merged_at : '2026-12-20T10:00:00Z', updated_at : '2026-12-20T10:00:00Z',
			labels : labels.map(function(l){ return { name : l }; }) }; };
		// #41 has the label among others; #42 has none, #43 a look-alike, #44 no labels field: none of those three is read
		write('pulls1.json', [ p(44, []), p(43, [ 'coderabbit-later', 'quality' ]), p(42, []), p(41, [ 'perf', 'coderabbit' ]) ]);
		// no fixture for #42-#44: reading one would fail the run as unread
		write('pr41.json', { data : { repository : { pullRequest : { number : 41, title : 'PR 41', headRefOid : 'head41',
			mergedAt : '2026-12-20T10:00:00Z', reviews : { nodes : [ rabbit('head41') ] },
			reviewThreads : { pageInfo : { hasNextPage : false }, nodes : [ thread('coderabbitai', false, 'Name the tolerance.', 'src/core/Tol.ts', 7) ] } } } } });
		var pulls = JSON.parse(fs.readFileSync(path.join(dir, 'pulls1.json'), 'utf8'));
		delete pulls[0].labels;
		write('pulls1.json', pulls);
		var r = run([ '--merged-since', '2026-12-20', '--json' ]);
		r.status.should.equal(1, r.stderr);
		var j = JSON.parse(r.stdout);
		j.merged.should.equal(1);
		j.withOpen.map(function(s){ return s.number; }).should.eql([ 41 ]);
		j.unread.should.eql([]);
		var calls = fs.readFileSync(path.join(dir, 'calls.log'), 'utf8');
		calls.should.match(/n=41/);
		calls.should.not.match(/n=4[234]/);
	});
});
