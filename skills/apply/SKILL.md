---
name: apply
description: Implement a chosen redesign proposal in the app's real source code, following the handoff brief. It changes source files, so it runs only when the user invokes it.
argument-hint: "[proposal id]"
disable-model-invocation: true
allowed-tools: Bash(redesign *)
---

# redesign — apply

Implement one redesign proposal in the app's source code. This is the only part of redesign that changes files outside `.redesign/`.

If the `redesign` command is not found, run it as `node "${CLAUDE_PLUGIN_ROOT}/bin/redesign" <command>` instead.

Proposal requested by the user: "$ARGUMENTS". If that is empty, use the proposal selected in the viewer (`redesign feedback` shows it). If there is none either, ask which one.

1. Run `redesign check <id>`. The proposal must have no errors before you build from it.
2. Run `redesign guide apply` and follow it: confirm the scope with the user first, then get the brief with `redesign handoff <id>`, then build in small steps and verify each one.
3. Finish by checking every "must host" feature of the handoff in the running app. Report what you implemented, what deviates from the mockups and why, and what you could not verify.

Do not delete a feature's code because the proposal dropped it until the user has said yes to that specific removal.
