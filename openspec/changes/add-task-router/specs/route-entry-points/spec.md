## Purpose

Make routing available without a particular spawner and switch the current session on its next user request whenever the router's auto model is selected.

## ADDED Requirements

### Requirement: Advisory tool and human preview

The router SHALL expose `route_task` with task text as its sole argument and `/route <task>` as its human-facing equivalent. Both SHALL return or display the same class, evidence, candidates and availability status, or a clear failure. The tool result MUST be readable by the calling model. Neither SHALL switch model or thinking, launch a session, send the task to a worker, modify another tool call or require a spawn tool. They SHALL work in child sessions as in any other Pi session.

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

After every auto decision or `/route` preview the router SHALL present one report of its outcome. In the interactive session window it SHALL fit 80 terminal columns, show the target as `provider/id · thinking`, render labeled per-class probability bars with numeric values when supplied (otherwise “choice only, no probabilities”), and show why, classifier/adapter and measured latency. Preview MUST NOT imply a switch. Every eligible candidate shown MUST include its level. The `route_task` response SHALL expose the same data in structured form for the caller. In no-UI print, JSON or RPC the router SHALL emit one concise single-line report on stderr for each decision, never corrupting stdout or adding a worker turn.

#### Scenario: Scored and scoreless decisions
- **WHEN** a scored auto selection and a choice-only `/route` preview complete in an 80-column window
- **THEN** both appear in the session, the scored report has one labeled bar per configured class, the preview has no bars, and long identifiers/descriptions remain readable without overflowing the window.

#### Scenario: Unattended report
- **WHEN** an unattended decision completes, is recovered explicitly, or fails
- **THEN** one sanitized router line on stderr identifies outcome, pair if known, evidence or its absence, classifier and latency if known; normal tool results, RPC frames and run errors retain their own channels.

### Requirement: Explicit recovery, never a fallback worker

On auto decision failure, including a missing winning target, the router SHALL explain why. In a confirmed interactive UI it SHALL offer the eligible concrete model/level choices for an explicit pick or cancellation. Without an eligible choice there is no dispatch. In print, JSON, RPC (even with UI plumbing) or unknown modes it MUST fail the run with a reason, without asking, automatically retrying or silently selecting a model. A stale decision MUST NOT affect another session. The newer user selection, including a change to thinking level alone, SHALL win: if Pi's asynchronous setter overwrites it, the router SHALL restore its model and thinking level before reporting that the choice was kept, and SHALL NOT dispatch the stale request.

#### Scenario: Selection changes during the router setter
- **WHEN** a user selects another model and level while Pi is checking the router target's credentials
- **THEN** the router restores the newer selection if Pi overwrote it, reports that the choice was kept, and sends no worker request; the next message uses the user's selection.

#### Scenario: User changes only the live thinking level
- **WHEN** the router has selected the physical model but its setter is awaiting observers, and the operator changes the thinking level on that model
- **THEN** the router SHALL preserve that model and the newer level, report that the choice was kept, and send no worker request, even if an earlier observer delays the level notification. The next explicit submission uses the kept pair.

#### Scenario: Pi cannot attribute concurrent identical model writes
- **WHEN** the selection journal contains competing writes to the same target ID and cannot establish the newer user pair unambiguously
- **THEN** the router SHALL decline the physical request, direct the user to verify their model and thinking level, and MUST NOT claim to have restored an unverified pair.

#### Scenario: User resolves a classification failure
- **WHEN** the classifier fails but there are eligible choices in interactive mode
- **THEN** only an affirmative model/level pick revalidated against live state can start the worker; dismissal, expiry, no eligible choices or session replacement sends no worker request.

#### Scenario: Unattended classification fails
- **WHEN** the classifier times out while auto is selected in a print or RPC run
- **THEN** the run ends in an error with a safe reason and zero worker requests; text print signals failure by exit status, and RPC reports the failed run independently of its earlier prompt acknowledgement.
