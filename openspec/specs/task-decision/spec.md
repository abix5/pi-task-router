# task-decision Specification

## Purpose
Let owners route a deliverable and its effort independently, using only eligible model pairs and the intended primary provider’s weekly budget and local availability.

## Requirements

### Requirement: Generic paired policy and bounded disclosure

The router SHALL load a versioned user-only policy with unique class IDs, descriptions, exact primary `target` and `substitute` registrations, a common ordered effort scale and optional quota source. Rows MUST NOT specify thinking. It SHALL ship a six-class example without hard-coding those classes or providers. It SHALL validate the policy before transport, use credential references, bound task text and time, and send classifiers only task text, questions and criteria, never history, images, referenced files, credentials, worker IDs or quota. Diagnostics MUST omit raw task/response bodies and account identifiers. A legacy `effort.thresholds` key SHALL be accepted and ignored without validation; it MUST NOT influence any decision.

Each remote classifier and each enabled quota source MUST declare exactly one of `apiKeyEnv` or `apiKeyFile`. For an absolute or `~/` file reference the router SHALL follow symlinks at request time, then check and read the same opened target. It MUST be a regular file owned by the current user with no group or other POSIX mode bits set. The router SHALL NOT inspect extended ACLs; operators MUST NOT add ACLs to the key file. Reports and logs MUST NOT expose the token.

#### Scenario: Example versus owner-specific registry
- **WHEN** an owner replaces the example with different class and provider IDs
- **THEN** the same router uses the new policy without code changes; legacy per-row thinking, missing substitutes or an invalid effort level list fail before sending the task.

#### Scenario: Legacy effort thresholds
- **WHEN** a policy still contains `effort.thresholds`, whether well-formed or not
- **THEN** the policy loads, the key has no effect on the requested level, and a policy without the key loads the same way.

#### Scenario: Child has no credential environment
- **WHEN** a classifier or quota request uses a configured key file whose target passes the ownership and mode checks instead of an environment reference
- **THEN** it sends the current file token only in the request's bearer header, including after a key rotation.

#### Scenario: Credential source is unsafe or ambiguous
- **WHEN** both or neither credential references are configured, or the resolved target is missing, empty, not regular, owned by another user, or has any group or other mode bits set
- **THEN** no request with that credential is sent; invalid policy is rejected, classifier authentication fails closed and unavailable quota retains normal unavailable-evidence behavior.

### Requirement: Two independent choice answers in one operation

System One and Pi registry SHALL submit two named choice questions (`class`, `effort`) together; chat JSON SHALL request both enum answers in one completion. Both answers are required. The router SHALL verify label membership and any supplied distribution independently, preserving it without reranking or normalizing. Strict System One requires both probability maps and confidence fields; permissive modes accept missing probabilities, not malformed maps. Chat class/effort label output SHALL be explicitly choice-only. Refusal, incomplete answers, malformed evidence, timeout or cancellation MUST NOT initiate a weaker protocol, additional classifier call or worker dispatch. Native registry transport MUST NOT automatically retry or follow redirects.

#### Scenario: Evidence differs by question
- **WHEN** a permissive endpoint returns valid class probabilities but only an effort label
- **THEN** the class probabilities remain intact, effort uses its label with no score, and the router does not call again or infer effort confidence from the class answer.

#### Scenario: Only one question is answered
- **WHEN** a legacy classifier returns `class` but omits `effort`
- **THEN** the decision fails with an incomplete-answer reason when the adapter receives the partial answers, or `unavailable` if the host has already converted the malformed reply to an undifferentiated error; no implicit fixed level or resend is permitted.

### Requirement: Effort choice, floor and visible clamp

The router SHALL interpret `effort.levels` as an ordered scale whose first entry is the floor. The requested level SHALL be the effort label the classifier chose, whether or not it supplied probabilities. Effort probabilities SHALL be preserved as evidence for reporting only; the router MUST NOT derive the requested level, or any numeric score, from them. All rows and both routes use the same requested level. If a model cannot run that level, it SHALL choose the nearest supported configured level at or above the policy floor, disclose requested and effective levels, and never rely on a silent Pi clamp. With no such level the route is ineligible.

#### Scenario: Choice wins over a close distribution
- **WHEN** the classifier answers `xhigh` with probabilities xhigh 0.50, high 0.49, medium 0.01
- **THEN** the requested level is xhigh, and the probabilities are reported unchanged.

#### Scenario: Boundary values and choice-only evidence
- **WHEN** the classifier's effort probabilities would have produced scores 0.49, 0.5, 1.49 or 1.5 under the former thresholds, or it answers `high` without probabilities
- **THEN** each requested level equals the classifier's chosen label regardless of the distribution, and a choice-only `high` requests high without fabricating a numeric score.

#### Scenario: Same request on a less capable substitute
- **WHEN** xhigh is requested and the selected substitute supports high but not xhigh
- **THEN** it uses high and reports xhigh → high; a model supporting only low or off is ineligible under the default floor of medium.

### Requirement: Daily budget for the primary provider's weekly window

