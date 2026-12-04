# Routing behaviour

## Route the next user request

Select automatic routing with `pi --model pi-task-router/auto "your task"`, or type
`/model pi-task-router/auto` in an existing session before sending the next task.
The qualified model must be installed in the Pi session doing the work. Selecting
it, loading history, or switching away without submitting a user task does not
classify anything. `/route <task>` remains a preview, not an automatic switch.

On success, the same message goes once to the winning physical model at its
recommended thinking level; the session keeps that pair. The **Auto** card
records the outcome. Selecting auto again opts in for the next new task only.
While Pi 1.7.0 is streaming, an auto-selected steer or follow-up cannot be
matched safely to its later worker request. It is **not queued**; submit it
after the current run finishes. Nothing is replayed automatically.
While auto is choosing, model selection, model cycling, thinking-level changes
and per-model thinking preferences are locked. Wait for the decision, or press
**Esc** (RPC: `abort`) to cancel and restore the original model and level.
Cancellation does not wait for credentials or extension observers. Auto also
has a 60-second overall deadline: on expiry the run fails, restores the same
pair, and unlocks without sending the task to a worker. Refused
changes are not saved or replayed. You can change models again after routing
finishes. The router does not change your global defaults.

If classification fails or the winner is unavailable, the TUI offers eligible
model/level pairs from either configured role. Even if the primary is still eligible,
a budget-selected substitute that cannot run does not fall back to it. Only an explicit pick starts a worker. The card distinguishes
**User pick** from the original classification. Cancel, no eligible choices,
session replacement or dialog expiry (60 seconds) means no worker is called.
Print, JSON and RPC never ask: text print exits 1, JSON and RPC emit a terminal
run error. An RPC prompt acknowledgement is not a successful run. Each decision
also gets one router summary on stderr. If auto is still current, send a **new**
message to try again; a failed task is not automatically resent.

On `-c`, `--resume`, `--session <file>` or fork, Pi restores the selection of
that branch. A saved, available concrete pair stays concrete, including on the
next message. Restoring auto (or overriding with `--model pi-task-router/auto`)
waits for new input. A session killed before Pi’s first disk flush has no saved
selection to restore. If its saved model disappeared, Pi may choose its own
startup fallback; the router only acts if the resulting selection is auto.

## Using auto with subagent modules

Add `pi-task-router/auto` **alongside the physical worker models** in the parent's `enabledModels` (or its `--models` list). Keep both in the child's scope too. Adding only auto lets a launcher select it but leaves the router no eligible worker.

For example, with `fixture/worker` replaced by your own worker ID, the equivalent child command is:

```sh
pi --model pi-task-router/auto --thinking high --models pi-task-router/auto,fixture/worker -p @task.md
```

In a subagent module, spawn with `model: "pi-task-router/auto"`. Auto accepts all Pi thinking levels but ignores the one supplied by the launcher. The child classifies the task and sends it to the concrete worker at the router's effort level. The auto card notes the incoming selection, e.g. `requested high ignored`.

Install the router and make the owner policy available in the child's Pi agent directory. The child needs credentials for the classifier, the quota source (if enabled), and the physical worker. If the launcher doesn't inherit the classifier or quota environment variable, replace `"apiKeyEnv": "TASK_ROUTER_KEY"` (or the quota reference) with, for example, `"apiKeyFile": "~/.config/pi/classifier.key"`. Provision that file privately for the child user; do not put the token in the spawn arguments or in `task-router.json`.

## Preview a task

In an operator session, run `/route review this migration`. Pi displays the
chosen class and eligible model/level (for example `review → example/latest/review · high`).
The classifier can still choose a class whose target is unavailable in this session.
In that case preview checks only the configured substitute in the same row. If neither role is eligible it reports the class and both IDs without recommending a worker.
Preview sends the bounded task text to your configured classifier, so do not
include anything you would not disclose to it. It does **not** send a worker
prompt, launch a child or change your conversation’s model. `/route init` is reserved for creating the inactive example. `/route` without
a task prints usage and sends nothing.

If the decision fails, Pi shows the reason. Choose **Retry** to send the same
assignment again under the same settings, or **Cancel** to leave it unsent.
Dismissal also cancels. Once the configured retry budget is spent, only
**Cancel** is offered. Only an interactive Pi TUI can ask; after 60 seconds no answer means cancel.
RPC (even with UI methods), print, JSON and unknown modes report a reason
without retrying. No path silently picks another worker.

**Print mode is not a scripting status API.** On Pi 1.7.0 a failed
`pi -p '/route …'` writes an extension error with the blocking reason to
stderr, leaves stdout empty, and still exits **0**: Pi catches extension
command errors. Exit status is not evidence that a worker was selected or
launched. `/route` is a human preview only.

## Advice for the calling model

`route_task({"task":"review this migration"})` returns the report as both
JSON text in `content` and an object in `details`. It works in parent or child
sessions without a spawner. The caller decides what to do next; asking for
advice never sends the task to a worker. For example:

| Classifier/registry outcome | What the report tells you |
| --- | --- |
| Scored: review .8, build .2 | `evidence.byClass` contains those values unchanged; `target` might be `example/latest/review · high`. `candidates` lists eligible class/model/level rows. |
| Label only: review | `evidence.kind` is `choice-only`; there is no score map. `why` is the configured review description. |
| Review wins but its primary is unavailable | If eligible, the same-row substitute is recommended with `selectionReason: "primary-unavailable"`. No quota is read or changed. If that substitute is unavailable too, `selectedClassEligible` is false, `target` is null, and `unavailableReason` explains why. |
| Invalid policy before classification | `status: "failed"`, `reason: "config"`; no winning class, why, or fabricated classifier latency. |

### Where reports appear

In the interactive session `/route` adds one saved **Preview** card below the
conversation. Reopening the session redraws it without classifying again or
feeding it to the model. The tool shows an **Advice** card inside its normal
result instead. Both fit 80 terminal columns and wrap to narrower windows.
Class and effort percentages appear only for reported probabilities; a label
alone reads “choice only, no probabilities”. **Via** identifies the classifier,
adapter and elapsed classifier time, not time spent choosing a response.

Print, JSON and RPC emit one single-line summary on **stderr** per decision.
For example (shortened): `Preview: review → example/latest/review · high | review=0.8, build=0.2 | … | decider · system-one · 42 ms`.
Control characters are removed for display; long fields and lists may be
abbreviated on stderr. Tool data remains complete on its normal channel.

## Known limitations

On Pi 1.7.0, another extension that changes thinking levels on a model-change
event can overwrite a level you set immediately after cancelling auto routing.
For example, you cancel, reselect the same model, and choose `high`; a delayed
handler for the old selection may then apply `low`. Pi cannot cancel event
delivery already in progress. The router does not resend the cancelled task.
If the level changes, set it again after the other extension finishes.
Pi source: `dist/core/agent-session.js:2103–2111,2917–2918` and
`dist/core/extensions/runner.js:827–839`.
