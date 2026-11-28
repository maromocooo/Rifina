# Changelog

## 0.5.0 — 2026-11-28

### Changed

- **redesign is now called rifina.** The old name is taken by many other projects. The command, the npm package and the Claude Code plugin are `rifina`; the skills are `/rifina` (`/rifina:start` and so on in the plugin) and `$rifina` in Codex; the repository is `maromocooo/rifina`. Environment variables start with `RIFINA_`, the MCP tools with `rifina_`. The word "redesign" stays where it means a redesign.
- A project's files are in `.rifina/`, the personal dictionary in `~/.rifina/`.

### Carried over from redesign

- The first `rifina` command in a project renames its `.redesign/` to `.rifina/`, and the first one that needs the personal dictionary renames `~/.redesign/` to `~/.rifina/`, with a line saying so. When both folders exist, nothing is moved.
- `rifina install claude` and `rifina install codex` remove the skill installed under the old name, if it is the one redesign wrote.
- Mockups, inventories, proposals, translations and dictionary entries written by redesign load as they are; the kit's `rd-` classes are unchanged.
- The viewer keeps its language and other settings saved under the old name.

## 0.4.1 — 2026-11-14

### Added

- **One feature across the designs.** In the comparison, a click on a feature's name lays that feature out side by side: for the current app and for every proposal, the screen that has it, with the feature outlined and the number of taps it takes to reach. A design that does not have the feature says "Not here", with what is known about why: the proposal dropped it and gave a reason, only another proposal adds it, or it is a system feature that has no screen. Meanwhile the table becomes the list of features on the left, and the arrows in the header step through it. A design that has the feature on several screens offers them as a choice, and a click on a mockup opens it in the pane, where it can be used.
- **Rows for what proposals add.** The comparison lists the features that proposals add (`features.added`) in a group of their own, with their screen and taps in the proposals that have them.
- A feature that is marked when a mockup opens is scrolled into view when it sits outside the visible part of the screen.

### Fixed

- **Flicker in the screen flow of large projects.** The whole diagram was one layer, and the browser kept it at the largest size it had been zoomed to. With 75 screens, zooming in to 160% and back took about 560 MB of tile memory, where Chrome stopped, and most of the page stayed undrawn: the diagram, and the panels and the bar around it. Scrolling drew them again and lost them again, which is the flicker. The diagram is now moved by scrolling and drawn at the size it has on screen. The same steps take about 100 MB and leave nothing undrawn, also with Chrome held to 256 MB (reproduced and measured in Chrome on Linux). Panning, zooming, dragging, the keys and touch work as before, except that the diagram can no longer be moved completely out of sight.
- The outline around a marked feature was cut off inside lists and cards that clip their content.
- The page was one pixel wider than the window while no pane was open.
- `redesign status` no longer says that the user wants another language when a translation has only fallen behind the content.

## 0.4.0 — 2026-11-14

### Added

- **Content in other languages.** The content of a project (features, problems, proposals, the text inside the mockups) is written once, in the language of the app, and can be shown in any other. `redesign translate <lang>` hands the agent the text in batches and saves what it filled in to `.redesign/i18n/<lang>.json`: a map from each piece of original text to its translation, with optional overrides for one design or one screen. The same phrase is translated once, and no mockup is duplicated. `--status`, `--batch N`, `--prune` and `--remove` manage a translation.
- **Asking from the viewer.** Choosing a language the content does not exist in shows a bar that offers to request the translation. The request is recorded in the project, `redesign status` gives it to the agent as a next step, and the viewer has a sentence to copy for the agent. A language that is partly translated shows its progress, and the rest as it was written.
- **Language menu.** The top right of the viewer shows the language in use. A click lists the others with their state: original, translated, or how far along. One choice sets the viewer's own labels and the content together.
- **Ten more languages** for the viewer's labels and for the Chrome extension: Simplified and Traditional Chinese, Korean, Spanish, French, German, Italian, Brazilian Portuguese, Russian and Indonesian, next to English and Japanese. Chinese, Japanese and Korean text is set in the typefaces of its own language.
- **A pane in the comparison.** A click on a cell of the comparison table opens that screen, feature, problem or design in a pane on the right instead of leaving the table. The table keeps its place, the pane leads back through what was opened, and "Open in the screen flow" still makes the jump.
- `redesign shot --lang <code>` pictures the mockups in a translation, to see whether the words fit.
- `redesign check` warns (`W_LANGUAGE`) when `app.language` is missing, is not a language code, or names a language of another script than the descriptions are written in. Translation rests on that name, and `redesign translate` says so instead of answering that the content is already in that language.
- `redesign guide translate`, the `/redesign:translate` plugin skill and the MCP tool `redesign_translate`.
- The bundled example comes with an English translation.

