# route-entry-points Specification

## Purpose
Make routing available without a particular spawner and switch the current session on its next user request whenever the router's auto model is selected.

## Requirements

### Requirement: Advisory tool and human preview

The router SHALL expose `route_task` with task text as its sole argument and `/route <task>` as its human-facing equivalent. Both SHALL return or display the same class, effort, selection reason, candidates and availability status, or a clear failure. The tool result MUST be readable by the calling model. Neither SHALL switch model or thinking, launch a session, send the task to a worker, modify another tool call or require a spawn tool. They SHALL work in child sessions as in any other Pi session.

#### Scenario: Model asks before deciding how to delegate
- **WHEN** a model calls `route_task` with nonempty task text, with Herdr, a different plugin, or no spawner installed
- **THEN** it receives the decision and eligible class/model/level rows; it may choose any allowed next action or none. The router never inspects or alters a subsequent spawn.

#### Scenario: Human previews the same task
- **WHEN** the operator invokes `/route` with the same task, policy, fixture response and registry
- **THEN** the display conveys the same decision as the tool, including absent probabilities or an empty list; an empty argument shows usage and makes no classifier request.

### Requirement: Auto selects once per user request made with auto current

The extension SHALL register `pi-task-router/auto` as a selectable model. Whenever that exact ID is current, whether from CLI, `/model`, or restoration, the next idle user submission SHALL trigger one decision before its worker request. It SHALL go to the resolved concrete model with its recommended thinking, and the session SHALL retain that pair until explicitly changed. No provider SHALL receive the auto ID. A concrete selection MUST NOT trigger classification or switching; merely selecting auto, restoring it or viewing history is not a request.

#### Scenario: Launch with auto
- **WHEN** a caller starts `pi --model pi-task-router/auto "review the diff"` and the winning pair is eligible
- **THEN** one classification precedes delivery of that same message to the exact physical target at its recommended level, with no second submission.

#### Scenario: Reselect auto mid-conversation
- **WHEN** a user picks auto via `/model` after several turns and types a new message
- **THEN** only that message is classified, it goes to the verified concrete pair, and later turns stay concrete without classification; choosing auto again repeats this cycle on the next user message.

#### Scenario: User changes their mind before sending
- **WHEN** the user selects auto and then another concrete model before sending a task
- **THEN** no automatic decision or report is produced, and the message uses that concrete selection.

#### Scenario: Streaming submission lacks a delivery identity
- **WHEN** a steering or follow-up input arrives with auto current while a Pi 1.7.0 run is streaming
- **THEN** the router SHALL visibly decline it before it enters the host queue, request an explicit fresh submission after the run, and neither classify nor dispatch the declined text, even if the model subsequently changes.

#### Scenario: No new user input is available
- **WHEN** auto is selected but a retry, tool continuation or other internal request has no new user message
- **THEN** the router does not classify old text, guess a target or dispatch auto; it fails the unresolved request with a reason and remains eligible for the next user message if auto is still current.

### Requirement: Respect the current selection on restore

Continue, resume and fork SHALL use Pi's current selection, not a separate “already routed” or fresh-session flag. A saved available concrete pair SHALL remain selected on a normal reopen, with no router activity. If auto is current on a reopened branch, the next user message SHALL trigger the same decision as manual selection. The automatic switch MUST NOT write global defaults.

#### Scenario: Concrete versus auto at reopen
- **WHEN** one saved branch reopens on its concrete selection and another reopens on auto, without new input
- **THEN** neither classifies on load; sending a new task classifies only on the auto branch and saves the resulting concrete pair there.

### Requirement: Visible classifier report

After every auto decision or `/route` preview the router SHALL present one report of its outcome. The card SHALL fit 80 terminal columns, show the selected `provider/id · effective level`, winning class and runners-up with percentages, effort percentages (all three by default) when available and the effort label the classifier chose, then classifier/adapter and measured latency. Missing evidence SHALL be explicitly labeled choice-only for the corresponding question; the router MUST NOT compute or show a derived effort score. The header SHALL show a short reason suffix **only on actual substitution**: primary unavailability, verified weekly usage vs elapsed allowance, or retained budget mode. It MUST NOT present stale evidence as a fresh threshold crossing. There SHALL be no quota line. A clamped level MUST show the requested → effective change. Preview SHALL NOT imply a switch. `route_task` SHALL return the same decision structured, including both configured model IDs, the chosen role and reason, both evidence sets, eligible candidates and levels, and no derived effort score. Print/JSON/RPC SHALL emit one concise sanitized stderr line per decision without changing tool-result/stdout or run-failure channels.

