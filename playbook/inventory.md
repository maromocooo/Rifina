# redesign — phase 1: inventory

Goal: a complete, truthful model of the app as it is today — every feature, every screen, how screens connect, and what is wrong with the current design. Proposals are only as good as this inventory, and the user will check it against what they know about their own app.

Formats are in `redesign guide format`; mockup classes in `redesign kit`.

## 1. Scan

Run `redesign scan` (again, if you no longer have its output). It lists screen candidates with file and line, the transitions it could see (push, sheet, cover, tab…), labels found in the code, and hints about system features. Treat it as a checklist, not as the truth: it is regex-based and will miss programmatic navigation and conditional UI.

## 2. Read the code

Read, in this order:

1. the app entry point and the navigation container (tab bar, router, nav graph);
2. every `[high]` and `[medium]` candidate — one read per file, the whole file;
3. whatever those reference that looks like a screen the scan missed (coordinators, routers, deep-link handlers, feature flags);
4. models and services only as far as needed to understand a feature or to write realistic sample data.

Skip dependencies, generated code, tests and build output. While reading, note for each screen: what the user can see and do, which element leads where, and what looks awkward.

## 3. Settle the brief

Record what the user asked for in `brief.request` (verbatim), plus any goals and constraints they stated, and `proposalCount` if they gave a number (default 3). If the request is a bare "redesign this" and the user is available, ask at most two short questions: what bothers them most about the current app, and what must not change. If they are not available, proceed and say in your summary which assumptions you made.

## 4. Write `.redesign/inventory.json`

**Features** — a feature is something the user can do or see that they would notice was missing. Name each in the app's own words.

- Right size: "本を検索して追加" is a feature; "search text field" is a widget; "library management" is too broad. A typical app has 15–40.
- Split when two things can be used independently (add by barcode / add by search / add manually).
- Include destructive and maintenance actions (delete, export, reset, sign out) and settings — these are the ones redesigns lose.
- Include `"kind": "system"` features that have no screen of their own: notifications, widgets, background sync, deep links, Shortcuts, watch app. The scan's HINTS section points at them.
- `importance`: `core` = part of the main loop, used in most sessions (usually 2–5 features); `rare` = setup, maintenance, edge cases; everything else `regular`.
- `sources`: the file and line where the feature is implemented.

**Screens** — one entry per distinct screen: full screens, sheets, full-screen covers, and dialogs that carry real choices. Simple alerts and confirmation dialogs belong to their parent screen; mention them in its `summary`. Set `source` (symbol or route) on every screen.

**Navigation** — if the app has a tab bar, sidebar or similar, describe it in `navigation` and do not draw it in the wireframes. A navigation container (e.g. `RootTabView`) is not a screen: list it under `components`.

**Accounting for the scan** — every `[high]` candidate ends up as a screen's `source.symbol`/`source.route`, in `components` (reusable parts, containers), or in `ignored` with a reason (debug-only, dead code).

## 5. Reconstruct the current screens

For each screen write `.redesign/current/screens/<id>.html`: a faithful, low-fidelity reconstruction from the code.

- Reproduce the real structure: the same sections, rows, buttons and labels, in the same order. Do not improve anything — this is the "before" picture.
- Use the app's real labels and plausible sample data derived from its models.
- Mark every feature where the user uses it: `data-feature="<id>"` on the control they operate or the region where they see it. A button that only opens the screen where the feature lives is not that place (see "Where `data-feature` goes" in `redesign guide format`).
- Mark every element that navigates: `data-goto="<screen id>"`; give list rows and icon-only buttons a `data-label` so the arrow reads well. Transitions with no tappable element (first-launch onboarding, auto-advance) go in `"transitions"` in the JSON.
- Set `app.theme` to approximate the current look (accent color from the scan, light/dark, system font) so the "before" is recognizable.

If the user has screenshots, a screen may use `"image"` instead of a fragment; then list its features in the screen's `"features"` array.

## 6. Diagnose

Run `redesign check inventory`. Besides errors it prints metrics; use them. Then write `painPoints` — specific, observable problems, each tied to screens or features:

- core features that take too many taps or are buried in a detail screen;
- screens doing too many unrelated jobs, or several screens doing one job;
- the same action offered in different ways in different places;
- features with no visible entry point, dead ends, modal-on-modal chains;
- navigation items that hold almost nothing while others overflow;
- departures from the platform's conventions that cost the user effort.

State facts ("logging a session takes 3 taps and starts in the book detail screen"), not taste ("looks dated"). Add what the user told you bothers them. 3–8 pain points is typical.

## 7. Check until clean

Run `redesign check inventory` and fix everything it reports:

- `E_SCAN_UNACCOUNTED` — a candidate is missing: add it as a screen, a component, or an ignored entry.
- `E_FEATURE_UNPLACED` — a `ui` feature is not marked on any screen: add `data-feature`, or make it `system` if it truly has no UI.
- `E_GOTO` / `E_FEATURE_ID` — a typo in an annotation; the message suggests the nearest id.
- `W_UNREACHABLE` — no transition leads to a screen: you probably missed a `data-goto`.

When it passes, continue with `redesign status`. If the user asked to review the inventory first, run `redesign open` and let them look at the "Current" map before you design anything.
