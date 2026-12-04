## MODIFIED Requirements

### Requirement: Generic paired policy and bounded disclosure

The router SHALL load a versioned user-only policy with unique class IDs, descriptions, exact primary `target` and `substitute` registrations, a common ordered effort scale and optional quota source. Rows MUST NOT specify thinking. It SHALL ship a six-class example without hard-coding those classes or providers. It SHALL validate the policy before transport, use credential references, bound task text and time, and send classifiers only task text, questions and criteria, never history, images, referenced files, credentials, worker IDs or quota. Diagnostics MUST omit raw task/response bodies and account identifiers.

Each remote classifier and each enabled quota source MUST declare exactly one of `apiKeyEnv` or `apiKeyFile`. For an absolute or `~/` file reference the router SHALL follow symlinks at request time, then check and read the same opened target. It MUST be a regular file owned by the current user with no group or other POSIX mode bits set. The router SHALL NOT inspect extended ACLs; operators MUST NOT add ACLs to the key file. Reports and logs MUST NOT expose the token.

#### Scenario: Example versus owner-specific registry
- **WHEN** an owner replaces the example with different class and provider IDs
- **THEN** the same router uses the new policy without code changes; legacy per-row thinking, missing substitutes or invalid effort thresholds fail before sending the task.

#### Scenario: Child has no credential environment
- **WHEN** a classifier or quota request uses a configured key file whose target passes the ownership and mode checks instead of an environment reference
- **THEN** it sends the current file token only in the request's bearer header, including after a key rotation.

#### Scenario: Credential source is unsafe or ambiguous
- **WHEN** both or neither credential references are configured, or the resolved target is missing, empty, not regular, owned by another user, or has any group or other mode bits set
- **THEN** no request with that credential is sent; invalid policy is rejected, classifier authentication fails closed and unavailable quota retains normal unavailable-evidence behavior.