#### Scenario: Over budget versus unavailable
- **WHEN** a build task at high effort uses its OpenAI substitute because the Anthropic primary is over budget
- **THEN** the header can read `auto → openai/gpt-6.2-sol · high  (anthropic over daily budget: 7d 52% used vs 43% allowed)`, wrapping to fit. A substitution caused by a missing primary instead says `(primary unavailable)`; primary selection has no suffix or quota line.

#### Scenario: Install from the shipped package and restart Pi
- **WHEN** an owner installs the packaged module using its README, copies `examples/task-router.json` to the documented Pi agent directory, supplies the configured credential references and restarts Pi
- **THEN** `route_task`, `/route` and the selectable auto model load without development flags; the shipped six rows, common effort scale and CLIProxyAPI weekly budget settings load, and a later restart preserves recorded provider mode.

#### Scenario: Independent labels and scoreless effort
- **WHEN** a permissive classifier supplies class probabilities but only an effort label, and the model needs an effort clamp
- **THEN** the report shows actual class percentages, the effort choice and explicit absence of probabilities, and the requested/effective change; it never draws a synthetic chart or reports a fake score.

#### Scenario: Unattended report
- **WHEN** an unattended decision completes or fails
- **THEN** one sanitized router line on stderr identifies outcome, pair if known, evidence or its absence, classifier and latency if known; normal tool results, RPC frames and run errors retain their own channels.

#### Scenario: Effort line shows probabilities and the chosen label
- **WHEN** the classifier answers `xhigh` with effort probabilities medium 1%, high 49%, xhigh 50%
- **THEN** the effort line shows those percentages and `→ xhigh`, with no score.

### Requirement: Explicit recovery, never a fallback worker

On auto decision failure, including an unusable selected substitute (a missing primary alone is not failure), the router SHALL explain why. In a confirmed interactive UI it SHALL offer the eligible concrete model/level choices for an explicit pick or cancellation. Without an eligible choice there is no dispatch. In print, JSON, RPC (even with UI plumbing) or unknown modes it MUST fail the run with a reason, without asking, automatically retrying or silently selecting a model. A stale decision MUST NOT affect another session.

#### Scenario: User resolves a classification failure
- **WHEN** the classifier fails but there are eligible choices in interactive mode
- **THEN** only an affirmative model/level pick revalidated against live state can start the worker; dismissal, expiry, no eligible choices or session replacement sends no worker request.

#### Scenario: Unattended classification fails
- **WHEN** the classifier times out while auto is selected in a print or RPC run
- **THEN** the run ends in an error with a safe reason and zero worker requests; text print signals failure by exit status, and RPC reports the failed run independently of its earlier prompt acknowledgement.

### Requirement: Selection changes are blocked during routing
From the start of an auto decision through its successful commit or completed rollback, the router SHALL refuse external model changes, model cycling, thinking-level changes/cycling and per-model thinking-preference updates/removals before they mutate the routing session. The router SHALL give a short wait-or-cancel notice, not queue or replay a refused command. Esc (or RPC abort) SHALL cancel the task, send no worker request and preserve or restore the exact pre-route model and level. The lock SHALL NOT disable cancellation or the recovery dialog, change global defaults, or remain installed after settlement.

#### Scenario: Selection or preference edit during the decision
- **WHEN** another caller tries to change the selection while classification, a recovery choice or the physical setter is pending
- **THEN** the attempt is refused without a live, branch or preference write, including while a selection observer is held; the caller can wait or cancel and try again after the lock is released.

#### Scenario: Cancel after a partial model switch
- **WHEN** the user cancels after Pi has begun the switch but before the auto decision commits
- **THEN** the router releases no worker request, restores the pre-route pair before unlocking and leaves ordinary model selection usable, without waiting for pending authentication, model observers or rollback observers. The router’s own abandoned setter MUST NOT reapply the cancelled selection or alter the branch when those dependencies are released. Pi 1.7.0 does not cancel event delivery already in progress: a separate extension handling the old event can still write a thinking level after unlock.

