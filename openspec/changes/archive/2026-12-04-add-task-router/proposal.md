## Why

A seven-day subscription can run ahead of its budget well before it is nearly empty. Choose the row's substitute if the primary is unavailable here or its provider has used more than its allowance for the elapsed part of the week. Persist the provider decision so restarting Pi does not reverse it. Class and effort stay independent, and a session already on a concrete model is not rerouted.

## What Changes

- **Breaking config change:** each generic class maps to an exact primary `target` and exact `substitute`; remove row-level `thinking`. Ship six example rows (quick, scoped, build, review, diagnose, architect), not built-in provider restrictions.
- Ask `class` and `effort` in one classifier operation. A common configurable ordinal scale converts effort probabilities to a level; label-only answers need no invented score. Respect the floor and disclose any model-specific clamp.
- Use the primary's provider, not a hard-coded vendor: review ships with `openai/gpt-6.2-sol` primary and `anthropic/claude-opus-5-5` substitute; the other five example pairs are unchanged. Resolve availability locally on each decision, independently of provider mode.
- Read the applicable weekly window via the pluggable CLIProxyAPI pi-bridge source. Compare used percentage against elapsed days × `dailyBudgetPercent` (default 100/7) with `hysteresisPoints` (default 3). Persist primary/substitute mode per primary provider and account in the Pi agent directory. Inside the band or without fresh evidence, retain the mode; without a bound account prefer a fresh substitute record from that provider, otherwise primary. No separate five-hour trigger in this version.
- Show a short header suffix only on substitution, explaining a weekly budget decision or primary unavailability. Keep both model IDs, the reason and effort evidence in the tool result. Ship install/restart instructions and `examples/task-router.json`; prove them using the packed module.
- Preserve advisory-only `route_task` and `/route`, explicit auto at launch or mid-session, session-local selection lock, Esc rollback, deadlines, exact eligibility and no silent recovery. No Herdr dependency.

## Capabilities

### New Capabilities

- `task-decision`: classify deliverable and effort, evaluate weekly daily-budget use and persisted provider mode and resolve eligible owner-approved pairs.
- `route-entry-points`: present the same decision to humans and models or commit it once when the session is on auto.

### Modified Capabilities

None. These capabilities are still unarchived; both deltas remain ADDED.

## Impact

Changes the proposed config, classifier request and tool-result contracts, optional bridge integration, examples, reports and offline acceptance fixtures of the public MIT extension. No change to Pi, Herdr, CLIProxyAPI or the existing quota footer. This round updates planning artifacts only.
