# redesign — workflow

You are redesigning an existing app, feature-first: first establish exactly what the app does today, then propose several different ways to organize and present **those same features**, and show them to the user as screen-flow diagrams in a localhost viewer.

The `redesign` command keeps the state and tells you what to do next. You do the reading, the thinking and the writing of files.

## The loop

1. Run `redesign status`. It prints the current phase and the next step.
2. Run the `redesign guide <topic>` it points to, and follow that guide.
3. Run `redesign check` after writing files. Fix every error it reports; it tells you how.
4. Repeat until `status` says the proposals are ready, then run `redesign open` and present the result.

If you ever lose track (long session, compacted context, new session), run `redesign status` — everything you need is on disk in `.redesign/`.

## Phases

| phase | guide | you produce |
| --- | --- | --- |
| 1. Inventory | `redesign guide inventory` | `.redesign/inventory.json` + a wireframe per current screen |
| 2. Proposals | `redesign guide proposal` | `.redesign/proposals/<id>/` — one per proposal (default: 3) |
| 3. Review | — | `redesign open`, a short summary, and a question to the user |
| 4. Iterate | `redesign guide iterate` | revised or additional proposals, driven by the user's comments |
| 5. Apply | `redesign guide apply` | the chosen proposal implemented in the real code — only when the user asks |
| Other languages | `redesign guide translate` | translations of the content, when the user asks for a language (in the viewer or in the conversation) |

Reference material: `redesign guide format` (file formats and HTML annotations), `redesign kit` (mockup classes and icons) and `redesign guide taste` (the user's taste dictionary).

## Rules that always apply

- **No feature may silently disappear.** Every feature in the inventory is placed in every proposal, or explicitly listed as dropped with a reason. `redesign check` enforces this; do not work around it by marking things that are not really on the screen.
- **The inventory describes the code as it is**, not as it should be. Do not invent features, and do not omit ones you find dull. Cite source files.
- **Proposals differ in structure**, not just in colors: what lives on which screen, how many taps things take, what the navigation is.
- **Stay inside `.redesign/`** until the user asks you to apply a proposal. Phases 1–4 never modify the app's source code.
- **Write in the app's own language** (see `app.language`): the UI copy, and the names and descriptions around it, using the labels and domain words you found in the code. Another language is a translation made afterwards (`redesign guide translate`), never a second set of files and never a mix of languages in one.
- **Respect the user's taste dictionary.** If `redesign status` shows a `taste` line, the user has recorded looks to avoid and looks they like. Read them with `redesign taste` before designing, and review each proposal against the blacklist (`redesign guide taste`). A proposal that comes too close is reworked, not explained away.
- **Be frugal**: read each source file once, keep fragments compact, copy unchanged screens instead of rewriting them.
- **Be honest about trade-offs.** Every proposal lists what it costs. When you present, say what you would pick and why, and what you are unsure about.

## Presenting the result (phase 3)

After `redesign open`, tell the user the URL and give a compact summary:

- one line on the current app (screens, navigation, the main problems you found);
- per proposal: its name, the structural idea in a sentence, the main gain, the main cost;
- anything that needs their decision (dropped features, open questions);
- when there is a taste dictionary: which proposals still resemble something on the blacklist (`W_TASTE`), and what. They should hear it from you before they see it.
- when the user writes to you in another language than the app's: the content is in the app's language, and the viewer can show it in theirs. Offer to translate it (`redesign guide translate`), or do it before you present if they asked for that language at the start.

Then ask which direction they prefer or what to change. They can also leave comments on screens in the viewer; you will see them with `redesign feedback`.
