# redesign — file format reference

Everything lives in `.redesign/` at the project root. You write the files with your normal file tools; `redesign check` validates them and tells you exactly what to fix.

```
.redesign/
  scan.json                      written by `redesign scan` (do not edit)
  inventory.json                 the app as it is today: features, screens, transitions, pain points
  current/screens/<id>.html      wireframe of each current screen
  proposals/<id>/proposal.json   one redesign proposal (ids: a, b, c, …)
  proposals/<id>/screens/<id>.html
  proposals/<id>/theme.css       optional extra CSS for that proposal
  proposals/<id>/taste-review.json   your verdicts against the user's blacklist (see `redesign guide taste`)
  taste/                         this project's part of the taste dictionary (the personal part is in ~/.redesign/taste/)
  i18n/<lang>.json               translations of the content into another language (see `redesign guide translate`)
  feedback.json                  written by the viewer (read it with `redesign feedback`)
```

Ids (features, screens, proposals) are lower-case letters, digits and hyphens: `book-detail`, `add-log`, `a`.

## inventory.json

```jsonc
{
  "schema": "redesign/inventory@1",
  "app": {
    "name": "Tsundoku",
    "summary": "One sentence: what the app is for.",
    "platform": "ios",              // ios | android | web | cross-platform | desktop
    "stack": "swiftui",
    "device": "ios",                // ios | android | ipad | android-tablet | web | web-mobile | desktop | {"width": 1024, "height": 768}
    "language": "ja",               // the language everything here is written in: UI copy, names, descriptions
    "theme": { /* Theme, approximating today's look — see below */ }
  },
  "brief": {
    "request": "The user's request, verbatim.",
    "goals": ["What a good redesign achieves"],
    "constraints": ["What must not change"],
    "proposalCount": 3
  },
  "features": [
    {
      "id": "reading-timer",
      "name": "読書タイマー",                  // short, in the app's language
      "description": "What the user can do, and what it produces.",
      "group": "記録",                         // free-form grouping for the viewer
      "importance": "core",                    // core = used in most sessions | regular | rare
      "kind": "ui",                            // ui = has a place on a screen | system = no screen of its own (notifications, widgets, sync…)
      "sources": [{ "file": "App/Views/ReadingTimerView.swift", "line": 4, "symbol": "ReadingTimerView" }]
    }
  ],
  "navigation": {                              // global navigation, if any
    "type": "tabs",                            // tabs | sidebar | topbar | drawer | none
    "items": [{ "screen": "library", "label": "本棚", "icon": "library" }],
    "persist": false                           // true = also shown on pushed screens
  },
  "entry": "library",                          // first screen after launch
  "screens": [
    {
      "id": "book-detail",
      "title": "本の詳細",
      "kind": "screen",                        // screen | sheet | cover (full-screen modal) | dialog
      "size": "large",                         // sheets only: large | medium | small
      "source": { "file": "App/Views/BookDetailView.swift", "symbol": "BookDetailView", "line": 3 },   // web: "route": "/books/[id]" · several views: "symbols": ["A", "B"]
      "summary": "What the screen is for.",
      "file": "screens/book-detail.html",      // optional; this is the default path, relative to .redesign/current/
      "image": "screenshots/book-detail.png",  // optional alternative to a wireframe
      "features": ["rating"]                   // only needed for features you could not mark in the wireframe
    }
  ],
  "transitions": [                             // only transitions with no tappable element (see data-goto)
    { "from": "library", "to": "onboarding", "type": "auto", "trigger": "初回起動時" }
  ],
  "components": ["BookRow", "RootTabView"],    // scan candidates that are parts or containers, not screens
  "ignored": [{ "symbol": "DebugMenuView", "reason": "DEBUG builds only" }],
  "painPoints": [
    { "id": "p1", "title": "記録までが遠い", "detail": "Concrete observation, with numbers when possible.",
      "severity": "high", "screens": ["book-detail"], "features": ["reading-timer"] }
  ]
}
```

Every `[high]` candidate from `redesign scan` must be accounted for: as a screen's `source.symbol` (or `source.route` for web routes), in `components`, or in `ignored`.

## proposal.json

