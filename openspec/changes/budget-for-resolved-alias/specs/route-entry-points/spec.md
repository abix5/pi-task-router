## ADDED Requirements

### Requirement: Resolved primary is disclosed

When the weekly budget was evaluated for a concrete model behind an alias primary, `route_task` SHALL return that concrete `provider/id` as `resolvedPrimary` alongside the configured `primary`, and the report's weekly-budget reason suffix SHALL name the concrete provider. When no resolution happened, `resolvedPrimary` SHALL be absent and the report is unchanged.

#### Scenario: Substitution for an over-budget alias
- **WHEN** `latest/opus` resolves to `anthropic/claude-opus-5-5` and the substitute is chosen for budget
- **THEN** the header reads like `auto → latest/gpt-sol · high  (anthropic over daily budget: 7d 52% used vs 43% allowed)` and `route_task` returns `primary: "latest/opus"`, `resolvedPrimary: "anthropic/claude-opus-5-5"`

#### Scenario: Concrete primary
- **WHEN** the primary is a concrete model
- **THEN** `resolvedPrimary` is absent
