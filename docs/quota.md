# Weekly quota substitution

To opt in, replace the entire `quota` value with this [CLIProxyAPI pi-bridge example](../examples/cliproxyapi-quota.json). Set your origin, client key reference and provider mappings.

```json
{
  "source": {
    "type": "cliproxyapi-pi-bridge",
    "origin": "https://proxy.example",
    "apiKeyEnv": "PI_PROXY_KEY",
    "providers": {
      "anthropic": "claude",
      "openai": "codex"
    },
    "timeoutMs": 1000
  },
  "dailyBudgetPercent": 14.285714285714286,
  "hysteresisPoints": 3
}
```

Only the user agent policy can configure the trusted bridge origin. The router makes one cached `GET /v0/resource/plugins/pi-bridge/usage` with `X-Pi-Contract: 2` and an ordinary client bearer key from `apiKeyEnv` or `apiKeyFile` (not a management key). Map the **primary** registry provider to `claude` or `codex`; its physical model ID must be the model name accepted by that proxy. The query contains that model, mapped provider, and current Pi session ID, not task text. No refresh, redirect, retry, or admin endpoint is used.

**Single host namespace (default):** leave `quota.source.sessionPrefixes` unset, as in the bridge example. The router sends the bare Pi session ID once. The bridge resolves it if the same client key has exactly one unexpired host identity with that suffix. No namespace detection or extra setup is needed in that case.

**Multiple host namespaces:** if that key uses two identities with the same suffix, the bare ID is ambiguous even with a provider filter. Set `quota.source.sessionPrefixes` by primary registry provider to the prefix verified for that worker’s actual transport. For example, `{"openai":"header:"}` uses `session=header:<Pi session ID>` even when `providers.openai` is `codex`. The local `pi-cliproxyapi` usage cache describes accounts and windows, not the host identity used by the client key. Neither a provider name nor a cached account establishes a prefix. When affinity is unknown the router uses the conservative rule below; it never probes a second identity.

The bridge returns account windows and, when available, the account bound to this model, client key and session. A new session may have no affinity until after its first completed request. The router uses Claude’s common `seven-day` group or Codex’s duration-confirmed `7d Window`, never a family cap, five-hour floor, token count, pace or average across accounts.

Each account’s allowance accrues from **its own** `weekly reset − 7 days`: allowed percent = `dailyBudgetPercent × elapsed fractional days`. More than 3 points above allowance (by default) enters substitute mode; more than 3 below releases it. The band and its edges retain that account’s mode. A confirmed fresh new week starts in primary and is evaluated immediately; no other account can advance its reset marker or observation time.

- **Known binding:** use only the serving account’s mode, retaining it if its weekly data is stale or missing. No record means primary. A and B may legitimately choose different roles on the same snapshot.
- **Unknown binding:** use the most conservative *fresh* account record for this primary provider: any fresh substitute hold wins; otherwise primary. Expiry is bounded by both cache TTL and weekly reset. Structured results distinguish `budget.basis: "serving-account"` and `"conservative"` without identifying an account. Bridge `routing.share` estimates where new requests will go; it is not proof of a serving account and cannot override a session binding.

`task-router-account-state.json` in the Pi agent directory stores provider-scoped records under opaque account digests. One atomic write accepts all strictly newer account observations from a snapshot under a cross-process lock. Replaying a snapshot, even with alternating bindings, does not rewrite it. If upgrading from the provider-only format, the old `task-router-state.json` is left untouched: its holds cannot safely be assigned to any account. New records initialize from attributable readings. Errors reading or writing active state block the recommendation rather than discarding a hold. After a crash, confirm no writer is active before removing a leftover empty `task-router-account-state.json.lock` directory. Disabling quota bypasses this state and the source, not local eligibility.

Example header after three days, when the Anthropic build primary has used 52% against 43% allowed (wrapped on narrow screens):

```text
Auto · applied → openai/gpt-6.2-sol · high (anthropic over daily budget: 7d 52% used vs 43% allowed)
```

A fresh reading inside the band shows `(anthropic budget hold)`. Without a fresh reading the same choice shows `(anthropic budget hold: last known)`, never old numbers presented as current. An availability-driven substitution says `(primary unavailable)`. A primary recommendation has no suffix. There is no quota row or change to the existing quota footer.

The tool returns exact `primary`, `substitute`, `chosenRole` and `selectionReason` separately from `evidence` (class) and `effortEvidence`. `requested` is the classifier's effort label, common to both roles, and `effective` matches `target.thinking` when eligible. `clamp` is null unless that model required a permitted adjustment (for example `{"requested":"xhigh","effective":"high"}`).

## Alias primaries and unmapped providers

A row may name a pi-cliproxyapi alias such as `latest/opus`, which Pi lists under a transport-less provider (`latest`). Before reading the budget the router asks pi-cliproxyapi, over Pi's shared event bus (`pi-cliproxyapi:resolve-alias`), which concrete model the alias stands for now, and reads quota and the recorded provider mode for that model (for example `anthropic/claude-opus-5-5`). The decision's target is still the alias. When auto applies it, it selects the concrete model directly (an alias has no transport of its own) and shows it as `latest/opus · high = anthropic/claude-opus-5-5`. It refuses the route if that model is missing, virtual, lacks credentials or cannot run the routed level, or if the alias moved after its quota was read. A scope that lists the alias admits its concrete target, as pi-cliproxyapi's own pin does. `route_task` then returns `resolvedPrimary`, and a budget reason names the concrete provider.

With a quota source enabled, a primary whose (resolved) provider has no entry in `quota.source.providers` fails the decision with `quota-state` instead of being chosen without a budget check. When pi-cliproxyapi cannot resolve an alias (or is missing or predates the query), the alias itself is checked, so it fails whenever its literal provider (such as `latest`) is unmapped.

Known limitation: pi-cliproxyapi does not yet record a version that auto selected directly as kept. After the alias advances (for example to `claude-opus-5-6`), resuming an older auto session on the previous version may need a manual model pick if nothing else keeps that version registered.
