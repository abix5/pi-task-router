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
- **Selection unchanged.** The winner remains the configured alias so pi-cliproxyapi's pin and session-binding rules still apply.

## Risks / Trade-offs

- [The pin may refresh a stale catalogue and bind a newer version than the one queried] → the family stays within one provider, and quota is per provider/account; at worst the model id passed to the bridge is one version behind. Accepted.
- [Older pi-cliproxyapi without the listener] → an alias whose literal provider (e.g. `latest`) is unmapped fails `quota-state` while quota is configured; README states the minimum pi-cliproxyapi version. Deliver pi-cliproxyapi first.
- [Resolver throws] → treated as `null`.
- [Auto with alias targets] → auto's selection lock refuses pi-cliproxyapi's follow-up switch to the concrete model (pre-existing, not changed here); documented in `docs/quota.md`, owner config uses exact IDs.
