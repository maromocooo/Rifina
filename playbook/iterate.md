# redesign — iterate on feedback

The user has looked at the proposals. Their feedback arrives in two ways: in the conversation, and as comments left in the viewer.

## 1. Collect

Run `redesign feedback`. It shows the selected proposal (if any) and every open comment, each tied to a proposal and usually a screen. Combine these with what the user said in the conversation.

## 2. Decide what each comment means

- **A change to one proposal** ("put the stats on the home screen of B") → edit that proposal's fragments and `proposal.json`.
- **A new direction** ("B's structure with C's look", "something in between") → create a new proposal instead of overwriting: `redesign scaffold <new id> --from b`, then change it. Keep the originals so the user can compare.
- **A correction to the inventory** ("that screen also lets you archive") → fix `inventory.json` and the current wireframe first, then place the new feature in every proposal. `redesign check` will list the proposals that now miss it.
- **A remark about the look itself** ("this feels AI-generated", "I never want to see these stat tiles again", "more like this") → besides fixing the proposal, offer to record it in the taste dictionary so it holds for every future proposal: `redesign taste add --avoid …` or `--like …` (`redesign guide taste`). New blacklist entries apply to all proposals at once; `redesign check` lists the ones that now need a review.
- **Unclear or conflicting** → ask one precise question instead of guessing.

A selected proposal means "this direction"; it does not mean "apply it now". Only start implementing when the user says so.

## 3. Change, check, close

For each comment: make the change, run `redesign check <id>`, and when it passes mark the comment handled with a note the user will see:

```
redesign feedback done <comment id> --note "Moved the yearly goal card to the top of Home"
```

The same rules as in phase 2 apply: every feature stays placed, every screen stays reachable, structure before decoration. If a requested change forces a feature out, say so and ask rather than dropping it quietly.

When there is a taste dictionary and you changed screens, `check` reports `W_TASTE_STALE`: look at the changed screens against the blacklist again, update the verdicts, and run `redesign taste review <id>`.

When the project has translations (`redesign status` shows a `languages` line), the text you changed has none yet, and the viewer shows it in the original language. Once the comments are handled, bring each language up to date: `redesign translate <lang>` hands you only the new strings (`redesign guide translate`).

## 4. Report

The viewer updates live. Tell the user in a few lines what changed in which proposal, and what you did not do and why. If the viewer is not running, `redesign open`.
