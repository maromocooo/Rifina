# redesign — the taste dictionary

The user keeps a dictionary of looks: the ones they do not want to see (`avoid`, their blacklist — typically "this looks AI-generated") and the ones they like (`like`, their whitelist). Each entry is a short description in their own words, tagged by platform, often with a screenshot. You design with it in mind, and you report honestly how close a proposal comes to the blacklist.

## Read it before you design

`redesign taste` prints the entries that apply to this project. Read it before the first proposal, and again when you pick the work up in a later session.

- **Avoid** entries are constraints. Each has a weight from 1 to 5. `redesign check` adds up the weights of the entries a proposal matches. At the limit (5 unless the user changed it) the proposal fails with `E_TASTE` and has to be reworked.
- **Like** entries are direction, not templates. Take the principle behind them (rhythm, density, restraint, hierarchy, tone) and apply it to this app's own content. Never reproduce a specific app's screens, name, logo or artwork. When a proposal follows some of them, list their ids in `"inspiredBy"` in `proposal.json`.
- Entries with screenshots print `image:` paths. Open the images; the words tell you what to look at in them.

The dictionary is the user's taste, not a style guide for this app. The platform's conventions and the app's subject still decide the design.

## Review every proposal against the blacklist

`redesign check` tests some entries on its own ("checked automatically": gradients, emoji used as icons and the like). The rest only a reader can judge, and that reader is you:

1. `redesign taste review <id>` lists the entries to judge and creates `.redesign/proposals/<id>/taste-review.json` with a slot for each.
2. Look at the proposal the way the user will. `redesign shot <id>` writes a PNG of every screen (it needs Chrome, Edge, Brave or Chromium on the machine); without one, read the fragments. Compare with each entry's words and screenshots.
3. For every entry, set `"match"` to `true` or `false` and write the reason in `"why"`: one concrete sentence, what on which screen. When it matches, list the `"screens"`.
4. `redesign check <id>`.

```jsonc
{
  "schema": "redesign/taste-review@1",
  "screens": { "home": "3f9a1c02de" },          // written by the tool: the revision of each screen you looked at
  "verdicts": {
    "web-in-native": { "match": false, "why": "Tab bar, push navigation and sheets throughout; no hero banner or hamburger menu." },
    "stat-tiles":    { "match": true,  "why": "Home opens with three number tiles above the reading list.", "screens": ["home"] }
  }
}
```

Judge what is on the screens, not what you meant. You wrote these mockups, which makes you a generous reviewer, so read them as a stranger would. If your environment has sub-agents, hand the review to one that did not write the proposal. When in doubt, it matches.

| code | meaning | what to do |
| --- | --- | --- |
| `E_TASTE_REVIEW` | entries without a verdict | judge them (the steps above) |
| `E_TASTE` | the score reached the limit | rework the proposal (below) |
| `W_TASTE` | some entries match, below the limit | remove those traits where you can |
| `W_TASTE_STALE` | screens changed after the review | look again, update the verdicts, then run `redesign taste review <id>` to record the new revisions |
| `W_TASTE_REVIEW` | the review file is malformed | fix the JSON |
| `W_TASTE_ENTRY` | a dictionary file is malformed | tell the user; change it only if they ask |

### Reworking after `E_TASTE`

Fix the design, not the paperwork. Change what the entry describes on the screens it names. If the same trait runs through the whole proposal, the direction is the problem, so change the direction. Then review again (steps 1–4).

Three things are never the answer: editing or removing dictionary entries, lowering weights or raising the limit, and flipping a verdict without changing the screen. If you think an entry is wrong for this app (the brand color really is violet), say so and let the user decide.

A verdict cannot overrule an automatic match. It can add one: if you see a blacklisted trait that the automatic check missed, record `"match": true` for that entry.

## When the user wants to record something

"I hate this", "put this on my blacklist", "I like how this looks", usually with a screenshot. Add an entry:

```
redesign taste add --avoid "Short title" --note "What exactly, in observable terms" --platform ios --tag layout --image path/to/shot.png
redesign taste add --like "Short title" --note "What they like about it" --platform web --image path/to/shot.png --source "where it is from"
```

