# Frozen copies of the editor's samples

These documents are copies, byte for byte, of the editor's samples as they were on 2026-12-19 (#623). The tests read
these copies, never `editor/samples/`: the gallery is for people and may change freely, while a fixture moves only on
purpose, with its baselines regenerated and the reason given in the commit (`test/README.md`, "Fixtures").

`ceramics/italy-by-period.graph.json` comes from AIPPD, the Ancient Italy Pottery Profiles Dataset, v0.1, by Lorenzo
Cardarelli (doi:10.5281/zenodo.24249544), under the Apache License 2.0 (`ceramics/AIPPD-LICENSE`). Its sources and the
changes made to them are described beside it, in `ceramics/README.md`, a copy of the gallery's.

`batten-bracket.graph.json` is a copy of the batten bracket sample (#281, PR #285), added when main was merged into
that branch on 2026-12-19: its specs (`test/testBattenBracket*.cjs`, `test/support/battenBracket.cjs`) read this copy.

`rays/support-tv-vivatech.graph.json` is a copy of the TV support sample as it was on 2026-12-23, read only by the
generic ray program's specs of #650 slice 7c (`test/testRayPlans.cjs`, `test/testRayDraw.cjs`). It sits in a folder of
its own so that the specs and baselines that read every document of this folder (wires, engine meshes, B-rep round
trips) do not take it in.
