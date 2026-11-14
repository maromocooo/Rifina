---
name: iterate
description: Revise redesign proposals from the user's feedback, either comments they left in the redesign viewer or changes they ask for in the conversation. Use when a .redesign/ directory with proposals already exists and the user wants proposals changed, combined or extended.
argument-hint: "[what to change]"
allowed-tools: Bash(redesign *)
---

# redesign — iterate

The user has looked at the redesign proposals and wants changes. Their feedback arrives in two ways: in the conversation, and as comments left on screens in the viewer.

If the `redesign` command is not found, run it as `node "${CLAUDE_PLUGIN_ROOT}/bin/redesign" <command>` instead.

1. Run `redesign feedback`. It lists the open comments and the proposal the user selected, if any.
2. Run `redesign guide iterate` and follow it.
3. After each change run `redesign check <id>`. When it passes, close the comment with a note the user will see: `redesign feedback done <comment id> --note "<what you changed>"`.
4. If the viewer is not running, `redesign open`. Tell the user what changed in which proposal, and what you did not do and why.

Rules:

- Every feature stays placed in every proposal, or is dropped with a reason the user accepts.
- A new direction becomes a new proposal (`redesign scaffold <new id> --from <id>`) instead of overwriting one, so the user can still compare.
- Nothing outside `.redesign/` changes. A selected proposal means "this direction", not "build it now".
- When a comment is about the look itself ("this feels AI-generated", "more like this"), fix the proposal and offer to record the remark in the user's taste dictionary, so it holds for every future proposal: `redesign guide taste`.
- If `redesign check` reports `W_TASTE_STALE` or `E_TASTE_REVIEW` after your changes, review the changed screens against the blacklist again: `redesign taste review <id>`.
- If the project has translations, the text you changed has none yet. When the comments are handled, `redesign status` names the languages that are behind; bring each up to date with `redesign translate <lang>`.

If `redesign status` shows that there are no proposals yet, run the main workflow instead: `redesign guide start`.
