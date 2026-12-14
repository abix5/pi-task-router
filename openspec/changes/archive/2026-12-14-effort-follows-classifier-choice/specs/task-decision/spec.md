## RENAMED Requirements

- FROM: `### Requirement: Effort score, floor and visible clamp`
- TO: `### Requirement: Effort choice, floor and visible clamp`

## MODIFIED Requirements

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
