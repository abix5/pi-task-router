## Purpose

Give orchestrators a prelaunch decision and humans a safe preview without letting either path reroute a conversation in progress.

## ADDED Requirements

### Requirement: Parent-only prelaunch pin

For an explicitly opted-in, verified fresh standalone Herdr `subagent` tool call with `model: "auto"`, the router SHALL classify the supplied task text in the parent before host execution. On success it SHALL substitute exactly one resolved provider/model ID in the `model` argument without confirmation or changing any other argument. A child MUST NOT classify. Concurrent launch decisions MUST stay bound to their own calls; late or cancelled decisions MUST NOT launch work.

#### Scenario: First and later worker requests

- **WHEN** a parent submits a fresh standalone task with `model: "auto"` and a valid decision is returned
- **THEN** Herdr receives the exact model before it creates the child, the first and later worker requests use that ID absent external intervention, and the child makes zero classifier calls.

#### Scenario: Overlapping assignments

- **WHEN** two eligible spawns with different tasks complete classification in reverse order
- **THEN** each original call receives only its own decision and retains its own thinking, tools and worktree arguments.

### Requirement: Respect host and session boundaries

The router SHALL leave ordinary `subagent` launches (including omitted models and explicit model selections), `subagent_resume`, `subagent_send`, persistent specialist work, forks and unrelated tools untouched. It MUST NOT classify on startup, new session, ordinary input, resume/continue, reload, fork, tree navigation, or any worker turn. It MUST NOT use a model setter, change global defaults or reroute a running session. An unsupported or ambiguous new-launch request using the router sentinel MUST NOT be converted to any model or allowed to start a default worker.

#### Scenario: Existing or explicitly pinned work

- **WHEN** a parent resumes or messages a child, reuses a persistent specialist, forks with an explicit model, or starts a new task with a literal model ID
- **THEN** the original tool and arguments are unchanged and no classifier is invoked.

#### Scenario: No proof of a standalone launch

- **WHEN** an `auto` spawn would fork, target a persistent specialist, or inherit an unknown session mode
- **THEN** the router blocks that unsupported opt-in with a reason before classification, without modifying the arguments or host settings.

#### Scenario: CLI startup is not proof of a new task

- **WHEN** Pi starts normally, restores a session using `-c`, `--resume` or `--session`, or loads a fork, reloads, or receives another prompt
- **THEN** those events alone cause zero classifications and zero router-initiated model changes, even if the restored session has no worker messages.

### Requirement: Human preview never acts

The only v1 human routing surface SHALL be `/route <task>`: in an operator session it SHALL display the chosen class and resolved ID on success, without sending a worker prompt, spawning a child, requiring confirmation to switch, or changing a model. Empty input MUST show usage without classification. No start command, launcher or settings UI SHALL be required.

#### Scenario: Preview in an ongoing conversation

- **WHEN** the operator runs `/route review this migration` in a session already using a different model
- **THEN** the operator sees the class and exact target, the current model stays selected, and no worker request is sent.

### Requirement: Decision failures are visible and fail closed

If classification or target resolution fails, the router SHALL prompt when a UI exists and otherwise return a blocking reason without launching. Only an explicit operator action MAY retry an eligible request; dismissal or cancellation MUST leave it unsent. An aborted or stale launch MUST stay blocked even if its classifier eventually returns. The preview SHALL report failure under the same policy without applying any result. There MUST be no silent fallback, whether a classifier fails or the selected worker later fails.

#### Scenario: Interactive timeout

- **WHEN** a fresh launch times out with a UI available
- **THEN** the operator sees the failure and a choice to retry or cancel; cancellation launches no child and sends no worker request.

#### Scenario: Headless failure

- **WHEN** an unattended classifier refuses the request, or target authentication is lost before handoff
- **THEN** the caller receives a blocked tool result with the cause and Herdr is not invoked.

### Requirement: Verify exact worker identity without rerouting

The parent SHALL reject ambiguous normalized model IDs. A verifiably router-pinned
child SHALL validate its active model against the exact launch pin before its first
prompt, without classifying or setting a model. Ordinary children MUST be unaffected.

#### Scenario: Parent catalog collision

- **WHEN** two registered IDs collide under Pi’s case-insensitive launch lookup
- **THEN** the parent reports an ineligible target before invoking Herdr.

#### Scenario: Child registry differs from the parent

- **WHEN** a router-pinned child resolves its launch ID to a different active model
- **THEN** validation reports a mismatch and no task is sent to any worker model.
