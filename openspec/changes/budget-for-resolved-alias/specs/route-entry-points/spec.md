## ADDED Requirements

### Requirement: Auto hands off an alias target as its concrete model

When auto applies a target that the alias resolver resolves to a concrete `provider/id`, it SHALL select that concrete model at the routed level instead of the alias, so that no follow-up model switch is needed under the selection lock. The concrete model MUST be found under that exact identity, be a non-virtual chat model, have configured credentials and support the routed level, both before the switch and when the switch is verified; otherwise auto SHALL block the route without selecting anything. A scope that admits the alias admits its concrete target, as the pi-cliproxyapi pin would. For a budget-checked primary the handed-off model MUST be the `resolvedPrimary` whose quota was read; if the alias resolves differently at handoff, auto SHALL block and ask for a fresh route. A successful auto report SHALL disclose the dispatched concrete pair next to the alias. A target the resolver does not resolve SHALL be selected as named.

#### Scenario: Alias target in auto
- **WHEN** auto routes to `latest/opus` at high and the resolver answers `anthropic/claude-opus-5-5`
- **THEN** auto selects `anthropic/claude-opus-5-5` at high, the selection holds, and the report shows `latest/opus · high` with `= anthropic/claude-opus-5-5`

#### Scenario: Alias moves during the quota read
- **WHEN** the primary's budget was read for `anthropic/claude-opus-5-5` and the alias resolves to another model at handoff
- **THEN** auto blocks the route with a reason asking to route again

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
