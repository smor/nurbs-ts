🔍 **[Check page: <short, clear title>](<the check page's link>)**

<!-- Keep this line first (the owner's decision, 2026-12-14): the owner reads on a phone, and GitHub folds a long
     description, so the link to the check page must be visible without unfolding. Use 🔍, not ✅. -->

## What and why

<!-- One purpose per pull request. What changes, and why. -->

## Check

<!-- For the owner, who judges the behaviour (docs/check-pages.md):
     - the link to this PR's check page, built by `npm run check-page` on the PR's commit;
     - how to try it: what to open, what to do, what to see, in one command when it must run locally;
     - what was not checked.
     A change with nothing visible says so, and its page shows the same numbers before and after. -->

## Method

<!-- How it works, with a reference (author, title, venue, year) when the method comes from the literature. -->

## Checklist

- [ ] `npm run gate:fast` passes locally (`npm run gate:full` runs every night)
- [ ] New behaviour has a test that checks a geometric property numerically
- [ ] Solids this change can produce are checked for manifoldness, with no welding to hide gaps
- [ ] No gate was loosened: strict flags, lint warning cap, coverage thresholds, layer table
- [ ] Public API has TSDoc; `docs/` updated if behaviour, limits or layering changed
- [ ] No new runtime dependency, or the reason is given above
- [ ] `npm run review-threads -- --pr <n>` passes: every CodeRabbit finding fixed, answered or filed, and its thread resolved

## Known limits

<!-- What this does not handle yet. -->