### Changed

- The row of numbers in a design's panel no longer overflows. The tiles are as wide as their content needs, the "of N" part of a number is small, long labels wrap between words, and the row becomes two by two when four do not fit.
- The guides tell the agent to write everything in the app's own language (`app.language` in the inventory). Another language is a translation, never a second set of files.
- The popup of the Chrome extension moves its two links to a line of their own when the words of a language are too long for one.

## 0.3.0 — 2026-11-14

### Added

- **Dictionary manager.** `redesign taste open` opens a page in the browser for the personal taste dictionary: add, edit and delete entries, change weights, platforms, tags and the limit, drop or paste screenshots, search and filter. It runs without a project; `redesign taste stop` ends it. The "Taste" page of a project's viewer has the same controls and can also write to the project's dictionary.
- **Chrome extension** (`extension/`, loaded unpacked). Saves the visible part of the current tab, or an area you drag, as a dictionary entry. It talks only to the redesign server on this computer, needs a pairing code from the dictionary manager, and may only add entries. What it cannot deliver waits in the extension.
- `redesign taste edit <id>` changes an entry: words, weight, platforms, tags, pictures, or the list it is on.
- Entries without a description are marked in `redesign taste list` and in the manager, so an agent can write the description from the picture.
- MCP: `redesign_taste` gained the actions `edit` and `open`.

### Changed

- `REDESIGN_HOME` moves everything redesign keeps for the user (`~/.redesign/`); `REDESIGN_TASTE_DIR` still moves the dictionary alone.

## 0.2.0 — 2026-11-14

### Added

- **Taste dictionary.** A personal list of looks to avoid (a blacklist) and looks you like (a whitelist), each with a note, platform tags and optional screenshots. It lives in `~/.redesign/taste/` and, per project, in `.redesign/taste/`.
  - `redesign taste` prints it for the agent to read before designing; `taste init`, `taste add`, `taste list`, `taste show`, `taste remove`, `taste review` and `taste path` manage it.
  - `redesign check` scores every proposal against the blacklist. Entries with a `detect` rule (gradients by hue, CSS and text patterns, emoji, class counts, theme values) are tested automatically; the others need a recorded verdict and reason from the agent in `proposals/<id>/taste-review.json`.
  - New diagnostics: `E_TASTE` (score at the limit: rework the proposal), `E_TASTE_REVIEW` (entries not judged yet), `W_TASTE`, `W_TASTE_STALE`, `W_TASTE_REVIEW`, `W_TASTE_ENTRY`.
  - A starter blacklist of fourteen common signs of generated design, in English and Japanese.
  - `"inspiredBy"` in `proposal.json` links a proposal to liked looks.
- `redesign shot <design>` renders every screen to a PNG with an installed Chromium-family browser, so a design can be reviewed by eye.
- Viewer: a score block in each proposal's panel, a row in the comparison table, and a page that shows the dictionary.
- `redesign guide taste`, the `/redesign:taste` plugin skill, and the MCP tools `redesign_taste` and `redesign_shot`.
- The bundled example has a project dictionary and reviews for its three proposals.

### Changed

- Screen revisions no longer depend on line endings.
- `redesign status` names the taste review as the next step when it is the only thing a proposal still needs.

## 0.1.0 — 2026-11-11

Initial release: scan, inventory, proposals, the localhost viewer with screen-flow diagrams, comments, handoff, the Claude Code plugin, the installable skill for Claude Code and Codex, and the MCP server.
