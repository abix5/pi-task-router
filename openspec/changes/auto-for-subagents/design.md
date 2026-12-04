## Context
Pi validates the virtual model's advertised `thinkingLevels` before dispatch. Its route request contains the selected thinking level (not whether it was explicitly set by CLI). Remote classification and quota currently look up environment references independently.

## Goals / Non-Goals
Let any Pi-compatible launcher request auto and let a restricted child authenticate without exporting a secret. Do not widen model scope, configure spawners, change effort policy, persist credentials, or change native registry authentication.

## Decisions
Use the existing Pi level list for virtual registration, not the physical policy scale. Treat the incoming level as report metadata only, including when both levels coincide. Use a shared request-time credential reader, separate from config parsing: validate exclusive references, expand home in the child, open without following a final symlink, inspect the open descriptor and reject non-owner access or non-regular files before reading. Reuse sanitized auth/unavailable paths.

## Risks / Trade-offs
Owners of anonymous remote classifiers must configure a credential reference. Opening private files on demand permits rotation but unreadable files stop authenticated operations. A scoped child must have both auto and eligible physical workers; we do not bypass the launcher's scope checks.
