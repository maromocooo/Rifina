---
name: translate
description: Translate the redesign content (inventory, proposals and mockup screens) into another language, so the redesign viewer can show it in the language the user picks. Use when a .redesign/ directory already exists and the user wants to read the proposals in another language, asked for a language in the viewer, or changed proposals whose translations are now behind (for example "show this in English too", "英語でも見られるようにして", "翻訳を更新して").
argument-hint: "[language, e.g. en]"
allowed-tools: Bash(redesign *)
---

# redesign — translate

The inventory, the proposals and the mockups are written once, in the app's own language. This skill translates them into another language without touching those files: translations live in `.redesign/i18n/`, and the viewer shows them when the user picks that language.

If the `redesign` command is not found, run it as `node "${CLAUDE_PLUGIN_ROOT}/bin/redesign" <command>` instead.

1. Run `redesign status`. It names the languages the user asked for in the viewer and the ones that have fallen behind. If the user named a language in the conversation, use that one.
2. Run `redesign guide translate` once and follow it.
3. Run `redesign translate <lang>` with a language code (`en`, `ja`, `ko`, `zh-Hans`, `pt-BR`, …). It writes the next batch of strings to `.redesign/i18n/<lang>.todo.json`.
4. Fill in every empty value in that file with its translation, then run `redesign translate <lang>` again. Repeat until it reports that everything is translated.
5. Tell the user it is done and where to see it: the language menu at the top right of the viewer (`redesign open` if it is not running). Say what you were unsure about.

Rules:

- Translate as a UI writer of that language would. A label stays short enough to fit where the original fits.
- One thing has one name everywhere. Each batch carries a glossary of the terms translated so far.
- Never edit `inventory.json`, `proposal.json` or the screen fragments for a translation, and never create translated copies of them.
- If proposals are still being written or comments are open, finish those first. Translating text that is about to change is wasted work.
- If the user asks for a language you cannot write well, say so instead of delivering a poor translation.

If `redesign status` shows that there is no inventory yet, run the main workflow instead: `redesign guide start`.
