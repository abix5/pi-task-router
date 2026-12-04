## ADDED Requirements

### Requirement: Inactive first-run example

Previously startup did not write configuration files. On session start the extension SHALL publish a complete, private (0600) `task-router.example.json` in Pi's user agent directory only if neither it nor `task-router.json` exists. The example SHALL contain six described classes, an effort scale, illustrative classifier settings and disabled quota. It MUST NOT become the active policy or replace any file. Failure to publish MUST NOT prevent startup.

#### Scenario: First and subsequent starts
- **WHEN** a session successfully creates the example
- **THEN** only an interactive TUI displays one short copy-and-edit hint; subsequent starts leave both files untouched, and unattended modes never display the hint.

#### Scenario: Configured user requests an example
- **WHEN** the user runs `/route init`
- **THEN** the command creates the example if missing, even with an active policy, reports its path on success or if already present, and neither classifies a task nor replaces the user's files.

#### Scenario: Concurrent or unwritable startup
- **WHEN** publication races another writer or cannot finish
- **THEN** startup continues without a partial example, overwritten destination or success hint from a failed writer.
