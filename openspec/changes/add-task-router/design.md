## Context

The repository contains a README, MIT license and OpenSpec scaffold, not an existing extension or API to migrate. The integration baseline is Pi 1.7.0 and Herdr 3.12.1. Pi’s `startup` reason also covers `--continue`; `input` is per prompt and `before_agent_start` is per run. Neither identifies a new assignment. Herdr, in contrast, has a call boundary before a child exists and accepts a single exact model. See Pi `docs/extensions.md` (session events and tool argument mutation), `examples/extensions/jev-router.ts:60–116`, and Herdr `docs/tools.md:196,215–231`.

## Goals / Non-Goals

Make one decision per opted-in launch attempt, outside the worker’s conversation. Keep Herdr-specific checks out of the classifier and keep class-to-worker policy out of the remote service. Preview and launch use the same resolver, but only the latter has authority to change a launch argument. No session markers, new-session command, launcher, model-selection tool, virtual provider, settings UI, fallback list or quota implementation in v1. This is a model-ID pin, not a promise of a cache hit.

## Decisions

**1. Route a tool invocation, not a session event.** In the parent, await Pi’s `tool_call` hook for the known Herdr `subagent` interface. Inspect `input.model` before any network access. Only the exact scalar `auto` opts in; a missing model preserves Herdr’s role/default precedence. Do not match another extension’s similarly named tool by shape alone. For `auto`, require a nonempty literal assignment and a fresh, nonpersistent, standalone launch (`fork: false` or a verified standalone role). Reject ambiguous origin, inherited fork mode that cannot be verified, or conflicting role pins before classification. Do not intercept resume/send or edit host configuration. Identify child contexts via the supported host launch metadata (Herdr documents the `PI_HERDR_AGENTS_SESSION` marker); disable decision entry points there, including an explicitly attempted preview. No startup, input or turn hook requests a decision. Restoring a parent does not prevent its operator from explicitly previewing or starting a *different* fresh child.

Bind task, config snapshot, cancellation and deadline to the invocation, not to shared “last decision” state. Immediately before allowing execution, check the invocation is still live and the target still eligible. Mutate **only** `event.input.model` in place; Pi does not revalidate it. Pass through `thinking`, tools, cwd/worktree, task and all other fields. On rejection return the supported tool-hook block result with a reason: throwing an exception is not a blocking contract. No call to `pi.setModel` anywhere. Reject an unresolved sentinel rather than emitting `auto`, `task:<category>` or a candidate array. A deployment using the sentinel must have the parent adapter loaded; test the host’s refusal of an unresolved sentinel before documenting compatibility. Existing explicit calls do not depend on this adapter.

**2. Use one owner-controlled settings file.** Proposed location: `task-router.json` in the user’s Pi agent directory (normally `~/.pi/agent/task-router.json`). No project-level override: checking out a repository must not redirect task text to a new endpoint. Read and validate a snapshot per explicit request so edits take effect on the next one. No implicit remote service or network probe on load. Example settings, not built-in model tiers:

```json
{
  "version": 1,
  "classifier": {"protocol": "system-one", "endpoint": "https://classifier.example/v1/systemone", "model": "decider", "response": "choice-only", "apiKeyEnv": "TASK_ROUTER_KEY", "timeoutMs": 2500, "maxTaskChars": 4000},
  "classes": [{"id": "review", "description": "Evaluate an existing change for defects", "target": "reviewer"}, {"id": "build", "description": "Implement a change", "target": "example/build"}],
  "aliases": {"reviewer": "example/latest/review"},
  "onFailure": {"interactive": "ask", "maxUserRetries": 1, "unattended": "block"},
  "quota": {"enabled": false}
}
```

Allow only finite positive bounded time/text limits and a bounded nonnegative manual retry budget. Configure failure handling within the owner’s safety limits: UI always explains and asks (cancel only once retries are exhausted); unattended always blocks. No `keep-current` launch option. Validate protocol-specific fields, duplicate/empty classes, broken mappings, plaintext credentials and unsupported policy values before sending anything. Local aliases map directly to exact IDs, never to another alias. A registered `latest/*` provider ID need not be a local alias. Split provider from ID at the **first** slash; use exact registry lookup and configured credential availability, not a probe chat request. Reject Pi virtual models that may reroute per turn. Credentials being configured is not proof of quota or future provider acceptance.

