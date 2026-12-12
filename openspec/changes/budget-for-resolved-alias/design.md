# Design

## Context

pi-cliproxyapi registers each local alias as a model of a transport-less provider named after the alias prefix (`latest`) and pins the session to the concrete model on selection. `decide()` in `src/decision.ts` passes the configured primary string to `readBudget`, which splits it into provider/model for the quota bridge and for `providerBudget`'s durable state. The `pi-cliproxyapi` change `expose-alias-resolution` adds a synchronous query on `pi.events`: emit `pi-cliproxyapi:resolve-alias` with `{alias, respond}`; `respond` is called during the emit with `{provider,id}` or `null`.

## Goals / Non-Goals

**Goals:** budget and durable mode keyed by the concrete provider behind an alias; fail closed when an alias cannot be resolved.

**Non-Goals:** resolving substitutes (substitutes are never budget-checked); changing what is selected (still the alias); re-implementing pi-cliproxyapi's pattern resolution; reading pi-cliproxyapi's files.

## Decisions

- **Injected resolver.** `decide()` gets an optional `resolveAlias(ref) => {provider,id}|null`. Extension entry points (`index.ts`, `src/apply.ts`) build it from `pi.events`: emit with a `respond` that captures the first answer; no answer during the emit → `null`. Tests pass a fake. Alternative—parse the `· now …` display name—rejected by the owner as fragile.
- **When to fail.** Unresolved + provider not in `quota.source.providers` → `quota-state`. This reuses the existing failure path and recovery UX (`ask` interactive / `block` unattended). A provider that is configured but resolver returns `null` is a concrete primary and keeps today's behaviour.
- **Durable state key.** `providerBudget` keys state by the provider it is given, so passing the concrete provider makes `latest/opus` and `anthropic/claude-opus-5-5` share Anthropic's mode, which is the intended semantics.
- **Selection unchanged.** The winner remains the configured alias so pi-cliproxyapi's pin and session-binding rules still apply.

## Risks / Trade-offs

- [The pin may refresh a stale catalogue and bind a newer version than the one queried] → the family stays within one provider, and quota is per provider/account; at worst the model id passed to the bridge is one version behind. Accepted.
- [Older pi-cliproxyapi without the listener] → every alias primary fails `quota-state` while quota is configured; README states the minimum pi-cliproxyapi version. Deliver pi-cliproxyapi first.
- [Resolver throws] → treated as `null`.
