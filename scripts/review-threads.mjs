// CodeRabbit's review threads that are still open (#296: the owner's request of 2026-12-12).
//
//   node scripts/review-threads.mjs --pr <n> [--json]
//   node scripts/review-threads.mjs --merged-since <YYYY-MM-DD> [--json]
//
// A tool, not a duty (the owner's decision of 2026-12-21): CodeRabbit reviews only the pull requests the owner labels
// `coderabbit` (AGENTS.md, "CodeRabbit on request", 2026-12-17), and nobody is required to run this script on a PR.
// It answers "what has CodeRabbit said that is still open?" when someone wants to know.
//
// `--pr <n>` lists CodeRabbit's unresolved threads on that PR and exits with 1 while any is left. When CodeRabbit has
// not reviewed the PR's head commit yet, it says so and exits with 0: nobody waits for it.
//
// `--merged-since <date>` does the same for every PR labelled `coderabbit` and merged since that date, and lists the
// labelled ones CodeRabbit never reviewed (merged before its review, or skipped), which are reported, not a failure.
// A PR without the label was never meant to be reviewed, so it is left out. It exits with 1 when a labelled merged
// PR still has an unresolved thread, and with 2 when one of them could not be read (named, after the others' report).
//
// It reads GitHub through the `gh` CLI: GraphQL, for the threads' resolved state, which GitHub's REST API does not
// give. Claude Code's cloud sessions have no GraphQL; there `gh` refuses it and names a REST route of its own for review
// threads (`pulls/<n>/ccr/review_threads`), which the script then uses with the REST comments and reviews.
// Known limit: only review threads count. Findings CodeRabbit writes in a review's body instead (outside the diff's
// range, nitpicks) have no thread to resolve, so this script does not see them; read the review itself for those.
// NURBS_GH names another command in place of `gh`; the tests use it to answer from fixtures.
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** CodeRabbit's login, as GraphQL (`coderabbitai`) and REST (`coderabbitai[bot]`) spell it. */
export const isCodeRabbit = login => /^coderabbitai(?:\[bot\])?$/.test(login ?? "");

const gh = args => JSON.parse(execFileSync(process.env.NURBS_GH || "gh", args, { encoding: "utf8", maxBuffer: 1 << 26, stdio: [ "ignore", "pipe", "pipe" ] }));
// every page of a REST list
const all = route => { const out = []; for (let p = 1; ; p++) { const a = gh([ "api", `${route}${route.includes("?") ? "&" : "?"}per_page=100&page=${p}` ]); out.push(...a); if (a.length < 100) return out; } };

/** owner/name of the repository, from GH_REPO or the `origin` remote. */
export function repository() {
    const fromEnv = process.env.GH_REPO;
    const url = fromEnv || execFileSync("git", [ "remote", "get-url", "origin" ], { encoding: "utf8" }).trim();
    const m = /(?:github\.com[/:])?([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url);
    if (m === null) throw new Error(`can't read owner/name from "${url}"`);
    return { owner: m[1], name: m[2] };
}

const QUERY = `query($owner: String!, $name: String!, $n: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $n) {
      number title headRefOid mergedAt
      reviews(first: 100) { pageInfo { hasNextPage } nodes { author { login } commit { oid } } }
      reviewThreads(first: 100) {
        pageInfo { hasNextPage }
        nodes { isResolved isOutdated path line comments(first: 1) { nodes { author { login } url body } } }
      }
    }
  }
}`;

/**
 * One PR's CodeRabbit state: its unresolved threads (path, line, url, first line of the finding), whether CodeRabbit
 * reviewed it at all, and whether it reviewed the head commit.
 */
export function prState(repo, n) {
    let r;
    try { r = gh([ "api", "graphql", "-f", `query=${QUERY}`, "-F", `owner=${repo.owner}`, "-F", `name=${repo.name}`, "-F", `n=${n}` ]); }
    catch (e) {
        if (/GraphQL is not available/.test(String(e.stderr ?? ""))) return prStateRest(repo, n);
        throw e;
    }
    const pr = r?.data?.repository?.pullRequest;
    if (pr == null) throw new Error(`PR #${n}: GitHub answered no pull request${r?.errors ? `: ${JSON.stringify(r.errors)}` : ""}`);
    // 100 threads is far above any PR so far; past it the count would be short, so refuse rather than undercount
    if (pr.reviewThreads.pageInfo.hasNextPage) throw new Error(`PR #${n} has more than 100 review threads: not counted`);
    if (pr.reviews.pageInfo?.hasNextPage) throw new Error(`PR #${n} has more than 100 reviews: not read`);
    const reviews = pr.reviews.nodes.filter(v => isCodeRabbit(v.author?.login));
    const open = pr.reviewThreads.nodes
        .filter(t => !t.isResolved && isCodeRabbit(t.comments.nodes[0]?.author?.login))
        .map(t => {
            const c = t.comments.nodes[0];
            return { path: t.path, line: t.line, outdated: t.isOutdated, url: c.url, finding: headline(c.body) };
        });
    return {
        number: pr.number, title: pr.title, mergedAt: pr.mergedAt, open,
        reviewed: reviews.length > 0,
        reviewedHead: reviews.some(v => v.commit?.oid === pr.headRefOid),
    };
}

// the same from REST, where `gh` offers the cloud sessions' route for review threads in place of GraphQL
function prStateRest(repo, n) {
    const base = `repos/${repo.owner}/${repo.name}/pulls/${n}`;
    const pr = gh([ "api", base ]);
    const byId = new Map(all(`${base}/comments`).map(c => [ c.id, c ]));
    const reviews = all(`${base}/reviews`).filter(v => isCodeRabbit(v.user?.login));
    const open = gh([ "api", `${base}/ccr/review_threads` ])
        .map(t => {
            const c = byId.get(t.comment_ids?.[0]);
            // a thread whose first comment can't be found can't be attributed: refuse rather than drop it unseen
            if (c === undefined) throw new Error(`PR #${n}: the first comment of the thread on ${t.path}:${t.line} is not among the PR's comments`);
            return { t, c };
        })
        .filter(({ t, c }) => t.resolved !== true && isCodeRabbit(c.user?.login))
        .map(({ t, c }) => ({ path: t.path, line: t.line, outdated: t.outdated === true, url: c.html_url, finding: headline(c.body) }));
    return {
        number: pr.number, title: pr.title, mergedAt: pr.merged_at, open,
        reviewed: reviews.length > 0,
        reviewedHead: reviews.some(v => v.commit_id === pr.head.sha),
    };
}

// the finding's title: CodeRabbit writes it in bold on a line of its own, below a line of badges in bold pieces
function headline(body) {
    const lines = (body ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, "").split("\n").map(s => s.trim());
    const title = lines.map(s => /^\*\*([^*]+)\*\*$/.exec(s)).find(m => m !== null);
    return title ? title[1].trim() : lines.find(s => s.length > 0) ?? "";
}

/** The label that asks CodeRabbit for a review (AGENTS.md, "CodeRabbit on request"). */
export const REVIEW_LABEL = "coderabbit";

/** PRs labelled `coderabbit` and merged on or after `since` (YYYY-MM-DD), newest first. */
export function mergedSince(repo, since) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error(`--merged-since takes a date as YYYY-MM-DD, not "${since}"`);
    const out = [];
    for (let page = 1; ; page++) {
        const prs = gh([ "api", `repos/${repo.owner}/${repo.name}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}` ]);
        for (const p of prs) {
            // an unlabelled PR was never meant to be reviewed: not reported as unreviewed (the owner, 2026-12-21)
            const labelled = (p.labels ?? []).some(l => l.name === REVIEW_LABEL);
            if (labelled && p.merged_at !== null && p.merged_at.slice(0, 10) >= since) out.push(p.number);
        }
        // sorted by update: once a whole page was last updated before `since`, no later page holds a PR merged after it
        if (prs.length < 100 || prs.every(p => p.updated_at.slice(0, 10) < since)) break;
    }
    return out.sort((a, b) => b - a);
}

