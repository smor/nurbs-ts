---
phase: 01-engine-package
plan: 10
status: complete-waiting-external
requirements-completed: []
---

# 01-10 SUMMARY: the request to smor/507

**Task 1, the owner's decision (2026-12-01, #193 issuecomment-7315420039):** `after-merge`, with changes.
* **Label:** no label from the agent. The owner adds `request` in smor/507 before opening.
* **Acceptance:** a sentinel probe on 507's linked local build, not a pinned commit.
* **Scope:** not narrow. What 507's kernel route reads today is a prerequisite: smor/nurbs-ts#227 ("The engine
  carries what 507's kernel route reads"), opened in milestone 1 and linked from #193:
  * the full verdict;
  * a certify flag;
  * makeable with wall data;
  * STEP;
  * the print mesh as arrays.

  All are additive optional fields on protocol 1.
* **Opening condition:** the request opens once #221 and #227 are merged.

**Task 2:**
* The request text is saved as `01-507-REQUEST.md`. "Wanted" 3 lists the prerequisites, and the probe compares every
  field the route reads today.
* #193 has the decision comment.
* Nothing was opened or labelled in smor/507.

**Phase goal status:**
* Roadmap criteria 1 to 4 are met by PR #221.
* Criterion 5 and **ENG-09 stay open.** They wait on #227, the request to 507, and 507's probe passing on the build
  507 uses.
* The phase goal is not counted as fully achieved before that.
