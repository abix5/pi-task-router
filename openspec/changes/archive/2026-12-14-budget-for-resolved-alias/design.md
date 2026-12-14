# Design

## Context

pi-cliproxyapi registers each local alias as a model of a transport-less provider named after the alias prefix (`latest`) and pins the session to the concrete model on selection. `decide()` in `src/decision.ts` passes the configured primary string to `readBudget`, which splits it into provider/model for the quota bridge and for `providerBudget`'s durable state. The `pi-cliproxyapi` change `expose-alias-resolution` adds a synchronous query on `pi.events`: emit `pi-cliproxyapi:resolve-alias` with `{alias, respond}`; `respond` is called during the emit with `{provider,id}` or `null`.

## Goals / Non-Goals

**Goals:** budget and durable mode keyed by the concrete provider behind an alias; fail closed when an alias cannot be resolved.

**Non-Goals:** resolving substitutes (substitutes are never budget-checked); changing what is selected (still the alias); re-implementing pi-cliproxyapi's pattern resolution; reading pi-cliproxyapi's files.

## Decisions

- **Injected resolver.** The budget reader (`budgetReader`) takes a `resolveAlias(ref) => {provider,id}|null`; `decide()` is unchanged. Each extension instance builds its own resolver over its own `pi.events` (`busResolver(() => pi.events)`) and passes it to both the advisory (`registerRouter`) and auto (`autoResolver`) readers, so two hosts in one process never answer from each other's bus. The emit's `respond` captures the first answer (an explicit `null` is authoritative); answers are validated against the policy's exact-reference grammar. Tests pass a fake. Alternative—parse the `· now …` display name—rejected by the owner as fragile.
- **When to fail.** The budgeted provider (resolved, or the literal primary's when unresolved) not in `quota.source.providers` → `quota-state`. This reuses the existing failure path and recovery UX (`ask` interactive / `block` unattended). A provider that is configured but resolver returns `null` is a concrete primary and keeps today's behaviour.
- **Durable state key.** `providerBudget` keys state by the provider it is given, so passing the concrete provider makes `latest/opus` and `anthropic/claude-opus-5-5` share Anthropic's mode, which is the intended semantics.
- **Decision target unchanged; auto hands off the concrete model.** The decision's target stays the configured alias. Auto then resolves it again and selects the concrete model directly (an alias has no transport, and the selection lock would refuse pi-cliproxyapi's follow-up switch), with full physical eligibility (identity, non-virtual chat, auth, level, unscoped availability) before and after the switch; a budget-checked primary must hand off exactly the reference whose quota was read.

## Risks / Trade-offs

- [The pin may refresh a stale catalogue and bind a newer version than the one queried] → the family stays within one provider, and quota is per provider/account; at worst the model id passed to the bridge is one version behind. Accepted.
- [Older pi-cliproxyapi without the listener] → an alias whose literal provider (e.g. `latest`) is unmapped fails `quota-state` while quota is configured; README states the minimum pi-cliproxyapi version. Deliver pi-cliproxyapi first.
- [Resolver throws] → treated as `null`.
- [Auto skips pi-cliproxyapi's binding record] → a version auto selected directly is not recorded as kept by pi-cliproxyapi; after the alias advances, a resumed session on that version may need a manual pick if nothing else keeps it registered. Follow-up.
- [Recovery dialog lists alias pairs] → labels/eligibility are the alias's, not the concrete model's; a pick the concrete model cannot run is blocked at handoff. Follow-up.