function main(argv) {
    const json = argv.includes("--json");
    const value = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
    const pr = value("--pr"), since = value("--merged-since");
    if ((pr === undefined) === (since === undefined)) {
        console.error("usage: node scripts/review-threads.mjs --pr <n> | --merged-since <YYYY-MM-DD> [--json]");
        return 2;
    }
    const repo = repository();
    if (pr !== undefined) {
        if (!/^\d+$/.test(pr)) { console.error(`--pr takes a number, not "${pr}"`); return 2; }
        const s = prState(repo, Number(pr));
        if (json) console.log(JSON.stringify(s, null, 2));
        else {
            for (const t of s.open) console.log(`  ${t.path}:${t.line ?? "?"}${t.outdated ? " (outdated)" : ""}  ${t.finding}\n    ${t.url}`);
            if (!s.reviewed) console.log(`#${s.number}: CodeRabbit has not reviewed it yet; not waiting for it`);
            else if (!s.reviewedHead) console.log(`#${s.number}: CodeRabbit has not reviewed the head commit yet; not waiting for that review (the threads of its earlier ones still count)`);
            console.log(s.open.length === 0 ? `#${s.number}: no unresolved CodeRabbit thread`
                : `#${s.number}: ${s.open.length} unresolved CodeRabbit thread(s)`);
        }
        return s.open.length === 0 ? 0 : 1;
    }
    // one PR that can't be read doesn't hide the others: each is read on its own, and the run fails at the end,
    // naming the PRs it could not read, after reporting what it found (CodeRabbit on #366)
    const states = [], unread = [];
    for (const n of mergedSince(repo, since)) {
        try { states.push(prState(repo, n)); }
        catch (e) { unread.push({ number: n, error: e.message }); }
    }
    const withOpen = states.filter(s => s.open.length > 0), unreviewed = states.filter(s => !s.reviewed);
    if (json) console.log(JSON.stringify({ since, merged: states.length + unread.length, withOpen, unreviewed: unreviewed.map(s => s.number), unread }, null, 2));
    else {
        for (const s of withOpen) {
            console.log(`#${s.number} ${s.title}: ${s.open.length} unresolved`);
            for (const t of s.open) console.log(`  ${t.path}:${t.line ?? "?"}  ${t.finding}\n    ${t.url}`);
        }
        for (const u of unread) console.error(`review-threads: not read: ${u.error}`);
        console.log(`${states.length + unread.length} PR(s) labelled ${REVIEW_LABEL} merged since ${since}; ${withOpen.reduce((a, s) => a + s.open.length, 0)} unresolved CodeRabbit thread(s) in ${withOpen.length}; unreviewed by CodeRabbit: ${unreviewed.length === 0 ? "none" : unreviewed.map(s => `#${s.number}`).join(", ")}`);
    }
    return unread.length > 0 ? 2 : withOpen.length === 0 ? 0 : 1;
}

// run when started as a script: compare paths, not a URL (where a space is %20) with a path (CodeRabbit on #366)
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    try { process.exitCode = main(process.argv.slice(2)); }
    catch (e) { console.error(`review-threads: ${e.message}`); process.exitCode = 2; }
}
