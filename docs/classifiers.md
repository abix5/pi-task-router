# Classifier protocols

## Pi typed registry classifier

To use a classifier registered in Pi, replace the example's `classifier` with:

```json
{"protocol":"pi-registry","ref":"example/decider","timeoutMs":2500,"maxTaskChars":4000}
```

This selects a **classifier**, not a chat model. Pi resolves its credentials;
both named choices must complete and match their configured labels. For Pi 1.7.0’s
native classifier, each call disables automatic retries and supplies a fetch
that refuses redirects. Custom registry providers are trusted extension code:
use only providers that honor these per-call options, or use a direct adapter.

## System One endpoint

One POST to the **full** `endpoint` carries one bounded task and two questions. For example, with a small custom policy:

```json
{"model":"decider","state":{"task":"Review the migration"},"questions":{"class":{"type":"choice","instructions":"Choose the deliverable","criteria":{"review":"Evaluate existing work","build":"Implement known behavior"}},"effort":{"type":"choice","instructions":"Choose effort independently","criteria":{"medium":"Known path","high":"Coupled parts"}}}}
```

```json
{"answers":{"class":{"type":"choice","choice":"review","probabilities":{"review":0.9,"build":0.1},"confidence":0.9},"effort":{"type":"choice","choice":"high"}}}
```

This mixed response is valid in `choice-only` mode. `strict-pi` requires probabilities and finite confidence on **each** answer. On either axis, a provided map must contain exactly the configured labels, every value finite in [0,1], with sum within 0.001 of 1. Maps are never normalized. Missing probabilities in permissive mode mean choice only; a missing answer is a failure, not an invitation to retry. The native registry gets the same two questions in one call. Its System One provider appends `systemone` to its **base URL** (`https://classifier.example/v1`), unlike the direct adapter.
Pi 1.7.0’s native System One transport requires probabilities and confidence for both questions. It rejects a missing answer or a choice-only wire reply before the router sees the answers, so the registry adapter reports `unavailable`, not a guessed `incomplete-answer`. Use the direct `system-one` adapter in `choice-only` mode for a permissive wire endpoint. A custom registry provider can still supply valid typed choice-only results. System One reads the two requested answer IDs and ignores unrelated question IDs; extra probability-map labels are invalid.

A CLIProxyAPI deployment with a System One plugin and path rewrite is one
possible endpoint. The adapter sends System One data, not Chat Completions data,
regardless of the proxy's internal path. No proxy is required or preconfigured.

## OpenAI-compatible Chat Completions

For a chat classifier, use a full Chat Completions URL, for example:

```json
{"protocol":"openai-chat-json","endpoint":"https://classifier.example/v1/chat/completions","model":"advisor","output":"json-schema","apiKeyEnv":"TASK_ROUTER_KEY","timeoutMs":2500,"maxTaskChars":4000}
```

`json-schema` requests strict structured output with two required enum fields: `classId` from the class IDs and `effort` from the configured levels. Choose `json-object` explicitly for services that support JSON
objects but not schemas. Both modes require a completed, non-refused JSON
answer such as `{"classId":"review","effort":"high"}` with exactly those keys. Both answers are choice-only: no probabilities or numeric effort score. Neither retries in a weaker mode, follows
redirects, or treats a reply as a worker model name.
