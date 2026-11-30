## Why

An orchestrator can pin a child to a model, but today it must translate each assignment into a model ID itself. `pi-task-router` lets the owner describe their task classes and select suitable workers once. The decision belongs before a fresh child’s first request: changing models during a conversation can discard useful context-cache locality and makes it harder to explain which worker did the job.

## What Changes

- Add an opt-in, parent-side Herdr launch contract: `model: "auto"` on a fresh standalone `subagent` spawn selects one exact worker ID before launch. Ordinary launches keep their existing semantics.
- Add `/route <task>` as the only human-facing command. It previews the class and resolved model without starting a worker or switching the current session.
- Configure task classes, worker targets and classifier credentials by reference. Support typed Pi classifiers, System One endpoints and OpenAI-compatible Chat Completions JSON; no particular provider is required.
- Surface failures before launch: ask when a UI is available; otherwise block with a reason. No automatic fallback, lifecycle-based routing or quota-based selection.

## Capabilities

### New Capabilities

- `task-decision`: Classify task text against owner-defined classes and resolve the selected class to one eligible chat model.
- `route-entry-points`: Preview a decision on request or apply it at a fresh Herdr launch boundary, never to a running session.

### Modified Capabilities

None. This is the first change in the repository.

## Impact

The future implementation adds a public MIT TypeScript extension, configuration documentation and offline tests. It integrates with Pi’s model registry and tool-call hook, and optionally with Herdr; it requires no changes to either host. Only the configured classifier receives the bounded task text. Existing Pi sessions, default models and Herdr settings are not migrated or rewritten.
