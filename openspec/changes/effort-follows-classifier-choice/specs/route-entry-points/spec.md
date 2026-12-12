## MODIFIED Requirements

### Requirement: Visible classifier report

After every auto decision or `/route` preview the router SHALL present one report of its outcome. The card SHALL fit 80 terminal columns, show the selected `provider/id · effective level`, winning class and runners-up with percentages, effort percentages (all three by default) when available and the effort label the classifier chose, then classifier/adapter and measured latency. Missing evidence SHALL be explicitly labeled choice-only for the corresponding question; the router MUST NOT compute or show a derived effort score. The header SHALL show a short reason suffix **only on actual substitution**: primary unavailability, verified weekly usage vs elapsed allowance, or retained budget mode. It MUST NOT present stale evidence as a fresh threshold crossing. There SHALL be no quota line. A clamped level MUST show the requested → effective change. Preview SHALL NOT imply a switch. `route_task` SHALL return the same decision structured, including both configured model IDs, the chosen role and reason, both evidence sets, eligible candidates and levels, and no derived effort score. Print/JSON/RPC SHALL emit one concise sanitized stderr line per decision without changing tool-result/stdout or run-failure channels.

#### Scenario: Over budget versus unavailable
- **WHEN** a build task at high effort uses its OpenAI substitute because the Anthropic primary is over budget
- **THEN** the header can read `auto → openai/gpt-6.2-sol · high  (anthropic over daily budget: 7d 52% used vs 43% allowed)`, wrapping to fit. A substitution caused by a missing primary instead says `(primary unavailable)`; primary selection has no suffix or quota line.

#### Scenario: Install from the shipped package and restart Pi
- **WHEN** an owner installs the packaged module using its README, copies `examples/task-router.json` to the documented Pi agent directory, supplies the configured credential references and restarts Pi
- **THEN** `route_task`, `/route` and the selectable auto model load without development flags; the shipped six rows, common effort scale and CLIProxyAPI weekly budget settings load, and a later restart preserves recorded provider mode.

#### Scenario: Independent labels and scoreless effort
- **WHEN** a permissive classifier supplies class probabilities but only an effort label, and the model needs an effort clamp
- **THEN** the report shows actual class percentages, the effort choice and explicit absence of probabilities, and the requested/effective change; it never draws a synthetic chart or reports a fake score.

#### Scenario: Unattended report
- **WHEN** an unattended decision completes or fails
- **THEN** one sanitized router line on stderr identifies outcome, pair if known, evidence or its absence, classifier and latency if known; normal tool results, RPC frames and run errors retain their own channels.

#### Scenario: Effort line shows probabilities and the chosen label
- **WHEN** the classifier answers `xhigh` with effort probabilities medium 1%, high 49%, xhigh 50%
- **THEN** the effort line shows those percentages and `→ xhigh`, with no score.