- **Look at the image first**, then write the note from what is visible: the specific traits (colors, shapes, layout, type, copy), not a verdict. "Three stat tiles with a trend arrow above the list" is useful. "Looks generic" is not. Keep the user's own words when they gave a reason.
- One trait per entry. A screenshot with three problems becomes three entries.
- The id comes from the title. When the title is not in Latin script, pass `--id` with a short English name for the trait (`--id home-stat-tiles`); otherwise the entry is numbered (`avoid-3`), which says nothing when it shows up in a check.
- `--platform`: `ios`, `android`, `mobile` (both), `web`, `desktop`, `image` (generated images) or `any` (the default). Tag by where the look is a problem, not by where the screenshot came from.
- `--weight 1-5` for blacklist entries (default 2): 1 is a mild dislike, 3 a strong one, 5 means never — one match fails the proposal.
- Entries go to the user's personal dictionary, shared by all their projects. `--project` keeps one in this repository instead: for traits that only matter for this app, or to share a dictionary with a team.
- A trait that can be recognized mechanically may carry a `--detect` rule, so `check` finds it without a reviewer (format below). When unsure, leave it out: a judged entry is better than a wrong rule.
- Afterwards, show the user what you recorded (title, note, tags) so they can correct it.

Also: `redesign taste list`, `redesign taste show <id>`, `redesign taste edit <id>` (the same options as `add`, plus `--title` and `--remove-image`), `redesign taste remove <id>`, and `redesign taste init` for a starter blacklist of common signs of generated design (`--empty` for an empty dictionary).

### Entries that only have a picture

The user can also add entries without you: in the dictionary manager (`redesign taste open`, a page in their browser) and with the Chrome extension, which saves the page they are looking at. Such an entry often has a screenshot and a title but no description. `redesign taste list` marks it "no description", and the brief tells you to go by the picture.

When the user asks you to describe them, or when you meet one during a review: open the image (`redesign taste show <id>` prints its path), write what is visible in it as the note, in the user's language, and save it with `redesign taste edit <id> --note "…"`. Then tell the user what you wrote. The title may be a web page's title rather than a name for the look; offer a better one (`--title`).

## Files

```
~/.redesign/taste/              the personal dictionary (REDESIGN_TASTE_DIR moves it; REDESIGN_HOME moves all of ~/.redesign)
<project>/.redesign/taste/      the project dictionary; an entry here replaces the personal entry with the same id
  taste.json                    { "schema": "redesign/taste@1", "limit": 5 }
  avoid/<id>.json  avoid/<id>.png
  like/<id>.json   like/<id>.png
```

`"personal": false` in a project's `taste.json` makes that project ignore the personal dictionary.

```jsonc
{
  "schema": "redesign/taste-entry@1",
  "title": "Purple, indigo or pink gradients",
  "note": "What exactly to avoid (or what is liked), in observable terms.",
  "platforms": ["any"],
  "tags": ["color", "gradient"],
  "weight": 3,                                             // avoid only, 1–5
  "detect": [{ "type": "gradient", "hue": [235, 335] }],   // avoid only, optional
  "images": ["purple-gradient.png"],                       // optional; <id>.png and <id>-2.jpg next to the entry are found on their own
  "source": "where it came from",
  "added": "2026-11-14"
}
```

### Detect rules

An entry matches when any of its rules matches on any screen. Rules look at what the proposal itself contains (fragment markup, inline styles, `<style>` blocks, inline SVG gradients, `theme.css`, the theme), never at the kit.

| type | matches when | options |
| --- | --- | --- |
| `gradient` | a CSS gradient is used | `hue: [from, to]` in degrees (or `hues`, a list of ranges) limits it to gradients with a color stop in that range; `minStops`; `minSaturation` |
| `css` | a regular expression matches the styles | `pattern`, `flags` |
| `text` | a regular expression matches visible text | `pattern`, `flags`, `in` (`headings`, `buttons`, `nav`), `min` |
| `emoji` | emoji appear in visible text | `in`, `min` |
| `class` | an element with a class appears | `name`, `min` (count per screen), `within` (only inside an element with this class) |
| `theme` | a theme value matches | `key` (a color such as `accent`, or `font`, `radius`, `scheme`, `density`) with `hue`, `equals`, `min`, `max`, `minSaturation`, `minLightness` or `maxLightness`; `unlessCurrent: true` skips it when the current app's theme matches too |
