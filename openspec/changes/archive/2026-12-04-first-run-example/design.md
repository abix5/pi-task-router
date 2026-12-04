## Context

The active policy is read on demand. Pi provides its user directory and a session-start callback with the UI mode.

## Goals / Non-Goals

Make the shipped example discoverable without writing active configuration, contacting any service or changing the router's decisions.

## Decisions

- Use session start for UI-aware setup. Reserve the exact trimmed command argument `init`; other tasks still preview.
- Stage the packaged bytes in a private temporary location in the destination directory; publish using a no-clobber hard link. Check active and example directory entries, including dangling links. Notify only the writer that published the example.
- Separate the opt-in bridge fragment from the starter; ship the reference alongside a short install/configure/use path.

## Risks / Trade-offs

Filesystems that cannot create hard links cannot provision the example. Startup is best effort; explicit init reports failures and the packaged example remains available for manual copying.
