## Why

A recommendation is useful even when Pi has no child-launch tool. Intercepting one spawner's arguments made the router depend on Herdr without guaranteeing which model a different child registry would use. Resolve advice where it is requested, and make automatic selection an explicit choice of the session doing the work.

## What Changes

- Expose `route_task({task})` and `/route <task>` as two views of one advisory result: the class, the classifier's per-class probabilities or an explicit indication that none were supplied, and eligible owner-configured class/model/thinking combinations in this Pi. Neither entry point takes action.
- Register `pi-task-router/auto` as a selectable virtual model. In a new session started on that selection, use the first user task to choose a concrete model and thinking level before its first worker request. Keep the concrete selection. Ask an interactive user to pick on failure; fail an unattended run, with a reason, instead of guessing.
- Keep the owner config, explicit classifier protocols, transport safeguards, session scope and MIT credits. Require a recommended thinking level on each mapping; explain how to update existing policy.
- **BREAKING (unreleased branch):** remove Herdr prelaunch interception, child detection and launch-pin/collision checks. Bare `auto` in some other tool's arguments is no longer a router instruction.

## Capabilities

### New Capabilities

- `task-decision`: classify bounded task text and report honest evidence alongside locally eligible model and thinking recommendations.
- `route-entry-points`: offer the same advice to models and humans, and resolve an explicit auto selection once in a new Pi session.

### Modified Capabilities

None. Both capabilities are still unarchived; removing a prototype adapter does not remove a published requirement.

## Impact

Affects this public MIT extension's entry point, shared decision/config types, adapters, examples, tests and packaging guidance. The automatic path requires Pi 1.7.0's virtual-model and session APIs; no spawner integration, credentials for a synthetic provider, new external service or transcript migration is required. This update changes the plan only.
