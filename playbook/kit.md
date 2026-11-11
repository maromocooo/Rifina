# redesign — mockup kit

A screen is an HTML fragment built from these classes. Colors, fonts and corner radius come from the design's `theme`, so the same markup looks different per proposal. Sizes are CSS px at the device's real width (iPhone: 390 wide).

The tool adds on its own, from the JSON: status bar, home indicator, tab bar / sidebar / top bar (`navigation`), sheet and dialog chrome (`kind`). Never write those.

## Skeleton

```html
<header class="rd-nav">            <!-- top bar; add is-large for a big left-aligned title -->
  <button class="rd-nav-btn" data-goto="back"><i class="rd-i rd-i-chevron-left"></i></button>
  <h1>タイトル</h1>
  <button class="rd-nav-btn is-strong">保存</button>
</header>
<main class="rd-body">             <!-- the scrolling area; children stack with a gap -->
  …
</main>
<footer class="rd-footer">         <!-- optional pinned bottom area -->
  <button class="rd-btn is-block">記録する</button>
</footer>
```

Sheets (`"kind": "sheet"`) and covers use the same skeleton. A dialog (`"kind": "dialog"`) is a `rd-body` with a title and text, followed by `rd-actions`:

```html
<main class="rd-body"><b class="rd-h">この本を削除しますか？</b><p class="rd-sub">読書ログも消えます。</p></main>
<div class="rd-actions"><button data-goto="close">キャンセル</button><button class="is-danger is-strong" data-goto="library">削除</button></div>
```

## Layout

| class | use |
| --- | --- |
| `rd-nav` · `is-large` `is-plain` `is-surface` | top bar. Children in order: optional leading button, `<h1>`, trailing buttons (wrap several in `rd-nav-group`) |
| `rd-nav-btn` · `is-strong` `is-muted` | button in the top bar (icon or text) |
| `rd-body` · `is-flush` `is-center` `is-surface` | scroll area. `is-flush` removes padding, `is-center` centers content |
| `rd-footer` · `is-row` | pinned bottom bar for the main action |
| `rd-section` | group with a heading: `<section class="rd-section"><h2>見出し</h2>…</section>`; `<h2 class="is-quiet">` for a small grey label; a link inside the h2 sits on the right |
| `rd-stack` · `is-tight` | vertical stack |
| `rd-hstack` · `is-between` `is-tight` `is-top` `is-wrap` | horizontal row |
| `rd-grid` · `is-3` `is-4` | equal columns (default 2) |
| `rd-scroll-x` | horizontal scroller that bleeds to the screen edges |
| `rd-grow` `rd-spacer` `rd-divider` | flex child that fills · flexible gap · hairline |

## Text

`rd-title` (28 bold) · `rd-h` (17 semibold) · `rd-sub` (15 muted) · `rd-caption` (12 muted) · `rd-num` big number (`is-sm`, `is-xl`; a `<small>` inside is the unit) · `rd-muted` `rd-accent` `rd-danger` `rd-success` · `rd-center` `rd-right` · `rd-clamp` (2 lines)

## Lists and rows

```html
<div class="rd-list">                                  <!-- is-plain: no card; is-outline -->
  <a class="rd-row has-chevron" data-goto="settings-notifications">
    <i class="rd-i rd-i-bell"></i>
    <span class="rd-row-main"><b>読書リマインダー</b><small>毎日 21:30</small></span>
    <span class="rd-row-end">オン</span>
  </a>
  <div class="rd-row"><b>iCloud で同期</b><span class="rd-toggle is-on"></span></div>
</div>
```

`rd-row` · `has-chevron` `is-danger` `is-accent` `is-selected` — leading icon / `rd-thumb` / `rd-avatar`, then `rd-row-main` (`<b>` title, `<small>` subtitle; `is-wrap` lets them wrap) or a bare `<b>`, then `rd-row-end` or a control.

## Surfaces

