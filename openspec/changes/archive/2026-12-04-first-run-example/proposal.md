## Why

A new user must currently locate the installed package and sort through protocol details before seeing a first recommendation. Put a safe, editable example beside the intended configuration and keep the README focused on the first successful route.

## What Changes

- On startup create an inactive example when neither policy nor example exists. Offer `/route init` to request it later.
- Ship a quota-disabled six-class starter; move the bridge setup and reference material out of the quickstart. Package the linked docs in 0.1.2.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `route-entry-points`: first-run discovery and explicit example creation without activating a policy.

## Impact

Extension session startup, route command, packaged example, README, npm manifest and offline acceptance coverage. Existing owner configuration, decisions and credentials are unchanged.
