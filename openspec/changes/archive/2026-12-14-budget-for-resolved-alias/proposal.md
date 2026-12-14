# Proposal

## Why

The owner's policy routes to local aliases such as `latest/opus` and `latest/gpt-sol`, registered by pi-cliproxyapi as a transport-less Pi provider `latest`. The weekly budget check currently asks the quota source about the primary's literal provider, `latest`, which no quota mapping covers. The check therefore never sees real usage, and an over-budget primary is never replaced by its substitute.

## What Changes

- Before the weekly-budget check, the router asks pi-cliproxyapi (shared event bus channel `pi-cliproxyapi:resolve-alias`, added by the pi-cliproxyapi change `expose-alias-resolution`) which concrete `provider/id` the primary alias currently stands for, and reads the budget, and durable provider mode, for that concrete provider and model.
- A primary that is not an alias (query answers `null`) is checked exactly as today.
- A primary that does not resolve and whose provider is not a configured quota provider fails the decision with `quota-state`, the same as other unavailable quota state; no silent primary selection.
- The selected target stays the configured alias (pi-cliproxyapi pins it to the concrete model on selection). The report's budget reason names the concrete provider, and `route_task` discloses the resolved primary.
- Without a configured quota source nothing is resolved or queried.

## Capabilities

### New Capabilities

### Modified Capabilities
- `task-decision`: adds a requirement that the weekly budget is evaluated for the concrete model behind an alias primary.
- `route-entry-points`: `route_task` and the report disclose the resolved primary used for the budget.

## Impact

- `src/decision.ts` (resolve the primary before `readBudget`; new `resolvedPrimary` field), `src/budget-reader.ts` / `src/apply.ts` / `index.ts` (inject an alias resolver built on `pi.events`), `src/display.ts` (budget suffix provider).
- Tests: decision with a fake resolver, `tests/budget-routing.test.mjs`, `tests/auto-quota-lock.test.mjs`, report tests.
- Docs: `docs/quota.md`, README note on `latest/*` targets.
- **Dependency**: requires a pi-cliproxyapi release containing `expose-alias-resolution`; with an older pi-cliproxyapi an alias primary whose literal provider is unmapped fails with `quota-state` while a quota source is configured.
- Independent of `effort-follows-classifier-choice`.
