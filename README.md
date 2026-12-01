# pi-task-router

Pi extension for selecting a model **before a new task starts**. It does not
switch the current session’s model. Preview a decision with `/route`, or opt a
fresh Herdr spawn into parent-side routing.

## Preview a task

In an operator session, run `/route review this migration`. Pi displays the
chosen class and exact worker ID (for example `review → example/latest/review`).
Preview sends the bounded task text to your configured classifier, so do not
include anything you would not disclose to it. It does **not** send a worker
prompt, launch a child or change your conversation’s model. `/route` without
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

## Opt in a parent launch

The adapter targets Pi **1.7.0** and the `subagent` tool registered by
**pi-herdr-agents 3.12.1**. Load both extensions in the **parent**, configure
the class map below, and try `/route` before changing a spawn site. No Herdr
configuration or child extension setup is required. The opt-in is the exact
string `auto`, not a Herdr model ID or a new default. For example, pass these
arguments to `subagent`:

```json
{"name":"migration-review","task":"Review this migration","fork":false,"model":"auto","thinking":"high","tools":"read,grep"}
```

Use a bare, nonpersistent child with explicit `fork: false`. The adapter
checks which extension registered the tool. A named role can carry its own
model, persistence or session mode; this adapter cannot verify those defaults,
so use ordinary Herdr selection for named roles. A fork, unknown mode, or
persistent-only request with the sentinel blocks before classification.

**Pin boundary:** the parent refuses IDs that collide under Pi’s case-insensitive
CLI lookup in its registry. Herdr receives the exact string, but Pi resolves
`--model` again in the child. If a different cwd, worktree or extension changes
the child catalog, Pi can select a fuzzy match instead. Herdr 3.12.1 has no
per-call metadata to distinguish router pins from ordinary launches in the child.
Do not rely on this pairing to enforce exact worker identity across catalogs.

On success Herdr receives one exact ID **before launch**. The parent edits only
`model`; thinking, tools, cwd and managed worktree arguments stay as supplied.
Omitted models, explicit IDs, `task:` selectors and fallback lists retain their
native behavior (including Herdr’s worktree list restriction). Resume and send
are never routed. Failure, cancellation or parent replacement does not authorize
a launch. A worker/provider error after handoff does not trigger reclassification.

**Rollback:** first remove `model: "auto"` from all spawn sites (omit `model`
or supply a Herdr selection), then disable the router. Herdr 3.12.1’s model
resolver rejects an unresolved `auto`; it does not mean “use the parent model”.
No existing session, default or worktree needs conversion.

## Owner configuration

Start with [`examples/task-router.json`](examples/task-router.json). Copy it to
`task-router.json` in your **user Pi agent directory** (normally
`~/.pi/agent/task-router.json`). Replace the illustrative classifier and worker
IDs with your own. There is no built-in service, class list, or worker default.
The loader takes a new snapshot on request, never searches the current project,
and does not probe an endpoint. Missing/invalid settings fail the decision;
ordinary Pi startup does not need a config.

- `version`: `1`. Unknown fields are rejected, including plaintext API key fields.
- `classes`: a nonempty array. Each row has a unique `id`, a nonblank
  `description` for the classifier, and one `target`. Use letters, digits,
  dots, underscores or hyphens for class IDs and local alias names.
- `target`: an exact `provider/model` (everything after the first slash is the
  model ID), or a name in the optional `aliases` object. An alias maps directly
  to an exact ID; no chains or shortlists. For example `reviewer` in the sample
  maps to `example/latest/review`. Provider-published aliases are pinned by ID,
  not by upstream deployment.
- `classifier`: all protocols require integer `timeoutMs` (1–120000) and
  `maxTaskChars` (1–65536). Choose **one** protocol and its own fields:

  | `protocol` | Other fields |
  | --- | --- |
  | `pi-registry` | `ref`: exact registered classifier `provider/id`. Credentials come from Pi. |
  | `system-one` | `endpoint`, `model`, `response`: `strict-pi` or `choice-only`; optional `apiKeyEnv`. |
  | `openai-chat-json` | `endpoint`, `model`, `output`: `json-schema` or `json-object`; optional `apiKeyEnv`. |

  Remote endpoints are full URLs, not base URLs. Use HTTPS, or HTTP to
  `localhost`, `127.0.0.1` or `[::1]` for local deployments. URL credentials,
  queries and fragments are not accepted. `apiKeyEnv` refers to an environment
  variable by name; never put key material in the file. Only configure a
  classifier you trust: the task text itself may contain sensitive information,
  even for a preview. References like `@file` remain text, not file contents.
