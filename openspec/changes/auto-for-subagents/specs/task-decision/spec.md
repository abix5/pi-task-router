## ADDED Requirements

### Requirement: Request-time remote credentials
Each remote classifier and each enabled quota source MUST declare exactly one of `apiKeyEnv` or `apiKeyFile`. File credentials SHALL be resolved at request time from an absolute or `~/` path to a private regular file owned by the current user, without exposing its contents in reports or logs.

#### Scenario: Child has no credential environment
- **WHEN** a classifier or quota request uses a configured private key file instead of an environment reference
- **THEN** it sends the current file token only in the request's bearer header, including after a key rotation.

#### Scenario: Credential source is unsafe or ambiguous
- **WHEN** both or neither credential references are configured, or the selected file is missing, empty or not private
- **THEN** no request with that credential is sent; invalid policy is rejected, classifier authentication fails closed and unavailable quota retains normal unavailable-evidence behavior.
