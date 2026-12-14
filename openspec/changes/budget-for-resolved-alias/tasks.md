# Tasks

## 1. Resolve the primary before the budget check

- [x] 1.1 Resolve inside the injected budget reader (`src/budget-reader.ts`, no new `decide()`/`route.ts` parameter): when a quota source is configured and the primary is eligible, resolve it, call `readBudget` with the concrete `provider/id` when resolved, fail `quota-state` when the (resolved) provider is not in `quota.source.providers`, and add `resolvedPrimary` to the decision when a resolution happened. Verify: new cases in `tests/budget-routing.test.mjs` (or a new `tests/alias-budget.test.mjs`) with a fake resolver cover over-budget alias → substitute with `weekly-budget`, within budget → alias selected, unresolved → `quota-state`, concrete primary unchanged, resolver throwing → treated as `null`, and no resolver call without a quota source; `npm test` passes.
- [x] 1.2 Build the `pi.events` resolver (`busResolver`, bound once via `useAliasBus(pi.events)` in `index.ts`, used by every budget reader including `src/apply.ts`) (emit `pi-cliproxyapi:resolve-alias` with a `respond` that records the first answer; validate `{provider,id}` strings; otherwise `null`) and pass it to the decision. Verify: a unit test emits through a real `createEventBus()` with a fake listener and gets the concrete pair, and with no listener gets `null`; `npm run typecheck` passes.

## 2. Disclosure and docs

- [x] 2.1 In `src/display.ts`, take the budget-suffix provider from `resolvedPrimary` when present; include `resolvedPrimary` in the `route_task` result. Verify: `tests/report.test.mjs` case for an over-budget `latest/opus` shows `anthropic over daily budget`; `tests/report-surfaces.test.mjs` sees `resolvedPrimary`; `npm test` passes.
- [x] 2.2 Document alias primaries, the `quota-state` failure and the minimum pi-cliproxyapi version in `docs/quota.md` and `README.md`; CHANGELOG entry. Verify: sections present.

## 3. Auto handoff

- [x] 3.1 In `src/apply.ts`, when the resolver resolves the auto target, commit the concrete model (found, authenticated, supports the level) instead of the alias; block otherwise. Verify: `tests/auto-alias-handoff.test.ts` (red on the previous `src/apply.ts`, green now).

## 4. Full check

- [x] 4.1 `npm run typecheck && npm test` exit 0. Then, with a pi-cliproxyapi build that contains `expose-alias-resolution`, a `/route` preview in a live Pi with the owner's config shows quota read for `anthropic` / `openai` instead of `latest` (manual check, recorded in the change notes). Evidence 2026-12-14: with pi-cliproxyapi 0.8.0 alias targets and the live CLIProxyAPI bridge, `latest/opus` read quota for `anthropic/claude-opus-5-5` (58% used vs 52.1% allowed → `latest/gpt-astra`, weekly-budget) and `latest/gpt-sol` for `openai/gpt-6.2-sol`; full suite incl. acceptance on Pi 1.7.0: 306/306.
