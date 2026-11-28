---
name: taste
description: Record, show or apply the user's taste dictionary for rifina, their own list of looks that designs should avoid (a blacklist, typically "this looks AI-generated") and looks they like (a whitelist), each with a description, platform tags and optional screenshots. Use when the user wants to add a screenshot or a description to that blacklist or whitelist, asks what is on it, or wants a redesign proposal judged against it (for example "put this on my blacklist", "これ AI っぽいのでブラックリストに入れて", "こういう見た目が好き", "好みの辞書を見せて").
argument-hint: "[what to record, or the path of a screenshot]"
allowed-tools: Bash(rifina *)
---

# rifina — taste

The user keeps a taste dictionary: looks their designs should avoid (the blacklist) and looks they like (the whitelist). Agents read it before designing, and `rifina check` scores every redesign proposal against the blacklist. This skill records entries, shows the dictionary and reviews proposals against it.

If the `rifina` command is not found, run it as `node "${CLAUDE_PLUGIN_ROOT}/bin/rifina" <command>` instead.

Run `rifina guide taste` first. It has the commands, the file format and the review procedure, and it ends with where this user's dictionary is and how the proposals of this project score.

Then do what the user asked:

| the user wants | do |
| --- | --- |
| to record a look they dislike ("this is so AI", a screenshot of something they never want) | Look at the screenshot if there is one. Then `rifina taste add --avoid "<title>" --note "<what exactly, as seen>" --platform <where it applies> --image <file>` |
| to record a look they like | the same with `--like`; add `--source "<where it is from>"` |
| to start a dictionary | `rifina taste init` adds a starter blacklist of common signs of generated design. Pass `--lang ja` when the user writes Japanese, `--empty` when they want only their own entries |
| to see or prune it | `rifina taste list`, `rifina taste show <id>`, `rifina taste remove <id>` |
| to change an entry | `rifina taste edit <id>` with `--title`, `--note`, `--weight`, `--platform`, `--tag`, `--image`, or `--avoid` / `--like` to move it |
| to manage it by hand, or to connect the Chrome extension | `rifina taste open` opens the dictionary manager in their browser |
| descriptions for entries that only have a screenshot (saved from the browser) | `rifina taste list` marks them "no description". Look at each picture, then `rifina taste edit <id> --note "<what is visible>"` |
| a proposal judged against it | `rifina taste review <id>`, record your verdicts as the guide describes, then `rifina check <id>` |

Rules:

- Write each note from what is visible in the screenshot or what the user said: concrete traits (colors, shapes, layout, type, wording), in the user's own words where they gave them. One trait per entry.
- Keep the title and the note in the user's language. If that is not written in Latin letters, add `--id` with a short English name for the trait, for example `--id home-stat-tiles`.
- After recording, show the user the title, note, platforms and weight you saved, so they can correct them.
- Entries go to the personal dictionary in the user's home directory and apply to all their projects. Use `--project` only when they want the entry kept in this repository.
- Whitelist entries are a direction, never a template. Do not reproduce a specific app's screens, name, logo or artwork from them.
- When a proposal scores at or over the limit, change the design. Never edit the dictionary, the weights, the limit or a verdict to make `rifina check` pass.
