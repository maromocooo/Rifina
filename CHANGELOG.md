# Changelog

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
