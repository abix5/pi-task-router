# pi-task-router

Ask which model and thinking level fit a task, or let Pi use that pair for your next message.
Your classifier chooses a task class and effort; your policy maps the class to workers you trust.
A preview starts no worker. Auto sends the task once, then leaves the chosen model selected.

```text
┌───────────────────────────────────────────────────┐
│ Auto · applied → anthropic/claude-opus-5-5 · high │
│ Class   build 80%, review 10%, quick 10%          │
│ Effort  medium 10%, high 70%, xhigh 20% → high    │
│ Via     decider · system-one · 42 ms              │
└───────────────────────────────────────────────────┘
```

## Install

With Node.js 24+ and Pi 1.7.0 (supported range: `>=1.7.0 <2`), run `pi install npm:pi-task-router`.

Restart Pi. If neither file exists, the router writes `~/.pi/agent/task-router.example.json`.
It never creates or replaces your active `task-router.json`. Run `/route init` to create the
example later or see its path. A custom `PI_CODING_AGENT_DIR` changes both paths.

## Configure

Copy the example, then edit **the copy**. If you already have a policy, edit it instead.

```sh
agent="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
cp -i "$agent/task-router.example.json" "$agent/task-router.json"
```

### Classifier

In `task-router.json`, set `classifier` to **one** of the objects below: this model reads the task text and picks its class and effort; it does not do the task.

**System One** — set `model` to the decision model served at `endpoint`:
```json
{ "protocol": "system-one", "model": "pplx-decider", "response": "choice-only",
  "endpoint": "https://YOUR-CLASSIFIER/v1/systemone", "apiKeyEnv": "TASK_ROUTER_KEY",
  "timeoutMs": 2500, "maxTaskChars": 4000 }
```
**OpenAI-compatible chat** — set `model` to a chat model that can return JSON:
```json
{ "protocol": "openai-chat-json", "model": "YOUR-CHAT-MODEL", "output": "json-object",
  "endpoint": "https://YOUR-HOST/v1/chat/completions", "apiKeyEnv": "TASK_ROUTER_KEY",
  "timeoutMs": 2500, "maxTaskChars": 4000 }
```
**Registered in Pi** — set `ref` to an existing classifier’s exact `provider/id`:
```json
{ "protocol": "pi-registry",
  "ref": "YOUR-PROVIDER/pplx-decider",
  "timeoutMs": 2500, "maxTaskChars": 4000 }
```
For a System One endpoint, see the [cpa-decision plugin for CLIProxyAPI](https://github.com/abix5/cpa-decision).

| Field | What to set |
| --- | --- |
| `classifier` | Remote endpoint: supply `TASK_ROUTER_KEY` or use a private `apiKeyFile`. Registered classifier: Pi supplies credentials. Send only text you can disclose. |
| `classes[].target`, `.substitute` | Check both `provider/model` IDs against your available, authenticated Pi workers. Keep or edit the six class descriptions and the shared `effort` scale. |
| `quota` (optional) | Leave `{"enabled": false}` unless you have a CLIProxyAPI quota bridge. |

## Use

- **Preview:** `/route <task>` (e.g. `/route review this migration`) shows the recommendation without changing your model.
- **Route once:** in `/model`, select `pi-task-router/auto`, then send the task. Or run `pi --model pi-task-router/auto "review this migration"`. Select auto again for a new decision.
- **Ask from an agent:** `route_task({"task":"review this migration"})` returns structured advice; it does not dispatch.
- **Subagents:** add auto **and the physical workers** to `enabledModels` in the parent and child scopes. Spawn with `model: "pi-task-router/auto"`. Launcher thinking is ignored; the child uses the router's effort level. No particular launcher is required.

## Optional quota substitution (CLIProxyAPI)

To prefer a substitute when the primary is over its weekly spending pace:

1. Replace `quota` with the [bridge block](examples/cliproxyapi-quota.json).
2. Set the bridge origin, client key reference and registry-provider mappings.
3. Keep the default budget or tune it using the [quota guide](docs/quota.md).

Rows may name pi-cliproxyapi aliases such as `latest/opus`; the budget is then read for the concrete model the alias stands for (needs pi-cliproxyapi with the `pi-cliproxyapi:resolve-alias` query).

## Known limitations

- Auto routes the next new task only; wait for streaming to finish before sending a steer or follow-up.
- Print and RPC cannot ask you to pick a worker; `/route` in print mode is not an exit-status API.
- Another extension can change the thinking level after cancellation; check it before sending again.

## Details

[Configuration](docs/configuration.md) · [Classifier protocols](docs/classifiers.md) · [Routing, failures and reports](docs/behaviour.md) · [Local install and development](docs/development.md) · [Release notes](CHANGELOG.md)

## Acknowledgments

Thanks to `@alexeiled/pi-model-router` and Pi’s `jev-router.ts`. [Credits and upstream MIT notices](docs/credits.md) · [MIT license](LICENSE).
