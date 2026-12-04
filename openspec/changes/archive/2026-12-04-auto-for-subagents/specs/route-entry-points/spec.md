## ADDED Requirements

### Requirement: Spawner-compatible auto selection
Auto SHALL advertise all Pi thinking levels and ignore the selected virtual level when choosing the concrete request's model and effort. Its report SHALL identify the ignored incoming level separately from the router's effort decision.

#### Scenario: Child starts with a scoped worker and high thinking
- **WHEN** a scoped child launches auto with `high` and submits a task file for which the router selects `medium`
- **THEN** it classifies once, sends the task only to the scoped physical worker at `medium`, and reports `requested high ignored`.