#### Scenario: Overall decision deadline expires
- **WHEN** an auto decision has not completed within its 60-second overall deadline, including time spent waiting for credentials or a selection observer
- **THEN** the run SHALL end in a non-retryable error, restore the pre-route pair and release the lock without waiting for the outstanding operation; late completion of the router’s own work SHALL NOT dispatch or mutate the restored or subsequently chosen pair. A delayed timer does not extend the deadline: elapsed monotonic time governs model and level writes, success reporting and release of the worker pair.

### Requirement: Spawner-compatible auto selection
Auto SHALL advertise all Pi thinking levels and ignore the selected virtual level when choosing the concrete request's model and effort. Its report SHALL identify the ignored incoming level separately from the router's effort decision.

#### Scenario: Child starts with a scoped worker and high thinking
- **WHEN** a scoped child launches auto with `high` and submits a task file for which the router selects `medium`
- **THEN** it classifies once, sends the task only to the scoped physical worker at `medium`, and reports `requested high ignored`.

### Requirement: Inactive first-run example

Previously startup did not write configuration files. On session start the extension SHALL publish a complete, private (0600) `task-router.example.json` in Pi's user agent directory only if neither it nor `task-router.json` exists. The example SHALL contain six described classes, an effort scale, illustrative classifier settings and disabled quota. It MUST NOT become the active policy or replace any file. Failure to publish MUST NOT prevent startup.

#### Scenario: First and subsequent starts
- **WHEN** a session successfully creates the example
- **THEN** only an interactive TUI displays one short copy-and-edit hint; subsequent starts leave both files untouched, and unattended modes never display the hint.

#### Scenario: Configured user requests an example
- **WHEN** the user runs `/route init`
- **THEN** the command creates the example if missing, even with an active policy, reports its path on success or if already present, and neither classifies a task nor replaces the user's files.

#### Scenario: Concurrent or unwritable startup
- **WHEN** publication races another writer or cannot finish
- **THEN** startup continues without a partial example, overwritten destination or success hint from a failed writer.

### Requirement: Auto hands off an alias target as its concrete model

When auto applies a target that the alias resolver resolves to a concrete `provider/id`, it SHALL select that concrete model at the routed level instead of the alias, so that no follow-up model switch is needed under the selection lock. The concrete model MUST be found under that exact identity, be a non-virtual chat model, have configured credentials and support the routed level, both before the switch and when the switch is verified; otherwise auto SHALL block the route without selecting anything. A scope that admits the alias admits its concrete target, as the pi-cliproxyapi pin would. For a budget-checked primary the handed-off model MUST be the `resolvedPrimary` whose quota was read; if the alias resolves differently at handoff, auto SHALL block and ask for a fresh route. A successful auto report SHALL disclose the dispatched concrete pair next to the alias. A target the resolver does not resolve SHALL be selected as named.

#### Scenario: Alias target in auto
- **WHEN** auto routes to `latest/opus` at high and the resolver answers `anthropic/claude-opus-5-5`
- **THEN** auto selects `anthropic/claude-opus-5-5` at high, the selection holds, and the report shows `latest/opus · high` with `= anthropic/claude-opus-5-5`

#### Scenario: Alias moves during the quota read
- **WHEN** the primary's budget was read for `anthropic/claude-opus-5-5` and the alias resolves to another model at handoff
- **THEN** auto blocks the route with a reason asking to route again

#### Scenario: Alias resolves to an unusable model
- **WHEN** the resolved model is missing, has no credentials or cannot run the routed level
- **THEN** auto blocks the route with a reason naming the alias and selects nothing

### Requirement: Resolved primary is disclosed

When the weekly budget was evaluated for a concrete model behind an alias primary, `route_task` SHALL return that concrete `provider/id` as `resolvedPrimary` alongside the configured `primary`, and the report's weekly-budget reason suffix SHALL name the concrete provider. When no resolution happened, `resolvedPrimary` SHALL be absent and the report is unchanged.

#### Scenario: Substitution for an over-budget alias
- **WHEN** `latest/opus` resolves to `anthropic/claude-opus-5-5` and the substitute is chosen for budget
- **THEN** the header reads like `auto → latest/gpt-sol · high  (anthropic over daily budget: 7d 52% used vs 43% allowed)` and `route_task` returns `primary: "latest/opus"`, `resolvedPrimary: "anthropic/claude-opus-5-5"`

#### Scenario: Concrete primary
- **WHEN** the primary is a concrete model
- **THEN** `resolvedPrimary` is absent
