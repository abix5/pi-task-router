## Purpose

Make routing available without a particular spawner and switch a new session only when it starts with the router's auto model selected.

## ADDED Requirements

### Requirement: Advisory tool and human preview

The router SHALL expose `route_task` with task text as its sole argument and `/route <task>` as its human-facing equivalent. Both SHALL return or display the same class, evidence, candidates and availability status, or a clear failure. The tool result MUST be readable by the calling model. Neither SHALL switch model or thinking, launch a session, send the task to a worker, modify another tool call or require a spawn tool. They SHALL work in child sessions as in any other Pi session.

#### Scenario: Model asks before deciding how to delegate
- **WHEN** a model calls `route_task` with nonempty task text, with Herdr, a different plugin, or no spawner installed
- **THEN** it receives the decision and eligible class/model/level rows; it may choose any allowed next action or none. The router never inspects or alters a subsequent spawn.

#### Scenario: Human previews the same task
- **WHEN** the operator invokes `/route` with the same task, policy, fixture response and registry
- **THEN** the display conveys the same decision as the tool, including absent probabilities or an empty list; an empty argument shows usage and makes no classifier request.

### Requirement: One-time auto selection at the first worker request

The extension SHALL register the selectable ID `pi-task-router/auto`. Only a new session started with that selection MAY classify its first user task automatically. Before its first worker request the router SHALL select both the exact physical model and the supported thinking level for the winning eligible class, and use that same pair for the request. The auto entry itself MUST never be sent to a provider. Subsequent turns, retries, tool continuations and background work MUST NOT trigger classification or silently select alternatives.

#### Scenario: Fresh CLI or spawner launch
- **WHEN** a user or an arbitrary spawner starts `pi --model pi-task-router/auto "review the diff"` with an eligible winning row
- **THEN** one classification precedes one worker request to that row's exact ID with its level; the next turn shows the concrete selection and makes no second classification.

#### Scenario: Ordinary pinned session or non-user work
- **WHEN** a session starts on any concrete model, or a summary, extension message, reload or continuation occurs without a fresh auto task
- **THEN** the router does not classify or switch automatically; if an unresolved sentinel is asked to serve such a request it fails rather than dispatching.

### Requirement: Respect session history and user selection

A successful auto switch SHALL be session-local and survive normal continue, resume and fork on branches containing the switch. Global defaults MUST NOT change. Restoring a session or selecting auto mid-conversation MUST NOT authorize classification. If an existing branch has auto selected again, the router MUST refuse to route it and explain how to select a concrete model or start a fresh auto session.

#### Scenario: Continue or fork after the first response
- **WHEN** a saved routed branch is continued, resumed, or forked after the switch with its model still available and without a new explicit model override
- **THEN** the session uses its recorded concrete selection and level without a classifier call; an explicit concrete override is left alone.

#### Scenario: Old session returns with auto selected
- **WHEN** a restored branch predates the switch, is reopened with an explicit auto override, or contains an earlier failed auto attempt
- **THEN** the router does not treat the next prompt as a new assignment, and no worker receives a request through auto.

### Requirement: Explicit recovery, never a fallback worker

On auto decision failure, including a missing winning target, the router SHALL explain why. In a confirmed interactive UI it SHALL offer the eligible concrete model/level choices for an explicit pick or cancellation. Without an eligible choice there is no dispatch. In print, JSON, RPC (even with UI plumbing) or unknown modes it MUST fail the run with a reason, without asking, automatically retrying or silently selecting a model. A stale decision MUST NOT affect another session or override a user's later selection.

#### Scenario: User resolves a classification failure
- **WHEN** the classifier fails but there are eligible choices in interactive mode
- **THEN** only an affirmative model/level pick revalidated against live state can start the worker; dismissal, expiry, no eligible choices or session replacement sends no worker request.

#### Scenario: Unattended classification fails
- **WHEN** the classifier times out in an auto-started print or RPC run
- **THEN** the run ends in an error with a safe reason and zero worker requests; text print signals failure by exit status, and RPC reports the failed run independently of its earlier prompt acknowledgement.
