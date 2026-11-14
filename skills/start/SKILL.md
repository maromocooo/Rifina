---
name: start
description: Redesign the app in this repository, feature-first. Scans the code, inventories every feature and screen, writes several structurally different redesign proposals as mockups, and opens a localhost viewer with a screen-flow diagram per proposal. Use when the user asks to redesign, rethink or restructure the UI, navigation or screen flow of an existing web, iOS or Android app (for example "redesign this app", "show me alternative layouts", "リデザインして", "画面遷移図で案を出して"), or to continue, revise or build an earlier redesign. Also use it when the user wants to record a look their designs should avoid or a look they like, in their taste dictionary (for example "put this on my blacklist", "これ AI っぽいのでブラックリストに入れて"), or wants the redesign shown in another language (for example "show this in English too", "英語でも見たい").
argument-hint: "[what you want from the redesign]"
allowed-tools: Bash(redesign *)
---

# redesign

Feature-first redesign of the app in this repository. You establish what the app does today, then propose several different ways to organize and present those same features. The user reviews them as screen-flow diagrams in a localhost viewer.

The `redesign` command holds the state and tells you what to do next. You read the code, think, and write files under `.redesign/`.

If the `redesign` command is not found, run it as `node "${CLAUDE_PLUGIN_ROOT}/bin/redesign" <command>` instead; this plugin ships it. If that fails too, stop and tell the user that redesign needs Node.js 20 or newer. Do not try to do the workflow by hand.

## How to work

1. Run `redesign status`. It prints the phase the project is in and the next step.
2. Run the `redesign guide <topic>` that status points to, and follow it. The guides carry the actual instructions and file formats. Read them now rather than working from memory of an earlier session.
3. After writing or changing files, run `redesign check` and fix every error. Each message says how.
4. Repeat from step 1 until status says the proposals are ready. Then run `redesign open`, give the user the URL, and summarize the proposals as `redesign guide start` describes.

The first time in a session, run `redesign guide start` once for the overview and the rules.

If you lose track (long session, compacted context, resumed work), run `redesign status` again. Everything is on disk in `.redesign/`.

If `redesign open` cannot start the viewer because the environment does not allow local servers, ask the user to run `redesign open` in their own terminal, in the project directory.

## What the user may ask for

| the user wants | do |
| --- | --- |
| a redesign, alternative layouts, a screen-flow of the app | the loop above, starting at `redesign status` |
| to see the app as it is today first | stop after the inventory, run `redesign open`, let them review the "Current" map |
| changes to proposals, or they left comments in the viewer | `redesign feedback`, then `redesign guide iterate` |
| one more proposal | `redesign guide proposal` (ids continue with the next free letter) |
| the redesign in another language, or they asked for one in the viewer | `redesign guide translate`, then `redesign translate <lang>` until it reports that everything is translated |
| to build a proposal in the real code | only on an explicit request: `redesign guide apply`, then `redesign handoff <id>` |
| to record a look they never want to see, or one they like, often with a screenshot | `redesign guide taste`, then `redesign taste add` as it describes |
| to see, change or prune what they recorded | `redesign taste list`, `redesign taste show <id>`, `redesign taste edit <id>`, `redesign taste remove <id>`; `redesign taste open` shows it in their browser |

Whatever the user wrote when invoking this skill is their request. Record it in the inventory's brief; the inventory guide says how, and when a question to the user is worth asking.

## Rules that always apply

- No feature may silently disappear. Every feature of the current app is placed in every proposal, or listed as dropped with a reason. Never mark a feature on a screen that does not really offer it just to make `redesign check` pass.
- The inventory describes the code as it is. Do not invent features, and do not leave out dull ones.
- Proposals differ in structure (what lives on which screen, how many taps things take, what the navigation is), not only in color.
- The user may keep a taste dictionary: looks to avoid (their blacklist) and looks they like. When `redesign status` shows a `taste` line, read it with `redesign taste` before designing, and review every proposal against the blacklist as `redesign guide taste` describes. A proposal that comes too close is reworked. Never edit the dictionary or a verdict to get past `redesign check`.
- Until the user explicitly asks you to build a proposal, change nothing outside `.redesign/`. The one exception is their taste dictionary in the home directory, and only when they ask you to record something.
- Write everything under `.redesign/` in the app's own UI language. Talk to the user in theirs. Another language for the viewer is a translation (`redesign translate`), never a second set of files.
- Be honest about trade-offs, and say which proposal you would pick and why.
