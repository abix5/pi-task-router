## Purpose

Let owners route a deliverable and its effort independently, using only eligible model pairs and trustworthy remaining quota for the intended primary route.

## ADDED Requirements

### Requirement: Generic paired policy and bounded disclosure

The router SHALL load a versioned user-only policy with unique class IDs, descriptions, exact primary `target` and `substitute` registrations, a common ordered effort scale and optional quota source. Rows MUST NOT specify thinking. It SHALL ship a six-class example without hard-coding those classes or providers. It SHALL validate the policy before transport, use credential references, bound task text and time, and send classifiers only task text, questions and criteria, never history, images, referenced files, credentials, worker IDs or quota. Diagnostics MUST omit raw task/response bodies and account identifiers.

#### Scenario: Example versus owner-specific registry
- **WHEN** an owner replaces the example with different class and provider IDs
- **THEN** the same router uses the new policy without code changes; legacy per-row thinking, missing substitutes or invalid effort thresholds fail before sending the task.

### Requirement: Two independent choice answers in one operation

System One and Pi registry SHALL submit two named choice questions (`class`, `effort`) together; chat JSON SHALL request both enum answers in one completion. Both answers are required. The router SHALL verify label membership and any supplied distribution independently, preserving it without reranking or normalizing. Strict System One requires both probability maps and confidence fields; permissive modes accept missing probabilities, not malformed maps. Chat class/effort label output SHALL be explicitly choice-only. Refusal, incomplete answers, malformed evidence, timeout or cancellation MUST NOT initiate a weaker protocol, additional classifier call or worker dispatch. Native registry transport MUST NOT automatically retry or follow redirects.

#### Scenario: Evidence differs by question
- **WHEN** a permissive endpoint returns valid class probabilities but only an effort label
- **THEN** the class probabilities remain intact, effort uses its label with no score, and the router does not call again or infer effort confidence from the class answer.

#### Scenario: Only one question is answered
- **WHEN** a legacy classifier returns `class` but omits `effort`
- **THEN** the decision fails with an incomplete-answer reason; no implicit fixed level or resend is permitted.

### Requirement: Effort score, floor and visible clamp

The router SHALL interpret `effort.levels` as ordered ordinal indices starting at zero. With valid probabilities it SHALL compute the unrounded weighted sum of indices and choose the level whose lower threshold has been reached; thresholds are inclusive upward. Defaults are medium/high/xhigh with thresholds 0.5 and 1.5. Without probabilities it SHALL use the chosen label directly. All rows and both routes use the same requested level. If a model cannot run that level, it SHALL choose the nearest supported configured level at or above the policy floor, disclose requested and effective levels, and never rely on a silent Pi clamp. With no such level the route is ineligible.

#### Scenario: Boundary values and choice-only evidence
- **WHEN** the default scale produces scores 0.49, 0.5, 1.49 and 1.5
- **THEN** requested levels are medium, high, high and xhigh respectively; a choice-only `high` requests high without fabricating a numeric score.

#### Scenario: Same request on a less capable substitute
- **WHEN** xhigh is requested and the selected substitute supports high but not xhigh
- **THEN** it uses high and reports xhigh → high; a model supporting only low or off is ineligible under the default floor of medium.

### Requirement: Attributable remaining-quota substitution

Quota sources SHALL be replaceable independently of decision logic. The first adapter SHALL read the documented CLIProxyAPI pi-bridge usage contract; it MUST NOT use pace, spend, token totals or provider averages as remaining quota. For a fresh attributable primary route, ANY applicable 5h or 7d window (including a relevant model-family subcap) at or below `switchAtPercent` SHALL select the row's substitute. A held route stays substituted in the band and returns only when all applicable windows meet `returnAtPercent`, or the limiting window resets with fresh evidence and no other hold or new low window. Defaults are 15 and 20 respectively. Missing, stale, unbound/ambiguous without reliable attribution, or otherwise unknown quota SHALL select the primary for that decision, never imply full or depleted quota. Decisions SHALL NOT re-route a running worker.

#### Scenario: Thresholds differ on entry and exit
- **WHEN** the same primary account/window reports fresh remaining percentages 16, 15, 17, 19.99, then 20, with other applicable windows healthy
- **THEN** successive decisions choose primary, substitute, substitute, substitute, primary; no worker already in progress is affected.

#### Scenario: Reset and partial recovery
- **WHEN** a held weekly window resets but another applicable window still qualifies for substitution
- **THEN** the router does not return to primary; a reset timestamp alone or a stale snapshot cannot prove new headroom. Unknown evidence uses the primary without transferring a hold to another account.

#### Scenario: Window attribution matters
- **WHEN** an unrelated model family's weekly cap is low or the account to serve this model cannot be identified reliably
- **THEN** the router does not use that reading to substitute. A verified low applicable cap for the actual primary route can cause substitution even if the common weekly pool is healthy.

### Requirement: Local eligibility and explainable decision

The router SHALL distinguish class evidence, effort evidence, quota policy and model eligibility. It SHALL identify both configured exact IDs and the selected role/reason for the winning row, and expose eligible candidates across classes in the requesting Pi's available authenticated physical chat registry and effective scope. Neither classifier output nor an ineligible primary is permission to silently use another model. A policy-selected but ineligible route SHALL be visibly unavailable for advice and require explicit recovery or failure for auto. No chat probes or provider retries.

#### Scenario: Low quota selects an unavailable substitute
- **WHEN** the winning row's primary is verified low but the configured substitute is unavailable, unauthenticated, virtual, out of scope or has no permitted effort
- **THEN** advice identifies both IDs and the unusable choice; auto offers eligible explicit picks or fails. It never silently sends to the primary, another class or a weaker level below the floor.
