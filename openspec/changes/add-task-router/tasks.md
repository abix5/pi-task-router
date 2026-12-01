# Tasks

## 1. Owner configuration and offline decision harness

- [x] 1.1 Scaffold a public MIT TypeScript Pi extension with an offline Node test runner, fake classifier, fake registry and counted fake chat worker. Record ordered events by call/session ID, distinguish parent, decision and worker requests, and prohibit external network access. Verify: `node --experimental-strip-types --test` discovers the tests; loading the extension with no config or Herdr produces zero requests and does not change the current model.
- [x] 1.2 Implement and document the versioned user config in the Pi agent directory. Verify: the documented example loads; duplicate IDs, blank descriptions, missing targets, alias cycles, plaintext keys, incompatible adapter fields, unsafe endpoints, invalid bounds, enabled quota and silent-fallback policies fail before transport. A project-local shadow file cannot change the endpoint.
- [x] 1.3 Build the shared class-only decision and exact target resolver. Verify: capture bounded input containing only task text and class criteria; a referenced file is never opened. Test one-hop alias resolution including a namespaced `latest/*` ID, unchanged exact IDs, unknown labels, missing auth, non-chat and dynamic targets; assert zero worker and quota calls and no task, response body or secret in diagnostics.

## 2. Decision adapters

- [x] 2.1 Add the Pi typed registry adapter and its configuration example. Verify: a stub registry records `findOfType('classifier', …)` and one `classify` with the configured choice criteria and signal; missing classifier, abort and unsuccessful stop reason return failures without a worker call.
- [x] 2.2 Add the System One adapter, documenting full endpoint vs native Pi base URL and the optional CLIProxyAPI deployment example. Verify: an offline transport checks URL, auth reference, request fields and a single POST; strict and choice-only fixtures pass in their respective modes, missing probabilities fail strict parsing, and choice-only returns no invented confidence. Nonmember labels, bad shape, timeout and HTTP auth errors fail without protocol fallback.
- [x] 2.3 Add the OpenAI-compatible Chat Completions adapter and document its two explicit output modes. Verify: offline fixtures assert enum schema vs JSON Object requests and parse valid content in each; cover refusal, truncation, malformed JSON, invalid enum, HTTP failure and cancellation. Assert no alternate protocol request or credential-bearing redirect.
- [x] 2.4 Add public acknowledgments for the versioned `@alexeiled/pi-model-router` advisor interface and Pi `jev-router.ts` choice interface. Verify: README links identify both sources and distinguish omitted switching behavior; inspect packaged files for the required upstream MIT notices for any adapted material.

## 3. Operator preview and failure handling

- [x] 3.1 Register `/route <task>` in operator contexts against the shared decision operation. Document the task-text disclosure and the difference between preview and dispatch. Verify: a preview in an existing session prints the expected class/ID, with zero worker calls, child launches and model changes; empty input prints usage with zero classifications. No `/route-new`, launcher or settings command is registered.
- [x] 3.2 Implement shared cancellation, deadline and user-visible failure outcomes. Verify: UI timeout shows a reason and asks; dismissal/cancel does not dispatch, and an explicitly selected retry respects the budget and uses the same assignment. Headless failure returns a reason, not success; no automatic retry. Confirm late completion after cancellation cannot apply even if the adapter ignores abort.

## 4. Parent prelaunch adapter

- [x] 4.1 Gate the hook to the supported Herdr fresh standalone `subagent` opt-in. Verify: ordinary or omitted models, explicit pins, `task:` arguments, unrelated tools, resume/send, persistent work and forks keep their original payloads without classification; unsupported `auto` (including ambiguous inherited mode) is blocked before classifier and launch. In a marked child context neither preview nor a tool invocation classifies.
- [x] 4.2 Apply the live call’s resolved ID to `event.input.model` in place after checking eligibility; document parent setup, explicit opt-in, and rollback order. Verify: a host-boundary capture sees exactly the expected ID before execution with all other fields unchanged. Exercise concurrent calls returning out of order, stale results after parent replacement, and auth loss at handoff. With UI ask on a recoverable error; headless return a blocking reason and zero launches; cancelled/stale calls never dispatch.

## 5. Offline integration acceptance

- [x] 5.1 Run the supported Pi/Herdr pairing with instrumented decisions and a counted fake chat provider. Verify: one parent classification precedes Herdr receiving one exact model, which precedes the first worker request; later turns use that ID, child classifications and router model setter calls stay zero. Simulate worker failure: no alternative child/model is tried. With adapter absent, prove an unresolved `auto` cannot launch a default worker before declaring the pairing supported.
- [x] 5.2 Exercise actual Pi lifecycle paths using temporary session fixtures and the same counters. Verify: plain `pi`, `/new`, `-c`/`--continue`, `--resume`, `--session`, existing `--session-id`, fork, reload, tree rewind, persistent reuse and restart before first flush each cause **zero classifications and zero router model changes** absent explicit opt-in. Include ordinary prompts, manual or CLI-pinned models, RPC input and unrelated slash commands; distinguish normal user-requested chat from any extra router-induced worker request.
- [x] 5.3 Run the complete offline suite and smoke-load the packaged extension in an isolated Pi agent directory. Verify: `node --experimental-strip-types --test` passes without live service credentials; documented `/route` works with a fake provider without Herdr, and the opted-in Herdr path works with the same sample policy when Herdr is present.

## 6. Independent review corrections

- [x] 6.1 Reject normalized launch ID collisions. Verify: the real pairing blocks before Herdr and neither child model receives a request.
- [ ] 6.2 Validate an authenticated router pin in the child before first prompt, without classification or model switching. Verify: different child cwd/registry cannot dispatch a fuzzy match; ordinary children remain unaffected. Blocked: Herdr 3.12.1 has no per-launch router provenance channel.
- [x] 6.3 Respect the effective parent model scope. Verify: preview and prelaunch reject out-of-scope targets, including at handoff.
- [x] 6.4 Bound recovery dialogs and require known operator capability. Verify: unattended RPC fails closed without a dialog; a silent interactive dialog expires.
- [x] 6.5 Disable native classifier resends and redirect following. Verify: actual Pi transport receives one request after a 500 and refuses redirects.
- [ ] 6.6 Enforce live-call recheck in tests. Verify: mutating task, fork or persistence during classification never launches.
- [ ] 6.7 Document print-mode failure semantics. Verify: actual failed preview writes its reason to stderr but Pi exits zero without dispatch.
