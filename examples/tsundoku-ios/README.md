# Tsundoku (example)

A fictional SwiftUI reading-log app, used as the fixture for the SwiftUI scanner and as the content of `redesign demo`.

- `Tsundoku/`, `TsundokuWidget/` — trimmed Swift sources: enough structure for the scan (views, tabs, sheets, navigation), not a buildable Xcode project.
- `.redesign/` — what an agent produces by following `redesign guide`: the inventory of the current app (32 features, 15 screens, 6 problems found) and three proposals (conservative, structural, bold).

Try it:

```sh
redesign demo                                   # the viewer, on a temporary copy
redesign check --root examples/tsundoku-ios     # validation and metrics
redesign scan --root examples/tsundoku-ios --no-write
```