`rd-card` · `is-outline` `is-accent` `is-tint` `is-raised` `is-row` `is-flush` — padded container · `rd-banner` · `is-warning` `is-danger` — inline notice · `rd-empty` — empty state (`<i class="rd-i …">`, `<b>`, text)

## Controls

| class | notes |
| --- | --- |
| `rd-btn` · `is-secondary` `is-neutral` `is-outline` `is-plain` `is-danger` · `is-block` `is-sm` `is-lg` `is-pill` `is-icon` | button; default is filled accent |
| `rd-fab` · `is-extended` `is-center` | floating action button (place it directly in the fragment, not inside `rd-body`) |
| `rd-chip` · `is-active` `is-outline` `is-tint` | filter / choice chip |
| `rd-badge` · `is-accent` `is-neutral` `is-success` · `rd-tag` | count badge · small label |
| `rd-field` · `is-filled` `is-focus` `is-area` `is-plain` | text input; its text is the placeholder (`is-filled` = entered value). `rd-label` above it |
| `rd-search` · `is-pill` | search field: `<div class="rd-search"><i class="rd-i rd-i-search"></i>検索</div>` |
| `rd-toggle` · `is-on` `is-accent` · `rd-check` · `is-on` `is-square` | switch · checkbox / radio |
| `rd-stepper` | `<span class="rd-stepper"><span>−</span><span>3</span><span>+</span></span>` |
| `rd-segmented` | `<div class="rd-segmented"><span class="is-active">読書中</span><span>積読</span></div>` |
| `rd-slider` `rd-progress` (`is-thick`) | set the level with `style="--value:.4"` |
| `rd-ring` · `is-lg` `is-xl` `is-on-bg` | circular progress: `<div class="rd-ring" style="--value:.64">64%</div>` (`--size:96px` for a custom size) |

## Placeholders for media

| class | notes |
| --- | --- |
| `rd-img` · `is-square` `is-portrait` `is-wide` | image placeholder; `style="--ratio:4/3"` |
| `rd-thumb` · `is-lg` · `is-cover` (book/poster; with `is-lg` `is-xl`) · `is-tint-2` `is-tint-3` `is-tint-4` | small thumbnail; the tints vary the color so lists do not look uniform |
| `rd-avatar` · `is-sm` `is-lg` | round avatar; put initials or an icon inside |
| `rd-map` · `is-fill` | map placeholder |
| `rd-chart` · `is-accent` `is-sm` | bar chart: `<div class="rd-chart"><i style="--v:.3"></i><i class="is-on" style="--v:.8"></i></div>`; `rd-axis` holds labels under it |
| `rd-spark` | area sparkline |
| `rd-camera` (`is-fill`) + `rd-viewfinder` | camera view; `rd-overlay is-top` / `is-bottom` place controls over it; `rd-glass` is a translucent pill |
| `rd-dots` | page dots: `<div class="rd-dots"><i class="is-active"></i><i></i></div>` |
| `rd-stars` | `<span class="rd-stars">★★★★<span class="is-off">★</span></span>` |
| `rd-kbd` | on-screen keyboard placeholder at the bottom of `rd-body` |

## Theme tokens

Use these in your own CSS (`style="…"` or `theme.css`): `--rd-bg` `--rd-surface` `--rd-text` `--rd-muted` `--rd-accent` `--rd-on-accent` `--rd-border` `--rd-success` `--rd-warning` `--rd-danger` · derived: `--rd-tint` (soft accent) `--rd-fill` `--rd-fill-2` (neutral fills) `--rd-hairline` `--rd-radius` `--rd-r-sm` `--rd-r-lg` `--rd-pad` `--rd-gap` `--rd-shadow` `--rd-font`.

## Writing good fragments

- Use real content: labels from the code, plausible sample data in the app's language. No lorem ipsum, no "Item 1".
- One fragment is usually 15–50 lines. Show a realistic amount of content (3–5 rows), not every state.
- Reuse: when a screen does not change between designs, copy the file instead of rewriting it.
- Icons: `<i class="rd-i rd-i-NAME"></i>` (sizes `is-sm` `is-lg` `is-xl`). They inherit the text color.
