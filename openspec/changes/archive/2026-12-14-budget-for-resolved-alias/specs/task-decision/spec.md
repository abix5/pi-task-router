## ADDED Requirements

### Requirement: Weekly budget follows the concrete model behind an alias primary

When a quota source is configured and the winning row's primary is locally eligible, the router SHALL, before reading the weekly budget, ask the alias resolver on the shared extension event bus (`pi-cliproxyapi:resolve-alias`) which concrete `provider/id` the primary currently stands for. If it answers with a concrete model, the router SHALL read the weekly budget and the durable provider mode for that concrete provider and model, exactly as if that model were the primary. If it answers `null` or nothing answers, the router SHALL use the primary as configured. When the provider of the model being budgeted (resolved or configured) is not a configured quota provider, the decision SHALL fail with reason `quota-state` and no worker is dispatched. The resolution MUST NOT change the selected target: on primary selection the router selects the configured alias. Without a configured quota source the router SHALL NOT query the resolver for budget evaluation (auto's handoff of an alias target is specified separately).

#### Scenario: Alias primary over budget
- **WHEN** the build row's primary is `latest/opus`, the resolver answers `anthropic/claude-opus-5-5`, and Anthropic's fresh weekly usage exceeds the allowance plus hysteresis
- **THEN** the router reads quota for provider `anthropic` and model `claude-opus-5-5`, records Anthropic's substitute mode, and selects the row's substitute with reason `weekly-budget`

#### Scenario: Alias primary within budget
- **WHEN** the resolver answers `anthropic/claude-opus-5-5` and Anthropic is in primary mode
- **THEN** the router selects `latest/opus` itself at the requested effort

#### Scenario: Alias does not resolve
- **WHEN** the primary is `latest/opus`, `latest` is not a configured quota provider, and the resolver answers `null` or is not installed
- **THEN** the decision fails with `quota-state`; it neither selects the primary without a budget check nor substitutes silently

#### Scenario: Concrete primary
- **WHEN** the primary is `anthropic/claude-opus-5-5` and the resolver answers `null`
- **THEN** the budget check is unchanged from current behaviour
