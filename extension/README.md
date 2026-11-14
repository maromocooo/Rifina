# redesign taste (Chrome extension)

Saves the look of the page you are on to your [redesign](../README.md) taste dictionary: a look to avoid, or one you like. One click pictures the visible part of the tab; "Select an area" lets you drag a rectangle first. You choose the list, a title, the platforms it applies to and, if you want, a description and tags.

![The extension's form: a capture, the list, a title, a description, the platforms it applies to, a weight and tags](../docs/extension.png)

## Install

It is not in the Chrome Web Store. Load it from this folder:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select this `extension/` folder.
3. Run `redesign taste open`. On the page it opens, choose **Connect the Chrome extension** and copy the code.
4. Open the extension's options (right-click its icon → Options), paste the code, and choose **Save and check**.

## How it behaves

- It sees a page only when you press its button (`activeTab`). It has no access to your browsing otherwise.
- It talks only to the redesign server on this computer (`http://127.0.0.1:4777` unless you change the port in the options). Nothing is sent anywhere else.
- The server accepts it only with the code from step 3, and lets it do one thing: add entries to your personal dictionary.
- When redesign is not running, what you save waits inside the extension (the icon shows how many). It is delivered the next time you open the popup while `redesign taste open` is running.
- Pictures are scaled down to 1600 px wide and stored as JPEG next to the entry, in `~/.redesign/taste/`.
- A description is optional. An entry with only a picture is marked "No description" in the dictionary manager, and your agent can write one later (`redesign taste list`, then `redesign taste edit <id> --note "…"`).

Pages that Chrome protects (its own pages, the Web Store) cannot be captured.

The extension's own words follow Chrome's language. It has the twelve languages of the redesign viewer: English, Japanese, Simplified and Traditional Chinese, Korean, Spanish, French, German, Italian, Brazilian Portuguese, Russian and Indonesian.