```jsonc
{
  "schema": "redesign/proposal@1",
  "id": "b",                                   // must equal the directory name
  "name": "いま読む本が主役",                   // short, descriptive
  "tagline": "One line a user would understand.",
  "strategy": "structural",                    // conservative | structural | bold (or your own word)
  "concept": "2–4 sentences: what changes structurally, and who benefits.",
  "addresses": ["p1", "p3"],                   // painPoints ids this proposal fixes
  "tradeoffs": ["An honest cost of this direction."],
  "inspiredBy": ["calm-lists"],                // optional: ids of "like" entries in the taste dictionary this proposal follows
  "theme": { /* Theme */ },
  "navigation": { "type": "tabs", "items": [{ "screen": "home", "label": "ホーム", "icon": "home" }] },
  "entry": "home",
  "screens": [
    { "id": "home", "title": "ホーム", "kind": "screen",
      "replaces": ["library", "stats"],        // current screen ids this one takes over
      "notes": "Gestures, states, anything a mockup cannot show." }
  ],
  "transitions": [],                           // only transitions with no tappable element
  "features": {
    "dropped": [{ "id": "csv-export", "reason": "Why losing it is acceptable." }],
    "added":   [{ "id": "weekly-recap", "name": "週のふりかえり", "description": "Why it is needed." }],
    "notes":   { "book-search": "Merged into the home search field." }
  }
}
```

A proposal is valid when every `ui` feature of the inventory is either **visible in a mockup** (an element carries `data-feature="<id>"`) or listed under `features.dropped` with a reason, and every screen is reachable from `entry`.

## Theme

```jsonc
{
  "scheme": "light",                           // light | dark
  "colors": { "bg": "#f6f4ef", "surface": "#ffffff", "text": "#1b1a17", "muted": "#6f6a60",
              "accent": "#b4532a", "onAccent": "#ffffff", "border": "#e2ddd2",
              "success": "#2f7d4f", "warning": "#b7791f", "danger": "#c53030" },
  "font": "system",                            // system | rounded | serif | mono
  "radius": 12,                                // base corner radius in px
  "density": "comfortable",                    // compact | comfortable | spacious
  "css": "theme.css"                           // optional stylesheet in the design directory
}
```

Omitted values fall back to sensible defaults for the scheme. Extra color keys become CSS variables (`"accent2"` → `--rd-accent2`). `redesign check` warns when text contrast is too low.

## Screen fragments

A screen file is an **HTML fragment** — only what is inside the screen. The tool adds the document, the device frame, the status bar, the global navigation (from `navigation`) and the sheet/dialog chrome (from the screen's `kind`). Do not write `<html>`, `<head>`, `<script>`, tab bars or status bars.

```html
<header class="rd-nav is-large">
  <h1>本棚</h1>
  <button class="rd-nav-btn" data-goto="add-book" data-label="＋"><i class="rd-i rd-i-plus"></i></button>
</header>
<main class="rd-body">
  <div class="rd-search" data-feature="book-search"><i class="rd-i rd-i-search"></i>タイトルで検索</div>
  <div class="rd-list" data-feature="book-list">
    <a class="rd-row has-chevron" data-goto="book-detail" data-label="本をタップ">
      <span class="rd-thumb is-cover"></span>
      <span class="rd-row-main"><b>三体</b><small>劉慈欣</small></span>
      <span class="rd-row-end">64%</span>
    </a>
  </div>
</main>
```

Styling comes from the mockup kit — run `redesign kit` for the classes and icon names. Your own classes and inline styles are fine (not with the `rd-` prefix); put shared custom CSS in the design's `theme.css`. Mockups are static and offline: scripts, event handlers and remote URLs are blocked. Use kit placeholders (`rd-img`, `rd-thumb`, `rd-map`, `rd-chart`) or inline SVG for imagery.

### Annotations

| attribute | meaning |
| --- | --- |
| `data-feature="id [id …]"` | This element is where the user **uses** that feature: the control they operate, or the region where they see it (a list, a chart, a form). This is how coverage is verified — a feature counts as placed only if some mockup marks it. |
| `data-goto="screen-id"` | Tapping this element opens that screen. Draws the arrow in the flow diagram and makes the prototype clickable. Special values: `back`, `close`, `external`. |
| `data-transition="…"` | Optional override of how the target appears: `push` `sheet` `cover` `dialog` `replace` `tab`. Default: derived from the target screen's `kind`. |
| `data-label="…"` | Label for the arrow in the flow diagram. Default: the element's own text. Set it on icon-only buttons and on list rows (whose text is sample data, not a name for the action). |

**Where `data-feature` goes.** Ask: is the user doing it here, or still on the way? In the example above the "+" button only opens the add-book sheet, so it carries `data-goto` and nothing else; the search field inside that sheet carries `data-feature="add-search"`. Marking the button instead would make `check` report the feature one tap closer than it really is — the "taps to reach" numbers count the taps from launch to the first screen where a feature is marked. A feature offered in two places is marked in both; a whole screen that is one feature (a timer, a scanner) is marked on its outermost element.

Transitions that happen without a tap (first launch, after saving, deep link) go in `"transitions"` in the JSON with `"type": "auto"` or `"replace"`.