**3. Classifiers return a label, never a worker.** Core input is bounded task text, IDs/descriptions, deadline and abort signal. Return a validated class ID or a typed failure (`config`, `auth`, `timeout`, `aborted`, `unavailable`, `invalid-result`, `ineligible-target`); keep transport details out of public messages. Use bounded plain text, not resolved file references, system prompts, environment, transcripts or images. Class descriptions and the allowlisted ID map, not model-generated instructions, control selection. Configure only trusted endpoints over HTTPS (explicit local loopback HTTP for local deployments). Do not forward credentials on redirects. Explain in setup that the bounded text itself can contain sensitive information; a preview also transmits it. Diagnostics show class/target if known, adapter, elapsed time and reason, never request/response bodies or keys.

| Adapter | Request | Accepted result |
|---|---|---|
| `pi-registry` | Resolve `ref` with `ctx.modelRegistry.findOfType('classifier', provider, id)`; call `classify(model, {state:{task}, questions:{class:choiceQuestion}}, {signal})`, checking stop reason. Use registry-managed credentials. | Typed successful choice in the configured enum. No codemode or worker turn. |
| `system-one` | POST `{model,state:{task},questions:{class:{type:"choice",instructions,criteria}}}` to the configured **full** endpoint, with classifier credentials. `criteria` maps ID to description. | Parse `answers.class` of type `choice`, checking `choice` membership. `strict-pi` requires the Pi-compatible probability object; `choice-only` accepts a label without probabilities and does not fabricate scores. A Pi native provider instead appends `systemone` to its base URL; do not append twice. |
| `openai-chat-json` | POST to the configured Chat Completions endpoint with model, fixed instructions, text as data and `response_format` selected by config: enum `json_schema` or `json_object`. | Require completed non-refused `choices[0].message.content` containing a JSON object with the exact enum `classId`. No free-text parsing or retry in a weaker mode. |

Keep these adapters explicit: a proxy that forwards System One does not thereby emit Chat Completions JSON. CLIProxyAPI belongs in the README only as one deployment example; no proxy URL, token or provider alias is a package default.

**4. Separate preview, commitment and recovery.** `/route <task>` renders class and exact ID; it does not queue the task, create a session or offer “apply”. A successful opted-in spawn commits immediately without asking. On a decision failure with UI, show the cause and ask to retry this same still-live request or cancel; dismissal means cancel. Without UI return a reason to the caller before host invocation. Cancellation, session replacement, lost auth and late results cannot authorize launch. Worker failures after handoff belong to Herdr/provider; the router never reclassifies or proposes a second target automatically.

**5. Credit and reuse existing interfaces, not their switching policies.** Borrow the explicit text-only advisor/config boundary and typed classifier lookup from [`@alexeiled/pi-model-router` 0.25.0](https://unpkg.com/@alexeiled/pi-model-router@0.25.0/README.md); borrow the bounded choice question and criteria-to-label mapping from Pi’s `examples/extensions/jev-router.ts`. Do not fork the former’s background/per-turn advice or copy the latter’s virtual routing, post-edit switch or default model on failure. Credit both with version/source links in the public README. For adapted MIT source, preserve the upstream copyright and full MIT permission notice with the distributed material; the repo’s own MIT license is not a substitute.

## Risks / Trade-offs

- **One extra round trip before launch** → Bound it by a deadline; measure ordering and call counts offline, not production latency guesses. No background prefetch or cross-task cache.
- **Host drift or another extension rewriting models** → Exercise the parent hook at the real host boundary before declaring a supported pairing. Reject unknown sentinel shapes. Do not promise protection against unrelated extensions, operator changes or upstream alias retargeting.
- **Late answers, lost auth or host failures** → Recheck before handoff, discard stale results and pass one ID only. Never retry with another worker. A provider may still reject the first worker request.

## Migration Plan

Install the extension and configure a classifier and class map, preview a representative task, then opt individual parent spawn sites into `auto`. No changes to existing sessions or Herdr defaults. Roll back by removing sentinel use first, then disabling the extension. No session data needs conversion.

## Open Questions

- Which public example class set should the README lead with? **Recommendation:** use the two-class `build`/`review` example above; keep fleet-specific model tiers out of package defaults.

## Review amendment: distinguish the launch argument from the worker request

Check the parent’s full registry for normalized CLI ID collisions before handoff.
The child MUST never classify or switch models. The intended exact-request guarantee
requires a validation-only check of the actual active ID before the first prompt,
limited to a verifiably routed launch. **Blocked on the host:** Herdr 3.12.1 emits
`--model` for every child, with no per-call environment/metadata slot or exposed
router-pin provenance. An ordinary explicit pin produces indistinguishable argv.
Do not infer provenance, change another launch field, or correlate via shared
environment or names. A host channel or a revised contract requires owner approval.
