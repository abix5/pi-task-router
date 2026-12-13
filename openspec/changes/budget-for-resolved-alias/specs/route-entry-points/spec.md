## ADDED Requirements

### Requirement: Auto hands off an alias target as its concrete model

When auto applies a target that the alias resolver resolves to a concrete `provider/id`, it SHALL select that concrete model at the routed level instead of the alias, so that no follow-up model switch is needed under the selection lock. The concrete model MUST be found in the registry, have configured credentials and support the routed level; otherwise auto SHALL block the route without selecting anything. A target the resolver does not resolve SHALL be selected as named.

#### Scenario: Alias target in auto
- **WHEN** auto routes to `latest/opus` at high and the resolver answers `anthropic/claude-opus-5-5`
- **THEN** auto selects `anthropic/claude-opus-5-5` at high and the selection holds

#### Scenario: Alias resolves to an unusable model
- **WHEN** the resolved model is missing, has no credentials or cannot run the routed level
- **THEN** auto blocks the route with a reason naming the alias and selects nothing

### Requirement: Resolved primary is disclosed

When the weekly budget was evaluated for a concrete model behind an alias primary, `route_task` SHALL return that concrete `provider/id` as `resolvedPrimary` alongside the configured `primary`, and the report's weekly-budget reason suffix SHALL name the concrete provider. When no resolution happened, `resolvedPrimary` SHALL be absent and the report is unchanged.

#### Scenario: Substitution for an over-budget alias
- **WHEN** `latest/opus` resolves to `anthropic/claude-opus-5-5` and the substitute is chosen for budget
- **THEN** the header reads like `auto → latest/gpt-sol · high  (anthropic over daily budget: 7d 52% used vs 43% allowed)` and `route_task` returns `primary: "latest/opus"`, `resolvedPrimary: "anthropic/claude-opus-5-5"`

#### Scenario: Concrete primary
- **WHEN** the primary is a concrete model
- **THEN** `resolvedPrimary` is absent
