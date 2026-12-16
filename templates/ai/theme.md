# Making a FullWidget theme from scratch

FullWidget puts small web pages ("widgets": clock, weather, to-do list, calendar, system monitor, notes…) on the Windows desktop. A theme decides what all of them look like. It is CSS that goes into every widget's page, after FullWidget's base stylesheet and before the widget's own.

This theme stands alone: it builds on none of FullWidget's built-in themes. Don't write a `base` in theme.json, and don't imitate a built-in theme. Because nothing is inherited, the theme has to meet the standard below in full; then every widget, including ones you have never seen, follows it.

Give it a point of view. Decide first what it is (a material, a place, an object, a period), and let the colours, type, corners, lines, shadow and texture all come from that one idea. Avoid the generic dark card with one bright accent unless that is what was asked for.

## The files

- `theme.json`: what it is called, and the values FullWidget itself needs.
- `theme.css`: everything else.
- `.svg` pictures if you need them. No HTML, no JavaScript.

## theme.json (plain JSON, no comments)

```json
{
  "id": "my.example",
  "name": "Example",
  "description": "One line on what it looks like",
  "version": "1.0.0",
  "author": "",
  "appearance": {
    "style": "transparent",
    "background": "#1e232b",
    "backgroundOpacity": 0.94,
    "textColor": "#eef1f5",
    "accentColor": "#8fb8ff",
    "fontFamily": "",
    "radius": 14,
    "padding": 16,
    "shadow": true
  }
}
```

- `id`: keep the one you are given. `name`: a short name of its own, not the request repeated. `description`: one line.
- `style`: `"transparent"` (a card drawn by CSS; the usual one) or `"frosted"` (Windows blurs what is behind; no CSS shadow).
- `background`, `textColor`, `accentColor`: `#rrggbb` only. `backgroundOpacity`: 0 to 1.
- `fontFamily`: the body font's name, or `""` for the fallback list in theme.css. `fontScale` (0.5 to 3) if text should be bigger.
- `radius`: 0 to 64 px. `padding`: 0 to 64 px, 12 to 20 works best: widgets are small. `shadow`: true or false.

The user can change any of these on top of the theme, so set them here, not in theme.css.

## theme.css: the standard

Set all of these in `:root`. Widgets use these variables for everything they draw.

| Variable | What it is for |
|---|---|
| `color-scheme` | `dark` for a dark card, `light` for a light one (a property, not a variable) |
| `--w-fg-muted` | secondary text: labels, notes. Has to stay readable |
| `--w-fg-faint` | very faint marks: ticks, empty cells |
| `--w-on-accent` | text on the accent colour |
| `--w-warn`, `--w-danger` | warnings, danger |
| `--w-border` | the card's outline (`transparent` for none) |
| `--w-rule` | dividers |
| `--w-track` | the empty part of progress bars and rings |
| `--w-control-bg`, `--w-hover` | inputs' background; the background under the pointer |
| `--w-text-shadow` | `none`, or a shadow that keeps text readable when the card is nearly clear |
| `--w-font-fallback` | the body font list; end it with fonts that have Chinese, e.g. `"Microsoft JhengHei UI", "Microsoft YaHei UI", sans-serif` |
| `--w-font-title`, `--w-font-num` | fonts of headings and of figures |
| `--w-num-weight`, `--w-display-weight`, `--w-display-tracking` | weight of figures; weight and letter spacing of the one big number (the time, the temperature) |
| `--w-shadow` | the card's `box-shadow`. Divide its lengths by `var(--w-size-scale)`, as in `0 calc(4px / var(--w-size-scale)) calc(14px / var(--w-size-scale)) rgba(0, 0, 0, 0.28)`, so a magnified widget keeps the same shadow |

The defaults behind them are white lines made for a dark card, so on a light card every line, track and control colour has to be set or it can't be seen.

FullWidget sets these itself; never set them: `--w-bg`, `--w-bg-solid`, `--w-fg`, `--w-accent`, `--w-radius`, `--w-padding` (they come from theme.json), `--w-margin`, `--w-size-scale`, `--w-font-scale`, `--w-opacity`, `--w-backdrop`, `--w-backdrop-inset`. You may read them.

Shared parts you can restyle: `.w-btn`, `.w-btn.is-primary`, `.w-check` and `.w-check[aria-pressed="true"]` (the tick is its `::after`), `.w-input`, `.w-bar` (4px high) and `.w-bar > i` (its filled part), `.w-label`, `.w-title`, `.w-num`, `.w-display`, `.w-rule`.

The card is `body`. A texture or gradient goes there and ends with the card's colour: `body { background: linear-gradient(…), var(--w-bg); }`. Decoration goes on `body::before` or `body::after` with `content: ""`, `position: absolute` and `pointer-events: none`; keep it subtle and away from the text, as widgets fill their card.

`<html>` has `data-widget` (the widget's id, such as `fullwidget.clock`). Use it only for a small finishing touch; the theme must not depend on it.

## Rules FullWidget checks

- Contrast: `textColor` on `background` at least 4.5 : 1, `--w-fg-muted` at least 3 : 1, `--w-on-accent` on the accent at least 3 : 1, the accent on the card at least 2 : 1.
- A card with `backgroundOpacity` under 0.4 lies on any wallpaper: give it a `--w-text-shadow`.
- The shadow has to fade out within 20px of the card (offset + blur + spread at most 20px): the window ends there and cuts the rest off straight.
- Nothing from the web: no `http(s)://` or `//` addresses, no web fonts, no outside `@import`. `data:` addresses and the theme's own files are fine. Use fonts Windows has: Segoe UI, Segoe UI Variable, Bahnschrift, Cascadia Mono, Consolas, Georgia, Cambria, Constantia, Candara, Corbel, Trebuchet MS, Palatino Linotype, Franklin Gothic Medium, Microsoft JhengHei, Microsoft YaHei, PMingLiU, SimSun, KaiTi, DFKai-SB.
- No endless animation (`infinite`), and no transitions on things that change every second: widgets run all day.
- Don't change sizes, margins, `display` or `position` of widgets' own content, don't hide anything, and don't put words in with `content:`.
