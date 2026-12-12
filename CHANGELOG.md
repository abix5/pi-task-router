# Release notes

## Unreleased

The requested effort level is now always the label the classifier chose; effort probabilities are shown in the report only. `effort.thresholds` is deprecated and ignored (existing configs still load). **Breaking:** `route_task` no longer returns `score`, and the report no longer shows a derived score.

## 0.1.2

First launch now leaves an inactive, quota-disabled example in the user agent directory when neither file exists. `/route init` can create it later. The active policy is never created or replaced. The README is now a quickstart; detailed behaviour and setup are in `docs/`.

## 0.1.1

Auto now accepts a subagent launcher's thinking setting without overriding the router's choice. Remote classifiers and quota sources can use a private key file instead of an inherited variable. **Migration:** remote classifiers previously configured without authentication now require one of the two credential references; Pi registry authentication is unchanged.
