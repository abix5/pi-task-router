## Context
Pi validates the virtual model's advertised `thinkingLevels` before dispatch. Its route request contains the selected thinking level (not whether it was explicitly set by CLI). Remote classification and quota currently look up environment references independently.

## Goals / Non-Goals
Let any Pi-compatible launcher request auto and let a restricted child authenticate without exporting a secret. Do not widen model scope, configure spawners, change effort policy, persist credentials, or change native registry authentication.

## Decisions
Use the existing Pi level list for virtual registration, not the physical policy scale. Treat the incoming level as report metadata only, including when both levels coincide. Use a shared request-time credential reader, separate from config parsing: validate exclusive references, expand home in the child, follow symlinks on open, then inspect and read the same descriptor. Require a regular file, current-user ownership and no group or other POSIX mode bits. Reuse sanitized auth/unavailable paths.

## Risks / Trade-offs
Owners of anonymous remote classifiers must configure a credential reference. Node’s mode-bit check does not inspect extended ACLs. Operators must not add ACLs to key files and should keep the reference and target in directories they control. Opening files on demand permits rotation but unreadable files stop authenticated operations. A scoped child must have both auto and eligible physical workers; we do not bypass the launcher's scope checks.
