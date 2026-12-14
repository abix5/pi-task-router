# Tasks

## 1. Requested level follows the classifier's choice

- [x] 1.1 In `src/decision.ts`, make `requestedEffort` return the validated chosen label for both evidence kinds and drop the weighted score; remove `score` from the `Verdict` type and from the returned decision. Verify: `tests/effort.test.ts` rewritten so xhigh 0.50 / high 0.49 / medium 0.01 with choice `xhigh` requests `xhigh`, the former boundary distributions all request the chosen label, choice-only `high` requests `high`, and an unknown label still fails `invalid-result`; `npm test` passes.
- [x] 1.2 In `src/config.ts`, make `effort.thresholds` optional, unvalidated and dropped from the parsed scale (`effort` becomes `{levels}`); keep all `effort.levels` validation. Verify: `tests/config.test.ts` drops the threshold rejection cases and adds cases where a config with valid thresholds, malformed thresholds, and no thresholds all load to the same `effort`; `npm run typecheck` passes.

## 2. Report and documentation

- [x] 2.1 In `src/display.ts`, render the effort line as percentages plus `→ <chosen label>` without ` · score …`; choice-only keeps its explicit label. Verify: `tests/report.test.mjs` and its snapshot updated; a case with medium 1% / high 49% / xhigh 50% choosing xhigh shows `→ xhigh` and no `score`; `npm test` passes.
- [x] 2.2 Remove `thresholds` from `examples/task-router.json`; update `README.md` (example card), `docs/configuration.md` (effort section: choice decides, `thresholds` deprecated and ignored), `docs/quota.md` and `docs/behaviour.md` (no `score` in `route_task`); add a CHANGELOG entry marking the `score` removal as breaking. Verify: `grep -rn "threshold\|score" README.md docs examples` shows only the deprecation note and class/quota-unrelated mentions; `tests/example-startup.test.mjs` and `tests/packaged.test.mjs` pass.

## 3. Full check

- [x] 3.1 Run `npm run typecheck && npm test` in the worktree. Verify: both exit 0, and the owner's live `~/.pi/agent/task-router.json` (which still contains `thresholds`) parses with the new `src/config.ts` (one-off script, no file changes).
