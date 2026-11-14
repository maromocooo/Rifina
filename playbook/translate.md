# redesign — other languages

The inventory, the proposals and the mockups are written once, in the app's own language (`app.language`). When the user wants to read them in another language, you translate. The files you wrote do not change: translations live beside them in `.redesign/i18n/<lang>.json`, and the viewer shows them when the user picks that language.

The user asks for a language in the viewer (then `redesign status` lists it as a next step) or in the conversation ("show this in English too").

## The loop

1. Run `redesign translate <lang>` with a language code: `en`, `ko`, `zh-Hans`, `pt-BR`, or any other. It writes the strings that are still missing to `.redesign/i18n/<lang>.todo.json`, about 150 at a time, grouped by where they appear:

   ```jsonc
   {
     "glossary": { "本棚": "Library" },               // terms translated so far: stay consistent with them
     "todo": {
       "proposal b": { "今日・本・ふりかえり": "", "設定は歯車の奥へ移す": "" },
       "proposal b: screen home (今日)": { "続きを読む": "" }
     }
   }
   ```

2. Fill in every empty value with its translation. Leave the keys and the structure exactly as they are.
3. Run `redesign translate <lang>` again. It saves what you wrote and replaces the file with the next batch.
4. Repeat until it says everything is translated. With the viewer open, the user watches the screens change language as you go.

A string is translated once: the same source text gets the same translation on every screen it appears on.

## Writing the translation

- Write what a UI writer of that language would put there. Use the words the platform uses in that language (what iOS, Android or the web call a thing), not the word order of the source.
- A label stays a label. A tab, a button or a title has to fit where the original fits; when the natural translation is much longer, find a shorter one.
- Keep the tone of the source: plain where it is plain, with nothing added.
- Be consistent. A feature has one name: in the feature list, in the navigation and on every screen. The glossary in each batch shows what you chose so far.
- Sample data (people, book titles, places, example sentences) may be localized so that the screens read naturally in that language. Whatever you choose, the same item keeps the same name everywhere.
- A string that should stay as it is (the app's name, a brand, a unit, a file format) gets itself as its value. An empty value means "not translated yet" and comes back in the next batch.
- Plain text only: no HTML, no Markdown. Text without letters (numbers, symbols) is not on the list; it is shown as written.
- A sentence that a mockup splits across elements (`今日は <b>3 回</b> 歩きました`) arrives as its pieces. Translate the pieces so that they read well in that order.

Do not edit `inventory.json`, `proposal.json` or the screen fragments for a translation, and do not make translated copies of them.

## When one word needs two translations

The same source text gets the same translation everywhere. Where that is wrong (記録 is "Log" as a tab and "Record" on a button), add an override for one design or one screen to the catalog:

```jsonc
// .redesign/i18n/en.json
{
  "schema": "redesign/translation@1",
  "lang": "en",
  "from": "ja",
  "strings": { "記録": "Log" },
  "scoped": {
    "b/timer": { "記録": "Record" },       // one screen: "<design>/<screen>"
    "c": { "記録": "Entries" }             // one whole design: "current" or a proposal id
  }
}
```

Any translation can be corrected there by hand as well; the catalog is an ordinary file.

## Keeping translations up to date

Translations follow the source. When you change a proposal, the strings you touched are new and have no translation yet; the viewer shows them in the original language until they have one. After a round of changes run `redesign status`: it names the languages that are behind, and `redesign translate <lang>` hands you just the new strings.

Translating text that is about to change is wasted work. Finish the proposals and the open comments first.

## When the inventory names the wrong language

The viewer calls `app.language` the original and offers no translation into it, so it has to be the language the text is really in. `redesign check` warns with `W_LANGUAGE` when it is missing, when it is not a language code, or when most of the descriptions are in another script than the language it names. `redesign translate <lang>` refuses in that last case instead of answering "already written in it".

- Everything is in one language and the name is wrong: correct `app.language`.
- The descriptions are in one language and the UI copy in another (an English app described in Japanese, say): name the language of the descriptions, then translate into the other. Text that is already in the target language gets itself as its value.

Tell the user what you changed and why.

## Commands

| command | what it does |
| --- | --- |
| `redesign translate` | the languages of this project, and how complete each is |
| `redesign translate <lang>` | saves the batch you filled in and writes the next one (`--batch 300` for a different size) |
| `redesign translate <lang> --status` | progress only; writes nothing |
| `redesign translate <lang> --prune` | drops translations of strings the project no longer contains |
| `redesign translate <lang> --remove` | deletes the language |
| `redesign shot <design> --lang <lang>` | pictures of the translated screens, to see whether the text still fits |

The viewer's own words (its buttons and headings) ship with redesign in a fixed set of languages. Content can be translated into any language; where the viewer has no words of its own for one, its labels stay in English.
