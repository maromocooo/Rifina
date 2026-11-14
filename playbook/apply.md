# redesign — apply a proposal to the code

Only do this when the user has explicitly asked you to implement a specific proposal. Until then, nothing outside `.redesign/` changes.

## 1. Confirm scope

State which proposal you are about to build and what that involves (screens added, removed, moved). If the proposal drops features, list them and get an explicit yes before deleting anything. Ask whether they want the whole proposal or a first slice (for example: new navigation and home screen first).

## 2. Get the brief

```
redesign handoff <id>
```

It prints, for every new screen: its mockup file, which current screens it replaces and where their code is, the features it must host with their source locations, and where it leads. It also lists system features that must keep working and the proposal's design tokens. Use `--out HANDOFF.md` if you want it as a file.

Read the mockup fragments for layout and content. They are reference renderings — implement with the project's own components and idioms, not by porting HTML.

If the user keeps a taste dictionary (the project facts below say so), read it with `redesign taste` now. The mockups were reviewed against its blacklist; the real code can still bring a blacklisted look back, through a default component style, a library theme or a leftover asset. The dictionary holds for what you build, not only for what was drawn.

## 3. Plan, then build in small steps

1. Check the working tree is clean and create a branch.
2. Theme tokens first (colors, type, radius) using the project's existing mechanism.
3. The navigation shell.
4. Screens from the entry outward. Re-home existing views, view models and logic; do not rewrite behavior that works. Keep data models and persistence untouched unless the proposal requires otherwise.
5. Remove a replaced screen only after its replacement is reachable and its features work there.

After each step: build, and run the tests if the project has them. Fix what you break before moving on. Commit in logical steps so the user can review or revert.

## 4. Verify against the inventory

When finished, go through the handoff's "Must host" lists and the system features one by one and confirm each is reachable in the running app. Report:

- what was implemented, and anything that deviates from the mockups and why;
- anything in the result that resembles an entry on the user's blacklist, if they keep a taste dictionary;
- any feature you could not verify (for example because it needs a device capability);
- follow-ups you recommend.

Keep `.redesign/` — it is the record of what was decided. After the redesign ships, a fresh `redesign scan` and inventory make the next round start from the new reality.
