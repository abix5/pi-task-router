# Configuration

On first launch the extension copies the [packaged starter](../examples/task-router.json) to
`task-router.example.json` in your user Pi agent directory. It skips this if the active
policy or example exists. `/route init` creates a missing example even with an active policy.
Copy the example to `task-router.json` in the same directory (normally `~/.pi/agent`). Replace the illustrative classifier and worker
IDs with your own. There is no built-in service, class list, or worker default.
The loader takes a new snapshot on request, never searches the current project,
and does not probe an endpoint. Missing/invalid settings fail the decision;
ordinary Pi startup does not need a config.

- Migrate to `version: 2`: replace every row's fixed `thinking` with an explicit `substitute` and add a shared `effort` scale. Old quota thresholds and plaintext API keys are rejected, not translated.
- `classes` is nonempty. Each unique `id` has a nonblank `description`, `target` and `substitute`. Both routes must match exact registrations in **your** installation (provider, then everything after the first slash), or one-hop names in `aliases` mapping to exact IDs.
- `effort.levels` lists unique Pi levels in increasing order; the first is the floor. Set one fewer strictly increasing numeric `thresholds`, each greater than zero and at most the last ordinal index. The example uses medium/high/xhigh.
  With probabilities, multiply each level's zero-based index by its probability and sum. Count thresholds at or below the unrounded score: 0.5 selects high, 1.5 selects xhigh on the example scale. With choice only, use the effort label and report a null score. Both roles get the same request. The nearest supported **configured** level wins (ties go higher); if none is supported the route is ineligible. A clamp is shown as requested → effective before dispatch; an unexpected host clamp fails the handoff.
- `classifier`: all protocols require integer `timeoutMs` (1–120000) and
  `maxTaskChars` (1–65536). Choose **one** protocol and its own fields:

  | `protocol` | Other fields |
  | --- | --- |
  | `pi-registry` | `ref`: exact registered classifier `provider/id`. Credentials come from Pi. |
  | `system-one` | `endpoint`, `model`, `response`: `strict-pi` or `choice-only`; exactly one of `apiKeyEnv` or `apiKeyFile`. |
  | `openai-chat-json` | `endpoint`, `model`, `output`: `json-schema` or `json-object`; exactly one of `apiKeyEnv` or `apiKeyFile`. |

  Remote endpoints are full URLs, not base URLs. Use HTTPS, or HTTP to
  `localhost`, `127.0.0.1` or `[::1]` for local deployments. URL credentials,
  queries and fragments are not accepted. `apiKeyEnv` refers to an environment
  variable by name. Alternatively, `apiKeyFile` names an absolute or `~/` path (expanded in the child). The router reads the token at request time, so rotation needs no restart. Symlinks are followed. The opened target must be a regular file owned by the child user with no group or other POSIX mode bits set (e.g. `0600`). **Extended ACLs are not inspected:** an ACL can grant access even at `0600`. Do not add ACLs to the key file. Keep the path and its target in directories you control. Store one nonempty printable ASCII token, at most 16 KiB including its optional trailing newline. Never put key material in the policy. Only configure a
  classifier you trust: the task text itself may contain sensitive information,
  even for a preview. The router only sends bounded input text and class/effort criteria, never images, history or target mappings. It does not open paths from task text or expand templates. Pi may already have folded CLI file arguments or stdin into the text **before** the router sees it; that text is not redacted.
- `onFailure`: `interactive: "ask"`, `unattended: "block"`, integer
  `maxUserRetries` (0–3). No automatic retry or fallback model.
- `quota`: omit or set `{"enabled": false}` to disable. For provider mappings, credentials and weekly settings see [Quota](quota.md).

## Minimal single-class policy

```json
{
  "version": 2,
  "classifier": {
    "protocol": "system-one", "response": "choice-only",
    "endpoint": "https://classifier.example/v1/systemone", "model": "decider",
    "apiKeyEnv": "TASK_ROUTER_KEY", "timeoutMs": 2500, "maxTaskChars": 4000
  },
  "classes": [{"id": "review", "description": "Review a change for defects", "target": "example/reviewer", "substitute": "other/reviewer"}],
  "effort": {"levels":["medium","high","xhigh"],"thresholds":[0.5,1.5]},
  "onFailure": {"interactive": "ask", "unattended": "block", "maxUserRetries": 0}
}
```
