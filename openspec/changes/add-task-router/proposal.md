## Why

The existing router ties thinking to a task's class and cannot distinguish a demanding review from a routine one. A primary subscription can also be nearly exhausted while an owner-approved equivalent is available. Classify the deliverable and effort independently, then apply an explicit remaining-quota policy before sending the worker request.

## What Changes

- **Breaking config change:** each generic class maps to an exact primary `target` and exact `substitute`; remove row-level `thinking`. Ship six example rows (quick, scoped, build, review, diagnose, architect), not built-in provider restrictions.
- Ask `class` and `effort` in one classifier operation. A common configurable ordinal scale converts effort probabilities to a level; label-only answers need no invented score. Respect the floor and disclose any model-specific clamp.
- Add an optional pluggable remaining-quota source. The first adapter reads CLIProxyAPI pi-bridge v2. Substitute on verified low applicable primary headroom (default ≤15%); recover with hysteresis (≥20% or fresh reset). Unknown or stale quota selects the primary. No pace-based or mid-turn switching.
- Revise the report: chosen model/level in the header, winning class and runners-up, effort probabilities and score, classifier and latency. Only a quota-caused substitution earns a short header suffix. The tool exposes both configured IDs and the decision reason.
- Preserve advisory-only `route_task` and `/route`, explicit auto at launch or mid-session, session-local selection lock, Esc rollback, deadlines, exact eligibility and no silent recovery. No Herdr dependency.

## Capabilities

### New Capabilities

- `task-decision`: classify deliverable and effort, evaluate attributable remaining quota and resolve eligible owner-approved pairs.
- `route-entry-points`: present the same decision to humans and models or commit it once when the session is on auto.

### Modified Capabilities

None. These capabilities are still unarchived; both deltas remain ADDED.

## Impact

Changes the proposed config, classifier request and tool-result contracts, optional bridge integration, examples, reports and offline acceptance fixtures of the public MIT extension. No change to Pi, Herdr, CLIProxyAPI or the existing quota footer. This round updates planning artifacts only.
