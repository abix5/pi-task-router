# Proposal

## Why

The requested effort level is currently derived from the classifier's effort probabilities: their index-weighted sum is compared with `effort.thresholds` (default 0.5 / 1.5). This overrides the classifier's own answer. A classifier that answers `xhigh` with xhigh 0.50 / high 0.49 / medium 0.01 yields a score of 1.49 < 1.5 and the router requests `high`. The owner wants the classifier's choice to decide; probabilities are evidence for the report only.

## What Changes

- The requested level SHALL always be the effort label the classifier chose, with or without probabilities. Probabilities are no longer used for selection.
- The weighted score is no longer computed, reported or returned. The report shows effort percentages and the chosen label only (no `score … →` fragment). **BREAKING** for `route_task` consumers reading `score`: the field is removed from the decision.
- `effort.thresholds` becomes a deprecated, optional key: accepted in existing configs, ignored, and not validated. The shipped example and documentation drop it. Configs without it load.
- The nearest-supported-level clamp, the floor and the requested → effective disclosure are unchanged.

## Capabilities

### New Capabilities

### Modified Capabilities
- `task-decision`: "Effort score, floor and visible clamp" becomes choice-driven; "Generic paired policy and bounded disclosure" no longer rejects invalid effort thresholds.
- `route-entry-points`: "Visible classifier report" no longer shows a derived score.

## Impact

- `src/decision.ts` (`requestedEffort`, `Verdict.score`), `src/config.ts` (effort scale parsing), `src/display.ts` (effort line).
- Tests: `tests/effort.test.ts`, `tests/config.test.ts`, `tests/report.test.mjs` (+ snapshot), any test asserting `score`.
- Docs: `README.md` example card, `docs/configuration.md`, `docs/quota.md`, `docs/behaviour.md`; `examples/task-router.json`.
- The owner's live `~/.pi/agent/task-router.json` keeps working unchanged (its `thresholds` becomes inert).
- Independent of the `budget-for-resolved-alias` change; can be delivered first.
