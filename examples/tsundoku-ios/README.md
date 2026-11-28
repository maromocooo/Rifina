# Tsundoku (example)

A fictional SwiftUI reading-log app, used as the fixture for the SwiftUI scanner and as the content of `rifina demo`.

- `Tsundoku/`, `TsundokuWidget/` — trimmed Swift sources: enough structure for the scan (views, tabs, sheets, navigation), not a buildable Xcode project.
- `.rifina/` — what an agent produces by following `rifina guide`: the inventory of the current app (32 features, 15 screens, 6 problems found) and three proposals (conservative, structural, bold).
- `.rifina/taste/` — a small taste dictionary kept in the project: five looks to avoid, two that are liked, and one screenshot (`avoid/generated-home.png`, drawn for this example). It sets `"personal": false`, so the demo looks the same whatever is in your own dictionary. Each proposal has a `taste-review.json` with the verdicts; proposal B matches one entry on purpose, to show what that looks like.

Try it:

```sh
rifina demo                                   # the viewer, on a temporary copy
rifina check --root examples/tsundoku-ios     # validation and metrics
rifina taste --root examples/tsundoku-ios     # the dictionary as an agent reads it
rifina scan --root examples/tsundoku-ios --no-write
```
