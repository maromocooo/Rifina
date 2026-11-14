# Tsundoku (example)

A fictional SwiftUI reading-log app, used as the fixture for the SwiftUI scanner and as the content of `redesign demo`.

- `Tsundoku/`, `TsundokuWidget/` — trimmed Swift sources: enough structure for the scan (views, tabs, sheets, navigation), not a buildable Xcode project.
- `.redesign/` — what an agent produces by following `redesign guide`: the inventory of the current app (32 features, 15 screens, 6 problems found) and three proposals (conservative, structural, bold).
- `.redesign/taste/` — a small taste dictionary kept in the project: five looks to avoid, two that are liked, and one screenshot (`avoid/generated-home.png`, drawn for this example). It sets `"personal": false`, so the demo looks the same whatever is in your own dictionary. Each proposal has a `taste-review.json` with the verdicts; proposal B matches one entry on purpose, to show what that looks like.

Try it:

```sh
redesign demo                                   # the viewer, on a temporary copy
redesign check --root examples/tsundoku-ios     # validation and metrics
redesign taste --root examples/tsundoku-ios     # the dictionary as an agent reads it
redesign scan --root examples/tsundoku-ios --no-write
```