A replaceable quota source SHALL supply fresh attributable weekly data or report unknown. The CLIProxyAPI pi-bridge adapter SHALL read the documented usage contract for the **primary** route's provider and relevant serving account, without using the substitute's quota, provider averages, unrelated subcaps, five-hour windows, token totals or burn-rate estimates. For a valid current seven-day window the router SHALL compute `allowed = dailyBudgetPercent × ((now − (resetTime − 7 days)) / 1 day)` and `used = 100 × (1 − remainingFraction)`, using continuous elapsed days, percentages and unrounded values. The default daily budget SHALL be `100/7` and the default hysteresis SHALL be 3 percentage points. `used > allowed + hysteresisPoints` selects substitute mode; `used < allowed − hysteresisPoints` selects primary; inside the band **including either edge** retains mode. A confirmed fresh reset starts a new week in primary and applies the same test to its data. Invalid/stale or missing evidence SHALL NOT imply a reset or mode change.

#### Scenario: Advance through the week
- **WHEN** three days have elapsed with defaults and the primary provider has used 52% of its weekly quota
- **THEN** the router compares 52% to approximately 42.86% allowed, enters substitute mode and can display 52% vs 43%; a later reading within the band does not send it back to primary.

#### Scenario: One client key uses multiple host session namespaces
- **WHEN** a trusted source policy configures a host session prefix for the primary registry provider and the client key has used two host identities with the same Pi session ID suffix
- **THEN** the single bridge query names the configured exact primary identity and uses only its bound account; without a binding or with an ambiguous bare identity there is no known serving account. The fallback uses only fresh, individually attributable account records for the primary provider.

#### Scenario: Serving accounts with overlapping weeks
- **WHEN** another session supplies a fresh attributable reading for the same primary provider but a different, overlapping seven-day window
- **THEN** the router applies both thresholds to that account’s own usage and elapsed allowance, retaining that account’s own mode inside the band. Overlap alone is neither stale evidence nor confirmation of a new week.

#### Scenario: Strict edges and reset
- **WHEN** an exact-fixture daily budget of 14% has accrued for 3 days with a 3-point band
- **THEN** 45% and 39% used both retain the existing mode, more than 45% enters substitute mode, and less than 39% enters primary mode. A fresh new window releases the old week's hold unless its own data already breaches the upper edge.

### Requirement: Durable provider mode independent of the session

Each account’s mode, snapshot timestamp/expiry and reset marker SHALL survive restarts in private local state keyed by primary registry provider and opaque account identity. Only a strictly newer valid weekly observation for that account SHALL advance its record. One atomic batch per provider snapshot SHALL preserve unrelated records under concurrent access. A known binding uses only that account’s record, retaining it on stale/unknown readings (primary if absent). Without a binding any fresh substitute record for the primary provider takes precedence; otherwise choose primary. Records past TTL or weekly reset MUST NOT authorize conservative fallback. No background change SHALL switch a concrete session.

#### Scenario: Multiple sessions reuse the same bridge snapshot
- **WHEN** the same snapshot is evaluated in different processes with alternating bindings to over- and under-budget accounts
- **THEN** each account receives its own stable result; together their fresh records require at most one atomic write and a replay changes neither mode nor record.

#### Scenario: Reset cannot be masked by another account
- **WHEN** account A enters substitute mode, B reports an in-band reading with a later reset, and then A reports an adjacent new week with no usage
- **THEN** A immediately returns to primary and B keeps its own mode and reset marker.

#### Scenario: Restart during a budget hold
- **WHEN** another process sees the same bound account with stale telemetry after restart
- **THEN** the account retains its recorded mode; other accounts, providers and pinned sessions are unaffected.

#### Scenario: Concurrent provider updates
- **WHEN** two Pi instances record transitions for different providers at nearly the same time
- **THEN** a third process reads both intact; older observations cannot undo a newer transition. No credentials or raw account IDs are stored.

### Requirement: Local availability and generic substitution

The router SHALL first test the winning row's primary in the requesting Pi (exact ID, physical chat model, available auth, effective scope and permitted effort). If unavailable, it SHALL choose the same-row substitute with reason `primary-unavailable` without changing quota mode. If available, it SHALL choose the substitute only when that primary provider is in substitute mode. Both roles MUST pass the same eligibility checks and use the same requested effort; a disclosed permitted clamp is allowed. A chosen but unusable substitute MUST NOT lead to a silent fallback, cross-row reroute or provider retry. Advice SHALL identify both configured roles, class and effort evidence, effective choice, reason and locally eligible candidates; auto SHALL require explicit recovery or fail when the configured choice cannot run.

#### Scenario: OpenAI-primary review with missing auth
- **WHEN** the shipped review row wins and `openai/gpt-6.2-sol` is missing, out of scope or lacks auth, while `anthropic/claude-opus-5-5` is eligible
- **THEN** the router selects the Anthropic substitute at the same requested effort with the unavailability reason, without changing either provider's persisted mode. If OpenAI is available, only **OpenAI's** budget mode governs that row.

#### Scenario: Substitute itself cannot run
- **WHEN** primary unavailability or the primary provider's budget mode calls for a substitute that is also ineligible
- **THEN** advice identifies both IDs and the failure; auto asks for an eligible explicit pick or fails unattended, without attempting a worker call.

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