- `onFailure`: `interactive: "ask"`, `unattended: "block"`, integer
  `maxUserRetries` (0–3). No automatic retry or fallback model.
- `quota`: omit or set `{"enabled": false}`. No quota service is consulted.

## Development

With Node 24+, run `npm ci`, `npm run typecheck`, then `npm test`. The unit
suite alone (`node --experimental-strip-types --test tests/*.test.ts`) needs
no host installation. The full offline suite also uses an installed Pi 1.7.0
CLI, pi-herdr-agents 3.12.1, and a POSIX host with Python 3 and `tar`.
Set `PI_TEST_CLI` to the Pi executable and `PI_TEST_HERDR` to the Herdr
package directory if they are not on `PATH` and under the default Pi npm
installation, respectively. Acceptance tests use temporary homes, fake chat
and classification, and an in-process fake terminal host; no service keys,
real Herdr pane or running Herdr instance are required. The package smoke
runs `npm pack --offline` and loads the extracted package in isolated Pi.

### Pi typed registry classifier

To use a classifier registered in Pi, replace the example's `classifier` with:

```json
{"protocol":"pi-registry","ref":"example/decider","timeoutMs":2500,"maxTaskChars":4000}
```

This selects a **classifier**, not a chat model. Pi resolves its credentials;
only a completed choice matching a configured class is accepted. For Pi 1.7.0’s
native classifier, each call disables automatic retries and supplies a fetch
that refuses redirects. Custom registry providers are trusted extension code:
use only providers that honor these per-call options, or use a direct adapter.

### System One endpoint

The sample posts `{model, state: {task}, questions: {class: …}}` once to the
**full** `endpoint` (for example `https://classifier.example/v1/systemone`).
By contrast, Pi's native `typesafe-system-one` provider appends `systemone`:
configure its **base URL** as `https://classifier.example/v1`, not `…/v1/systemone`.

`strict-pi` checks the choice, numeric probability map and numeric confidence
expected by Pi 1.7. `choice-only` accepts `{"answers":{"class":{"type":"choice","choice":"build"}}}`
without scores. Neither mode estimates confidence or uses a score to pick a worker.
A CLIProxyAPI deployment with a System One plugin and path rewrite is one
possible endpoint. The adapter sends System One data, not Chat Completions data,
regardless of the proxy's internal path. No proxy is required or preconfigured.

### OpenAI-compatible Chat Completions

For a chat classifier, use a full Chat Completions URL, for example:

```json
{"protocol":"openai-chat-json","endpoint":"https://classifier.example/v1/chat/completions","model":"advisor","output":"json-schema","apiKeyEnv":"TASK_ROUTER_KEY","timeoutMs":2500,"maxTaskChars":4000}
```

`json-schema` requests strict structured output with `classId` constrained to
your class IDs. Choose `json-object` explicitly for services that support JSON
objects but not schemas. Both modes require a completed, non-refused JSON
answer with an exact local class ID. Neither retries in a weaker mode, follows
redirects, or treats a reply as a worker model name.

## Acknowledgments

- [`@alexeiled/pi-model-router` 0.25.0](https://unpkg.com/@alexeiled/pi-model-router@0.25.0/README.md)
  informed the text-only advisor interface and typed classifier lookup. We do
  not adopt its background recommendations or per-turn model switching.
  [Upstream MIT notice](notices/MODEL-ROUTER-LICENSE).
- Pi 1.7.0’s [`jev-router.ts`](https://github.com/earendil-works/pi/blob/v1.7.0/packages/coding-agent/examples/extensions/jev-router.ts)
  demonstrates a bounded choice question with named criteria. Here the answer
  names a local task class; there is no virtual model, post-edit switch, or
  default worker on failure. [Upstream MIT notice](notices/PI-LICENSE).
