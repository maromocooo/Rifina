# redesign

Feature-first redesign of an existing app, driven by the coding agent you already use.

Open Claude Code or Codex in your app's repository (iOS, Android or web) and run `/redesign`. The agent reads the code, lists every feature and screen the app has today, and writes several structurally different redesign proposals. You review them on localhost as screen-flow diagrams made of clickable mockups, next to the app as it is now.

![A redesign proposal shown as a screen-flow diagram: thirteen phone mockups connected by transition lines, with the proposal's idea, costs and metrics beside it](docs/flow.png)

[日本語の README](README.ja.md)

## What it does differently

- **It starts from features, not from pixels.** The first output is an inventory: what the user can do, where, and what is awkward about it, each item pointing at source files. Proposals rearrange those same features.
- **No feature silently disappears.** A feature counts as placed only when an element in a mockup is marked with it. Anything a proposal leaves out must be listed as dropped, with a reason. `redesign check` fails until every proposal accounts for every feature.
- **The flow is the deliverable.** Each proposal is a map of screens and the transitions between them (push, sheet, full screen, dialog, tab), with the number of taps from launch to each feature. The current app gets the same map, so before and after are comparable.
- **It runs on your agent and your subscription.** There is no API key and no hosted service. `redesign` is a small local CLI (Node.js, no dependencies) that keeps the state, tells the agent what to do next and validates what it wrote. The agent does the reading and the designing.

## Look at the result first

No agent needed. This opens the viewer on the bundled example, a fictional SwiftUI reading log with three proposals:

```sh
git clone https://github.com/maromocooo/redesign
cd redesign
node bin/redesign demo
```

## Install

Requires Node.js 20 or newer. The package is not on npm yet; install it from GitHub or from a checkout.

### Claude Code, as a plugin

```sh
claude plugin marketplace add maromocooo/redesign
claude plugin install redesign@maromocooo
```

The plugin brings its own copy of the CLI. Skills: `/redesign:start`, `/redesign:iterate`, `/redesign:apply`.

### Claude Code or Codex, as a CLI plus a skill

```sh
npm install -g github:maromocooo/redesign   # or, in a checkout: npm install -g .
redesign install claude                     # adds /redesign to Claude Code
redesign install codex                      # adds $redesign to Codex
```

Add `--project` to install the skill into the current repository (`.claude/skills/` or `.agents/skills/`) instead of your home directory.

### Any MCP client

The same commands are available as MCP tools, for agents without shell access or skills:

```sh
claude mcp add redesign -- redesign mcp
codex mcp add redesign -- redesign mcp
```

## Use

In your app's repository, start your agent and say what you want:

```
/redesign logging a reading session takes too many taps; keep the data model as it is
```

The agent then works through four steps. It is a long run: it reads the source of every screen and writes one small HTML file per screen for the current app and for each proposal.

1. **Scan.** `redesign scan` lists screen candidates, transitions and system features it can see in the code.
2. **Inventory.** The agent reads the code and writes `.redesign/inventory.json` plus a wireframe of every current screen. It asks you at most two questions.
3. **Proposals.** Three by default: a conservative one, a structural one and a bold one. Each has its own navigation, screens and look.
4. **Review.** `redesign open` starts the viewer and the agent summarizes the proposals.

In the viewer you can click through each proposal like a prototype, see where every feature went, compare proposals with the current app in one table, leave comments on screens and pick a proposal. Then:

```
/redesign iterate        # the agent reads your comments and revises
/redesign apply b        # only when you ask: implement proposal B in the real code
```

With the plugin these are `/redesign:iterate` and `/redesign:apply b`. Until you ask for `apply`, nothing outside `.redesign/` is changed.

![Comparison table: screens, average taps to core features, problems solved and where each feature lives, for the current app and three proposals](docs/compare.png)

![A selected screen opened as a clickable prototype beside the flow diagram](docs/detail.png)

## What gets written

Everything lives in `.redesign/` in your repository. It is plain JSON and HTML, so you can read it, diff it and commit it.

```
.redesign/
  scan.json                      what the scan found (not committed)
  inventory.json                 features, current screens, transitions, problems found, your brief
  current/screens/<id>.html      wireframe of each current screen
  proposals/<id>/proposal.json   one proposal: idea, costs, theme, navigation, screens
  proposals/<id>/screens/*.html  its mockups
  feedback.json                  your comments and the proposal you picked
```

A mockup is an HTML fragment built from a small themeable kit (`redesign kit`). Two attributes carry the meaning: `data-feature="<id>"` marks where the user uses a feature, `data-goto="<screen>"` marks what leads where. The flow diagram, the clickable prototype, the coverage check and the tap counts are all derived from those.

## What `redesign check` enforces

- Every screen candidate the scan rated as likely is accounted for: as a screen, as a component, or ignored with a reason.
- Every UI feature is marked on a current screen.
- In every proposal, every UI feature is marked on a mockup or listed under `dropped` with a reason. Dropping a core feature is flagged.
- Every screen of a proposal can be reached from its entry screen.
- Every `data-goto` and `data-feature` names something that exists; typos get a suggestion.
- A proposal that has the same screens and transitions as the current app, only restyled, is flagged.
- Theme text contrast is measured (WCAG ratios).

Errors come with the file, the line and a fix, written for the agent to act on.

## Commands

| command | what it does |
| --- | --- |
| `redesign status` | Where the project stands and what to do next |
| `redesign scan` | Screen candidates, transitions and hints from the code |
| `redesign guide [topic]` | Instructions for the agent: `start`, `inventory`, `proposal`, `iterate`, `apply`, `format` |
| `redesign kit` | Mockup kit reference: classes and icon names |
| `redesign scaffold [id]` | Start a proposal by copying an existing design (`--from current` or a proposal id) |
| `redesign check [inventory\|<id>]` | Validate; exits 1 on errors |
| `redesign open` / `redesign stop` | Start or stop the background viewer |
| `redesign feedback` | Comments left in the viewer; `redesign feedback done <id> --note "…"` closes one |
| `redesign handoff [id]` | Implementation brief for a proposal (`--out FILE`) |
| `redesign install <claude\|codex>` | Install the agent skill (`--project` for this repository only) |
| `redesign mcp` | Run as an MCP server over stdio |
| `redesign demo` | Open the viewer on the bundled example |

`--root DIR` selects the project, `--json` gives machine-readable output for `scan`, `status`, `check` and `feedback`.

## What the scan understands

The scan is a regex-based pre-pass that gives the agent a checklist. It does not replace reading the code, and it will miss programmatic navigation and conditional UI.

| platform | stack | what it picks up |
| --- | --- | --- |
| Apple | SwiftUI | views, `TabView` and `Tab`, `NavigationLink`, `navigationDestination`, sheets, full-screen covers, popovers, `NavigationSplitView`, titles, the app entry, widgets |
| Apple | UIKit | view controllers, push / present / show, storyboard scenes and segues, the root view controller |
| Android | Jetpack Compose | composables, Navigation Compose routes (string and type-safe), navigation bar items, bottom sheets, dialogs |
| Android | Views | activities, fragments, navigation graphs, the manifest |
| Cross-platform | Flutter | widgets, `Navigator`, named routes, go_router, bottom sheets, dialogs |
| Cross-platform | React Native | Expo Router, React Navigation |
| Web | file-based routers | Next.js (app and pages), Nuxt, SvelteKit, Astro, Remix |
| Web | route tables | React Router, Vue Router, Angular Router |
| Web | static sites | HTML pages and their links |

It also reports what tends to get lost in a redesign: declared permissions and capabilities, notification and widget targets, deep links, notable frameworks and packages.

## Safety

- The viewer binds to `127.0.0.1`, answers only requests addressed to that origin, and accepts writes only from its own pages.
- Mockups are served with a Content Security Policy that allows no scripts and no network access. The agent writes them; they cannot run code in your browser or load anything remote.
- Nothing is sent anywhere. The tool makes no network requests.
- Source code is changed only by the `apply` step, and only when you ask for it.

## Status and limits

This is version 0.1.

- The scan is tested against small fixtures for each stack listed above, not against large real projects. Expect gaps; `redesign scan` output is a starting point.
- The workflow was developed on the bundled SwiftUI example. The Claude Code plugin is validated with `claude plugin validate` and loads with `--plugin-dir`. The Codex skill and MCP setup follow the Codex documentation but have not been run in Codex yet.
- Mockups are low-fidelity HTML at the device's real size. They show structure, content and flow. They are not a pixel-accurate rendering of native controls.
- Quality depends on the agent and the model. The checks guarantee completeness and consistency, not taste.
- Tested on Linux with Node.js 20 and 22. macOS is expected to behave the same; Windows is untested.
- The example under `examples/tsundoku-ios` is a trimmed sample for the scan and the demo. It is not a buildable Xcode project.

## Development

```sh
npm install        # dev tools only; the package has no runtime dependencies
npm test           # node:test, about 100 tests
npm run typecheck  # tsc --checkJs over src/
npm run build:icons
```

| path | contents |
| --- | --- |
| `src/scan/` | stack detectors |
| `src/core/` | project model, validation, metrics, mockup composition |
| `src/server/` | the localhost viewer server |
| `src/mcp/` | MCP server |
| `viewer/` | the viewer (plain ES modules, no build step) |
| `kit/` | the mockup stylesheet and icons |
| `playbook/` | the instructions `redesign guide` prints |
| `skills/`, `agent/skill/` | the Claude Code plugin skills and the installable skill |

## License

Apache-2.0. Icons are from Lucide (ISC), the viewer uses the Barlow typeface (OFL 1.1); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
