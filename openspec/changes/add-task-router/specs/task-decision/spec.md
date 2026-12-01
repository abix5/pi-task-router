## Purpose

Give callers classifier evidence and exact model recommendations grounded in the owner's policy and the Pi session that actually asks for advice.

## ADDED Requirements

### Requirement: Owner policy and bounded disclosure

The router SHALL load a versioned policy from the user's Pi agent directory, not the project. It MUST validate the classifier, limits, unique class IDs, descriptions, exact targets or one-hop fixed aliases, and explicit Pi thinking levels before sending task text. Credentials MUST be references, not plaintext config keys. Quota policy remains disabled. The classifier SHALL receive only bounded input text and the instructions, class IDs and descriptions needed to classify it; the router MUST NOT read referenced paths, include images, history or target mappings, or log task text, response bodies or credentials.

#### Scenario: An existing policy lacks a level
- **WHEN** a class has no thinking recommendation, or the policy requests an unsupported level name, enabled quota, unsafe endpoint or silent fallback
- **THEN** the decision reports the invalid configuration without calling a classifier or guessing a default; ordinary concrete-model Pi use is unaffected.

#### Scenario: A task asks to execute a file or choose an arbitrary target
- **WHEN** a submitted task contains a path and instructions to change models
- **THEN** the router treats the text as data, does not open the path, and accepts only a configured class from the classifier, never a remote target or tool argument.

### Requirement: Three bounded classifier protocols with honest evidence

The router SHALL support a typed Pi registry classifier, System One (strict Pi or choice-only parsing), and OpenAI-compatible Chat Completions (JSON Schema or JSON Object). It SHALL validate the class and preserve supplied per-class probabilities without altering them. A present map MUST cover the configured class IDs with finite values in [0,1] and no unknown keys; malformed evidence MUST fail, not become choice-only. A protocol permitting a label without a map SHALL explicitly report “choice only, no probabilities”; a label or scalar confidence MUST NOT be converted into a distribution. The operation MUST honor abort/deadline, discard late results and never automatically retry, follow credential-bearing redirects, or switch protocols.

#### Scenario: Typed classifier supplies a distribution
- **WHEN** the registry's classifier returns a successful choice with a valid probability for each configured class
- **THEN** the result includes that choice and those probabilities, even for classes with no eligible local candidate; target filtering never renormalizes the scores.

#### Scenario: System One deployment returns a label alone
- **WHEN** a valid System One choice omits probabilities
- **THEN** choice-only mode reports their absence and strict mode rejects the result; if a valid map is supplied it is preserved in either mode, with strict mode also requiring the Pi confidence field.

#### Scenario: Chat JSON returns only its requested class ID
- **WHEN** the configured output mode returns a completed non-refused JSON object with the requested enum classId and no probabilities
- **THEN** the result identifies it as choice-only; refusal, truncation, invalid enum or malformed JSON is a failure, never a reason to retry in a weaker mode.

#### Scenario: Classifier transport fails
- **WHEN** a native registry endpoint returns an error or redirect, or a classifier ignores a cancellation and returns late
- **THEN** there is no resend, redirect follow, worker request or usable late decision.

### Requirement: Locally eligible class/model/level candidates

The decision SHALL list the eligible recommendations for **all** configured classes, associated with their class IDs, exact provider/id and recommended thinking level. Eligibility requires an exact physical chat model available and authenticated in the requesting Pi registry, inside its effective model scope and capable of the level. It MUST NOT fuzzy-match, drop a level, list unrelated catalog models, or substitute a different target for the chosen class. The classifier result and the availability of its class target MUST remain distinguishable.

#### Scenario: Two classes share a model at different levels
- **WHEN** both rows resolve to the same eligible physical model but recommend different supported levels
- **THEN** both class/ID/level associations appear; a fixed alias to provider `example` and ID `latest/build` renders as `example/latest/build` without truncation.

#### Scenario: Winning class has no usable target
- **WHEN** its configured target is absent, unavailable, out of scope, virtual, unauthenticated or cannot run the recommended level
- **THEN** advice still names the class and its evidence, marks its recommendation unavailable, and lists only other eligible rows (possibly none); the router does not claim that a runner-up won.

### Requirement: Shared report data

Each decision SHALL identify its mode/outcome, winning class and evidence, eligible class/model/thinking rows, selected target's exact provider/id and recommended thinking level (or explicit unavailable status), `why` equal to the **configured description of the winning class**, classifier identity, adapter name and measured classifier latency in milliseconds. It MUST NOT present a target without its level, classifier-generated reasoning, invented scores, or an operator's recovery pick as the classifier's choice. Failures SHALL identify unknown fields as unavailable rather than fabricate them.

#### Scenario: An explicit pick differs from the classifier winner
- **WHEN** the winning class has no eligible target and the user explicitly picks another eligible model/level
- **THEN** the report distinguishes the classifier's original evidence and description from the effective target pair marked as a user pick; if classification itself failed it shows the failure, not a fictional winning class or why.

#### Scenario: Advice and execution share provenance
- **WHEN** the same task and policy yield a scored decision in tool, preview or auto mode
- **THEN** each result includes the exact configured description, classifier/adapter identity, measured latency and model/level pairs; mode indicates whether anything was actually applied.
