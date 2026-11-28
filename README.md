# redesign

Feature-first redesign of an existing app, driven by the coding agent you already use.

Open Claude Code or Codex in your app's repository (iOS, Android or web) and run `/redesign`. The agent reads the code, lists every feature and screen the app has today, and writes several structurally different redesign proposals. You review them on localhost as screen-flow diagrams made of clickable mockups, next to the app as it is now.

![A redesign proposal shown as a screen-flow diagram: thirteen phone mockups connected by transition lines, with the proposal's idea, costs and metrics beside it](docs/flow.png)

[日本語の README](README.ja.md)

## What it does differently

- **It starts from features, not from pixels.** The first output is an inventory: what the user can do, where, and what is awkward about it, each item pointing at source files. Proposals rearrange those same features.
- **No feature silently disappears.** A feature counts as placed only when an element in a mockup is marked with it. Anything a proposal leaves out must be listed as dropped, with a reason. `redesign check` fails until every proposal accounts for every feature.
- **The flow is the deliverable.** Each proposal is a map of screens and the transitions between them (push, sheet, full screen, dialog, tab), with the number of taps from launch to each feature. The current app gets the same map, so before and after are comparable.
- **It remembers what you do not want to see.** You keep a taste dictionary: looks to avoid ("this looks AI-generated") and looks you like, in your own words and with screenshots. The agent reads it before designing. Every proposal is scored against the blacklist, and one that comes too close is sent back to be reworked.
- **It runs on your agent and your subscription.** There is no API key and no hosted service. `redesign` is a small local CLI (Node.js, no dependencies) that keeps the state, tells the agent what to do next and validates what it wrote. The agent does the reading and the designing.

## Look at the result first

No agent needed. This opens the viewer on the bundled example, a fictional SwiftUI reading log with three proposals. It is written in Japanese and comes with an English translation; the language menu at the top right switches between them.

```sh
git clone https://github.com/maromocooo/redesign
cd redesign
node bin/redesign demo
```

## From zero

For a first run: from installing to picking a proposal, step by step. Other ways to install and the options are in "Install" and "Use" below.

### 1. What you need

- Node.js 20 or later (`node --version` tells you) and git
- Claude Code or Codex, signed in as you normally are (a subscription works). No API key.
- The repository of the app you want to redesign (iOS, Android or web; the stacks are listed under "What the scan understands")

### 2. Install redesign

With Claude Code alone, the plugin is the simplest way.

```sh
claude plugin marketplace add maromocooo/redesign
claude plugin install redesign@maromocooo
```

For Codex, or to have the `redesign` command in your terminal too, install the CLI and the skills instead. Run `redesign install` for each agent you use.

```sh
npm install -g github:maromocooo/redesign
redesign install claude
redesign install codex
```

One of the two is enough. With both, the same skill shows up twice.

### 3. Check it works (if you installed the CLI)

```sh
redesign --version
redesign demo
```

When the bundled example opens in your browser, you are ready. `Ctrl+C` stops it.

### 4. Ask the agent in your app's repository

Go to your app's repository and start the agent.

```sh
cd ~/src/my-app
claude
```

Then call the skill with what you want. With the plugin:

```
/redesign:start Fewer taps to log an entry
```

With the CLI and skills it is `/redesign Fewer taps to log an entry`. In Codex, start `codex` and type `$redesign Fewer taps to log an entry`.

### 5. Look at the proposals

The agent reads the code, lists the features and screens (asking at most two questions) and makes three proposals. It reads every screen, so this takes a while. At the end it gives you a URL such as `http://127.0.0.1:4747/`; open it in your browser.

### 6. Revise, choose, build

Leave comments on screens in the viewer, then have the agent revise:

```
/redesign:iterate
```

When you have chosen, have the agent build that proposal in the real code (here, proposal B):

```
/redesign:apply b
```

With the CLI and skills these are `/redesign iterate` and `/redesign apply b`; in Codex, `$redesign iterate` and `$redesign apply b`. Nothing outside `.redesign/` changes until you ask for `apply`.

### 7. Clean up

The viewer stops with this command, run in your app's repository. It also stops on its own after 8 hours with nobody viewing. With only the plugin, there is no `redesign` command in your terminal: ask the agent to stop the viewer.

```sh
redesign stop
```

`.redesign/` is plain JSON and HTML. Commit it or delete it, as you like.

### Update and remove

Update the plugin (then restart Claude Code):

```sh
claude plugin marketplace update maromocooo
claude plugin update redesign@maromocooo
```

Remove the plugin:

```sh
claude plugin uninstall redesign@maromocooo
claude plugin marketplace remove maromocooo
```

Update the CLI and skills:

```sh
npm install -g github:maromocooo/redesign
redesign install claude
redesign install codex
```

Remove the CLI and skills:

```sh
redesign uninstall claude
redesign uninstall codex
npm uninstall -g @maromocooo/redesign
```

## Install

Requires Node.js 20 or newer. The package is not on npm yet; install it from GitHub or from a checkout.

### Claude Code, as a plugin

```sh
claude plugin marketplace add maromocooo/redesign
claude plugin install redesign@maromocooo
```

The plugin brings its own copy of the CLI. Skills: `/redesign:start`, `/redesign:iterate`, `/redesign:apply`, `/redesign:taste`, `/redesign:translate`.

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

In the viewer you can click through each proposal like a prototype, see where every feature went, compare proposals with the current app in one table, leave comments on screens and pick a proposal. In the comparison table, a click on a cell opens that screen or problem in a pane on the right, so the table stays where it is. A click on a feature's name puts the screens that have it side by side, for the current app and for every proposal, with the feature outlined. A design that does not have the feature says "Not here", with the reason when one is known. Then:

```
/redesign iterate        # the agent reads your comments and revises
/redesign apply b        # only when you ask: implement proposal B in the real code
```

With the plugin these are `/redesign:iterate` and `/redesign:apply b`. Until you ask for `apply`, nothing outside `.redesign/` is changed, apart from your personal taste dictionary when you add to it.

![Comparison table: screens, average taps to core features, problems solved and where each feature lives, for the current app and three proposals. The cell that was clicked is open in a pane on the right, with the feature marked on the mockup](docs/compare.png)

![One feature across the designs: the screen that has it in the current app and in each of the three proposals, side by side, with the feature outlined and the number of taps it takes to reach. The features are listed on the left](docs/board.png)

![A selected screen opened as a clickable prototype beside the flow diagram](docs/detail.png)

## Languages

The agent writes everything in the language of your app's interface. That is the original, and it is stored once.

The language in use is shown at the top right of the viewer. Click it for the list of the others. Choosing one changes the viewer's own labels and the content together: names, descriptions, problems, proposals and the text inside the mockups.

![The language menu, open: English is in use and marked as translated, Japanese is marked as the original, and ten more languages follow](docs/languages.png)

If the content does not exist in that language yet, the viewer says so and offers to ask for a translation. Your agent does the translating, and the viewer cannot start it for you. So the viewer records the request, `redesign status` gives it to the agent as the next step, and a button copies a sentence you can paste. You can also just say it:

```
/redesign show this in English too
```

With the plugin that is `/redesign:translate en`.

![English is chosen for a project written in Japanese: a bar under the header says there is no English version yet and offers to request the translation](docs/translate.png)

The agent runs `redesign translate en`. The command hands out the text in batches and takes the translations back until nothing is left, and the viewer fills in as they arrive. A translation is one file, `.redesign/i18n/<lang>.json`, that maps each piece of original text to its translation. The same phrase is translated once, and no mockup is duplicated. After the content changes, the same command asks only for what is new.

- **Twelve languages for the viewer's own labels:** English, Japanese, Simplified and Traditional Chinese, Korean, Spanish, French, German, Italian, Brazilian Portuguese, Russian and Indonesian. The Chrome extension has the same twelve and follows Chrome's language.
- **Any language for the content.** For one outside the twelve, the labels around it stay in English.
- **Your own words stay as you wrote them.** Dictionary entries and comments are not translated.

## Your taste dictionary

Agents drift toward the same look. The taste dictionary is where you write down what you do not want to see again, and what you like, so that proposals are designed with it in mind and checked against it afterwards.

```sh
redesign taste init     # optional: a starter blacklist of common signs of generated design
redesign taste add --avoid "Number tiles on the home screen" --note "A row of streak and percentage tiles on the first screen. I came to read, not to see a report card." --platform ios --image ~/Desktop/shot.png
redesign taste add --like "One thing first" --note "The first screen has one big thing to do. Everything else is small and below it."
redesign taste list
```

Or say it to your agent in your own words ("put this screenshot on my redesign blacklist") and it writes the entry for you. With the plugin that is `/redesign:taste`.

There are two more ways in, for when you are not in a terminal:

- **The dictionary manager.** `redesign taste open` opens a page in your browser where you add, edit and delete entries, change weights and the limit, and drop or paste screenshots. It needs no project.
- **The Chrome extension** in [`extension/`](extension/README.md). Press its button on any page to save what you see, or drag a rectangle first, with the list, a title and tags. It sends the capture to the dictionary manager on this computer. When that is not running, the extension keeps what you saved and delivers it later.

![The dictionary manager: the list of entries on the left, the panel for a new entry with its screenshot on the right](docs/taste-manager.png)

- **Two lists.** `avoid` is your blacklist and `like` is your whitelist. An entry has a title, a note in your words, platform tags (`ios`, `android`, `mobile`, `web`, `desktop`, `image` or `any`) and optional screenshots.
- **Two places.** Your personal dictionary in `~/.redesign/taste/` follows you across projects. `--project` keeps an entry in the repository's `.redesign/taste/` instead. Entries are small JSON files next to their screenshots, so any tool that can write a file can add one.
- **Read before designing.** `redesign taste` prints the entries that apply to the project's platform, and the guides tell the agent to read it first. Liked looks are a direction, not a template: the agent is told not to copy another app's screens.
- **Scored afterwards.** Each blacklist entry has a weight from 1 to 5. Entries with a `detect` rule (a gradient in a hue range, emoji used as icons, a CSS pattern, a theme color and so on) are tested by `redesign check` itself. The others are judged by the agent, which has to record a verdict and a reason for every entry on every proposal. `redesign shot <id>` gives it pictures of the mockups to look at. The weights of the matched entries add up to a score.
- **Sent back when too close.** A score at the limit (5 by default, `limit` in `taste.json`) is an error: the proposal is reworked and reviewed again before it counts as done. Below the limit it is a warning. The viewer shows the score, what matched and why, for each proposal and in the comparison table, and has a page for the dictionary itself.

![The taste dictionary in the viewer: blacklist entries with their weights, notes and screenshots, and the proposals that match them](docs/taste.png)

An agent judging its own work is the weak point of this. The guide asks for a reviewer other than the author where sub-agents exist, every verdict is stored with its reason so you can read it, and a verdict cannot overrule an automatic match.

## What gets written

Everything lives in `.redesign/` in your repository. It is plain JSON and HTML, so you can read it, diff it and commit it.

```
.redesign/
  scan.json                      what the scan found (not committed)
  inventory.json                 features, current screens, transitions, problems found, your brief
  current/screens/<id>.html      wireframe of each current screen
  proposals/<id>/proposal.json   one proposal: idea, costs, theme, navigation, screens
  proposals/<id>/screens/*.html  its mockups
  proposals/<id>/taste-review.json   the agent's verdicts against your blacklist
  taste/                         this project's part of the taste dictionary
  i18n/<lang>.json               the content in another language: original text → translation
  feedback.json                  your comments and the proposal you picked
```

Your personal taste dictionary is the one thing kept outside the repository, in `~/.redesign/taste/`.

A mockup is an HTML fragment built from a small themeable kit (`redesign kit`). Two attributes carry the meaning: `data-feature="<id>"` marks where the user uses a feature, `data-goto="<screen>"` marks what leads where. The flow diagram, the clickable prototype, the coverage check and the tap counts are all derived from those.

## What `redesign check` enforces

- Every screen candidate the scan rated as likely is accounted for: as a screen, as a component, or ignored with a reason.
- Every UI feature is marked on a current screen.
- In every proposal, every UI feature is marked on a mockup or listed under `dropped` with a reason. Dropping a core feature is flagged.
- Every screen of a proposal can be reached from its entry screen.
- Every `data-goto` and `data-feature` names something that exists; typos get a suggestion.
- A proposal that has the same screens and transitions as the current app, only restyled, is flagged.
- Theme text contrast is measured (WCAG ratios).
- With a taste dictionary, every blacklist entry is tested or judged for every proposal, and a proposal whose score reaches the limit fails.

Errors come with the file, the line and a fix, written for the agent to act on.

## Commands

| command | what it does |
| --- | --- |
| `redesign status` | Where the project stands and what to do next |
| `redesign scan` | Screen candidates, transitions and hints from the code |
| `redesign guide [topic]` | Instructions for the agent: `start`, `inventory`, `proposal`, `iterate`, `apply`, `format`, `taste`, `translate` |
| `redesign kit` | Mockup kit reference: classes and icon names |
| `redesign scaffold [id]` | Start a proposal by copying an existing design (`--from current` or a proposal id) |
| `redesign check [inventory\|<id>]` | Validate; exits 1 on errors |
| `redesign open` / `redesign stop` | Start or stop the background viewer |
| `redesign feedback` | Comments left in the viewer; `redesign feedback done <id> --note "…"` closes one |
| `redesign handoff [id]` | Implementation brief for a proposal (`--out FILE`) |
| `redesign translate [lang]` | The content in another language: hands out the text to translate and saves what was filled in (`--status`, `--batch N`, `--prune`, `--remove`). Without a language: which ones exist and how complete they are |
| `redesign taste` | Your taste dictionary as the agent reads it (`--all`, `--platform web`) |
| `redesign taste init` | Create the dictionary with a starter blacklist (`--empty`, `--lang ja`, `--project`) |
| `redesign taste add` | Record a look: `--avoid` or `--like`, a title, `--note`, `--platform`, `--tag`, `--weight`, `--image`, `--source`, `--id`, `--detect`, `--project` |
| `redesign taste open` / `taste stop` | Start or stop the dictionary manager in the browser; the Chrome extension saves into it |
| `redesign taste edit <id>` | Change an entry: `--title`, `--note`, `--weight`, `--platform`, `--tag`, `--image`, `--remove-image`, `--avoid` or `--like` to move it |
| `redesign taste list` / `show <id>` / `remove <id>` | Inspect and prune the dictionary |
| `redesign taste review <id>` | Start the review of a proposal against the blacklist |
| `redesign shot <design>` | Write a PNG of every screen, for review by eye (`--screen ID`, `--scale 2`, `--lang en` for a translation). Needs Chrome, Edge, Brave or Chromium |
| `redesign install <claude\|codex>` | Install the agent skill (`--project` for this repository only) |
| `redesign mcp` | Run as an MCP server over stdio |
| `redesign demo` | Open the viewer on the bundled example |

`--root DIR` selects the project, `--json` gives machine-readable output for `scan`, `status`, `check`, `feedback`, `taste` and `translate`.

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

- The viewer binds to `127.0.0.1`, answers only requests addressed to that origin, and accepts writes only from its own pages. The one exception is the Chrome extension, which may add dictionary entries after you paste a pairing code into it.
- The extension sees a page only when you press its button, and talks only to the redesign server on this computer.
- Mockups are served with a Content Security Policy that allows no scripts and no network access. The agent writes them; they cannot run code in your browser or load anything remote.
- Nothing is sent anywhere. The tool makes no network requests.
- Source code is changed only by the `apply` step, and only when you ask for it.
- `redesign shot` starts a browser that is already installed on your machine, headless and with a throwaway profile, and points it only at the local viewer's screen pages.

## Status and limits

This is version 0.4.

- The scan is tested against small fixtures for each stack listed above, not against large real projects. Expect gaps; `redesign scan` output is a starting point.
- The workflow was developed on the bundled SwiftUI example. The Claude Code plugin is validated with `claude plugin validate` and loads with `--plugin-dir`. The Codex skill and MCP setup follow the Codex documentation but have not been run in Codex yet.
- Mockups are low-fidelity HTML at the device's real size. They show structure, content and flow. They are not a pixel-accurate rendering of native controls.
- Quality depends on the agent and the model. The checks guarantee completeness and consistency. Taste is checked only as far as you wrote it down in the dictionary.
- The taste dictionary is new in 0.2 and has not been through a full agent session yet. Its automatic rules are pattern checks on the HTML and CSS of the mockups; they do not look at a rendered picture. Everything else rests on the agent's verdicts.
- The dictionary manager and the Chrome extension are new in 0.3. Both were exercised in Chrome on Linux by script. Pressing the extension's toolbar button, which is what lets it picture the page, cannot be scripted and has not been tried by hand. There is no phone shortcut for capturing yet.
- Translation of the content is new in 0.4. It was run to the end on the bundled example, whose English version is in the repository. It has not yet been run in a Claude Code or Codex session that starts from a request made in the viewer.
- Text is translated piece by piece. A sentence that is interrupted by markup, such as a link in its middle, is translated in parts, which does not suit every language. Right-to-left languages are not laid out.
- The labels of the ten languages added in 0.4, in the viewer and in the extension, were written with an AI model and have not been reviewed by native speakers. Corrections are welcome: each language is one file in `viewer/js/locales/` and one in `extension/_locales/`.
- The starter blacklist exists in English and Japanese. What the tool says to the agent (`redesign status`, `redesign check`, the guides) is in English.
- The viewer is checked in Chrome on Linux, by script. It has not been tried in Safari or Firefox. The flicker of the screen flow that 0.4.1 fixes was reproduced there, on a generated project of 75 screens, and is gone there; it has not been checked on macOS yet.
- `redesign shot` is tested with Chrome on Linux. On macOS and Windows it looks for Chrome, Edge, Brave and Chromium in the usual places, but has not been run there.
- Tested on Linux with Node.js 20 and 22. macOS is expected to behave the same; Windows is untested.
- The example under `examples/tsundoku-ios` is a trimmed sample for the scan and the demo. It is not a buildable Xcode project.

## Development

```sh
npm install        # dev tools only; the package has no runtime dependencies
npm test           # node:test, about 150 tests (REDESIGN_TEST_SHOT=1 adds one that needs a browser)
npm run typecheck  # tsc --checkJs over src/
npm run build:icons
```

| path | contents |
| --- | --- |
| `src/scan/` | stack detectors |
| `src/core/` | project model, validation, metrics, mockup composition |
| `src/server/` | the localhost viewer server |
| `src/mcp/` | MCP server |
| `viewer/` | the viewer (plain ES modules, no build step); `viewer/js/locales/` has its labels, one file per language |
| `kit/` | the mockup stylesheet and icons |
| `playbook/` | the instructions `redesign guide` prints |
| `taste/starter/` | the starter blacklist that `redesign taste init` installs |
| `extension/` | the Chrome extension that saves pages to the dictionary |
| `skills/`, `agent/skill/` | the Claude Code plugin skills and the installable skill |

## License

Apache-2.0. Icons are from Lucide (ISC), the viewer uses the Barlow typeface (OFL 1.1); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
