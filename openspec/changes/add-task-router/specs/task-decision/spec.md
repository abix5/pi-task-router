## Purpose

Let owners classify new work in their own terms while retaining local control over which model may execute each class of task.

## ADDED Requirements

### Requirement: Owner-defined routing configuration

The router SHALL read a versioned user configuration defining the classifier, bounded timeout and task-text limit, unique class IDs, nonempty descriptions, one target per class, optional fixed aliases and failure handling. Configuration SHALL reference credentials rather than contain key values. The router MUST reserve a disabled quota/pace slot without consulting quota or accepting an enabled policy in v1. Missing or invalid configuration MUST prevent a decision, not disable unrelated Pi usage.

#### Scenario: Owner adds a class

- **WHEN** the owner configures a `triage` class with a description and target
- **THEN** the next decision using that configuration includes `triage` and its description among the choices without requiring a code change.

#### Scenario: Policy is unusable

- **WHEN** a decision is requested with conflicting class IDs, a missing class target, an invalid timeout, an unresolved local alias, or an enabled quota policy
- **THEN** the router reports a configuration error before sending task text and makes no quota request or default selection.

### Requirement: Bounded, class-only classifier input and output

The router SHALL submit only bounded task text and classification instructions with the configured class IDs and descriptions, excluding attachments, referenced file contents, history, role prompts and worker credentials. Task text SHALL be treated as data. Only an exact configured class ID SHALL be accepted from the response; the response MUST NOT set a target, endpoint or tool argument. Diagnostics MUST omit raw task text, response content and credentials.

#### Scenario: The task asks for a different model

- **WHEN** the text refers to a file and instructs the classifier to return a provider/model ID outside the configured class enum
- **THEN** the router does not open the file, rejects such a response as invalid, and does not use it as a model ID.

### Requirement: Three explicit decision protocols

The router SHALL support a Pi registry classifier by typed provider/model lookup, a System One endpoint with selectable strict or choice-only parsing, and an OpenAI-compatible chat JSON endpoint with explicitly selected JSON Schema or JSON Object output. Each adapter MUST honor cancellation and a deadline, report transport, credential and protocol errors, and MUST NOT silently retry using a different protocol or invent confidence.

#### Scenario: Typed registry decision

- **WHEN** a configured classifier is registered as a Pi classifier model
- **THEN** the router invokes its classification API with the task and choice criteria, without invoking a worker chat model to classify it.

#### Scenario: System One responses differ across deployments

- **WHEN** a System One endpoint returns a valid `answers.class` choice with no probabilities
- **THEN** choice-only mode accepts its configured label with no confidence and strict mode rejects it; a valid strict choice with the required probabilities is accepted in strict mode.

#### Scenario: Chat response is not a decision

- **WHEN** a chat endpoint refuses, truncates, returns malformed content or supplies an unknown `classId`
- **THEN** the router reports an invalid decision even if the request used an enum schema, without issuing a second request in a more permissive mode.

### Requirement: Resolve one eligible chat target locally

The router SHALL map the class through trusted configuration to one exact, available, authenticated Pi chat registry ID. It SHALL accept fixed router aliases and exact provider-scoped IDs, including provider-published fixed aliases. It MUST NOT fuzzy-match names, accept dynamic per-request routing targets, use a host shortlist, or substitute another model on failure. An upstream alias is pinned by registered ID, not by a promise about the upstream deployment.

#### Scenario: Model ID contains a slash

- **WHEN** the selected class maps via a fixed alias to the registered chat model `example/latest/build`
- **THEN** the result is that exact string (provider `example`, model ID `latest/build`), not a display name, class name, or list of candidates.

#### Scenario: Decision succeeds but target is ineligible

- **WHEN** the target is missing, not a chat model, dynamically routed, or lacks configured authentication at handoff
- **THEN** the router reports the target error without selecting another worker.
