## Why

A recommendation is useful even when Pi has no child-launch tool. Intercepting one spawner's arguments made the router depend on Herdr without guaranteeing which model a different child registry would use. Resolve advice where it is requested, and make automatic selection an explicit choice of the session doing the work.

## What Changes

- Expose `route_task({task})` and `/route <task>` as two views of one advisory result: the class, the classifier's per-class probabilities or an explicit indication that none were supplied, and eligible owner-configured class/model/thinking combinations in this Pi. Neither entry point takes action.
- Register `pi-task-router/auto` as a selectable virtual model. Whether selected at launch, restored, or chosen mid-session with `/model`, auto uses the next user message to choose a concrete model and thinking level before that message reaches a worker. Keep the concrete selection until the user changes it. Ask an interactive user to pick on failure; fail an unattended run, with a reason, instead of guessing.
- Show one classifier report after each auto decision and `/route` preview: target ID and thinking, probability bars or explicit choice-only evidence, the winning class description as “why”, classifier/adapter and measured latency. Fit an 80-column session window; use a concise stderr line without UI. `route_task` returns the same report data to the model.
- Keep the owner config, explicit classifier protocols, transport safeguards, session scope and MIT credits. Require a recommended thinking level on each mapping; explain how to update existing policy.
- **BREAKING (unreleased branch):** remove Herdr prelaunch interception, child detection and launch-pin/collision checks. Bare `auto` in some other tool's arguments is no longer a router instruction.

## Capabilities

### New Capabilities

- `task-decision`: classify bounded task text and report honest evidence alongside locally eligible model and thinking recommendations.
- `route-entry-points`: offer the same advice to models and humans, and resolve each explicit auto selection on the next user request, including in an existing session.

### Modified Capabilities

None. Both capabilities are still unarchived; removing a prototype adapter does not remove a published requirement.

## Impact

Affects this public MIT extension's entry point, shared decision/config types, adapters, examples, tests and packaging guidance. The automatic path requires Pi 1.7.0's virtual-model and session APIs; no spawner integration, credentials for a synthetic provider, new external service or transcript migration is required. This update changes the plan only.
