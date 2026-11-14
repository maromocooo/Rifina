# redesign — phase 2: one proposal

Goal: a complete alternative design for the same app — a different way to organize and present the features in the inventory — as a set of screen mockups that connect into a flow. You write one proposal at a time and run `redesign check <id>` after each.

Formats are in `redesign guide format`; mockup classes in `redesign kit`. If the inventory is not in your context, read `.redesign/inventory.json` now.

## Make the proposals genuinely different

Spread the proposals across a spectrum, so the user gets a real choice. With three:

| strategy | what it does | typical result |
| --- | --- | --- |
| `conservative` | Keeps the navigation the user knows. Fixes the pain points with the smallest structural change. | Same top-level structure; core actions surfaced earlier; redundant screens merged. Cheapest to build. |
| `structural` | Reorganizes around what people come to do, not around the data model. | New top-level navigation; features regrouped by task; fewer, more purposeful screens. |
| `bold` | Rethinks the primary interaction. One strong idea, followed through. | A different entry experience (single timeline, one-screen dashboard, action-first home…). Highest risk, clearest point of view. |

With other counts, cover the range (2: conservative + bold; 4+: add distinct structural ideas). If the brief restricts the range ("keep the tab bar"), honor it and vary within it. Two proposals with the same screens and navigation but different colors are one proposal — `check` warns about this.

Each proposal also gets its own visual direction (theme), chosen to suit its idea and the app's subject — not a random palette. Keep text contrast readable; `check` measures it.

If the user has a taste dictionary (the project facts below say so), read it now with `redesign taste`: the looks on its blacklist are off the table for every proposal, and the looks they like are a direction to take, not screens to copy.

## Method

Work in this order; steps 1–4 are thinking, not files.

1. **Core loop first.** Take the `core` features. From the entry screen they should be visible or one tap away. Decide what the user sees the moment the app opens.
2. **Group by task.** Sort all features into the few things people come to do. Those groups become the top-level navigation or the sections of a home screen. Maintenance and settings go deep; nothing is hidden behind an unlabeled gesture only.
3. **Choose the navigation model** that fits the groups and the platform (below).
4. **Write the feature map before any mockup**: a list of `feature id → screen id` covering every `ui` feature. If a feature has no good home, the structure is wrong — fix the structure rather than dropping the feature. Dropping is allowed only with a reason the user could accept, and core features are never dropped without asking.
5. **Write `proposal.json`**: name, tagline, strategy, concept, `addresses` (pain point ids), `tradeoffs`, theme, navigation, entry, screens (with `replaces`).
6. **Write the fragments**, entry screen first, then outward. Mark `data-feature` and `data-goto` as you go, following your feature map.
7. **`redesign check <id>`** and fix until it passes.
8. **Taste review**, when there is a dictionary: `redesign taste review <id>`, judge the proposal against the blacklist as `redesign guide taste` describes, and check again.

Shortcut for a conservative proposal: `redesign scaffold <id> --from current` copies the current screens as a starting point; then merge, move and rewrite. For anything structural or bold, start from a blank directory so the old structure does not anchor you.

## Platform conventions

- **iOS**: tab bar with 2–5 destinations, each a place rather than an action; push for hierarchy, sheet for a self-contained task (create, edit, pick), cover for immersive modes; large titles on top-level screens; primary creation as a top-bar button or a prominent button in the content; destructive actions confirmed.
- **Android**: navigation bar (3–5), top app bar with a left-aligned title, FAB for the primary creation action, bottom sheets for secondary choices.
- **Web / desktop**: persistent sidebar or top bar; content width used for master–detail or dashboards instead of deep push chains; dialogs for short tasks, dedicated pages for long ones.
- Touch targets at least 44 px; one primary action per screen; the same action looks and sits the same everywhere.

Depart from a convention only when the proposal's idea needs it, and say so in `tradeoffs`.

## Mockup rules

- A fragment contains only the screen's own content. The tab bar, status bar and sheet chrome are added from the JSON.
- Realistic content in the app's language: the labels found in the code, sample data that could be real. Keep it consistent across screens (the same book has the same title everywhere).
- Every screen must be reachable: some element on another screen carries `data-goto` to it, or a `transitions` entry explains how it opens. Modal screens need a way out (`data-goto="close"`).
- `data-feature` goes where the user uses the feature, not on a button that leads there (that one gets `data-goto`). A feature offered in two places is marked in both. Marking a feature earlier than it really is makes the tap counts lie — and the user will compare them.
- Use `replaces` to say which current screens each new screen takes over; it drives the comparison and the handoff.
- `notes` hold what a static mockup cannot show: gestures, empty and error states, what happens after an action.
- Unchanged screens: copy the file from `.redesign/current/screens/` (or another proposal) instead of rewriting it; fix ids if they changed.
- Keep fragments compact (15–50 lines). Put CSS shared by several screens in the proposal's `theme.css`.

## Check and move on

`redesign check <id>` must report no errors:

- `E_COVERAGE` — a feature is not placed: add it to a mockup (preferred) or drop it with a reason.
- `E_UNREACHABLE` — a screen has no way in.
- `E_GOTO` / `E_FEATURE_ID` — typo; see the suggestion.
- `E_TASTE_REVIEW` — blacklist entries are waiting for your verdict: `redesign taste review <id>`.
- `E_TASTE` — the proposal is too close to the user's blacklist: rework the design (`redesign guide taste`), do not argue with the score.
- `W_SAME_STRUCTURE`, `W_CONTRAST`, `W_DROP_CORE`, `W_TASTE` — read and act on these; they are about quality, not syntax.

Look at the metrics line (screens, taps to core features) and compare with the current app: if the numbers did not improve, reconsider the structure before polishing. Then run `redesign status` for the next step.

If your environment can run sub-agents in parallel, you may give each proposal to one, with: the path to `.redesign/inventory.json`, the brief, its assigned id and strategy, and the instruction to follow `redesign guide proposal` and finish with a clean `redesign check <id>`. Review their output yourself before presenting — the taste review in particular is better done by someone other than the author.
