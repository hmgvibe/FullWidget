# FullWidget theme guide

A theme decides how every widget looks: the card colour, the text and accent colours, the fonts, the corners, the shadow, a texture, and the shape of check boxes and buttons. A theme is a folder with a `theme.json` and, if you like, an ordinary CSS file. If you can write a little CSS, you can make a theme; to change only the colours, you don't need CSS at all.

FullWidget 2.0.0 and later. 繁體中文：[主題製作指南](主題製作指南.md)　·　简体中文：[主题制作指南](主题制作指南.md)

This guide is also written for an AI: give it the whole guide, say what you'd like, and it can write a theme. See [Have an AI make it](#have-an-ai-make-it).

- [Four ways](#four-ways)
- [What's in the folder](#whats-in-the-folder)
- [theme.json](#themejson)
- [Built on a built-in theme, or standing alone](#built-on-a-built-in-theme-or-standing-alone)
- [theme.css](#themecss)
- [Fonts and pictures](#fonts-and-pictures)
- [Rules](#rules)
- [Try it, export it, share it](#try-it-export-it-share-it)
- [Have an AI make it](#have-an-ai-make-it)
- [Questions](#questions)

---

## Four ways

1. **The editor alone**: Control Center → Themes → Save as a new theme…, give it a name and pick the built-in theme it starts from. Then press Edit and set the colours, fonts, shape, texture, check boxes and buttons. Widgets on the desktop follow each change at once. Nothing to write.
2. **The editor and a little CSS**: as above, then at the bottom of the editor, Advanced → Open in Notepad opens theme.css; add your own styles after what's there. Saving applies them.
3. **Designed from scratch in a workshop**: AI Workshop or Workbench in the Control Center's sidebar → Design a theme. In the AI Workshop, say what it should look like and the AI writes all of it; in the Workbench, write the CSS yourself or set it on the Style tab on the right. The result is a theme that stands alone. A set of real widgets wears it as you go, and you're told when something can't be read.
4. **A folder from scratch**: write `theme.json` and `theme.css` as below and put the folder in the themes folder, or pack it as a `.fwtheme` file and double-click it. Themes for the FullWidget market are made this way.

Your own themes are in `themes\my.<name>\`. Settings → Data folder → Open opens the folder above it, and each of your themes on the Themes page has a Folder button that opens its own folder.

## What's in the folder

```
my.sakura/
├── theme.json      required: the name, what it's built on, colours and shape
├── theme.css       optional: any other styles
├── fonts/          optional: fonts the theme brings, with their licence files
└── paper.png       optional: a texture or other pictures
```

The folder is named after the `id` in `theme.json`.

## theme.json

```json
{
  "id": "my.sakura",
  "name": { "zh-TW": "櫻花信箋", "zh-CN": "樱花信笺", "en": "Sakura Letter" },
  "description": {
    "zh-TW": "淡粉信紙、墨色字和櫻紅印章",
    "zh-CN": "淡粉信纸、墨色字和樱红印章",
    "en": "Pale pink letter paper, ink and a cherry-red seal"
  },
  "version": "1.0.0",
  "author": "Your name",
  "base": "paper",
  "appearance": {
    "background": "#f8e9ec",
    "textColor": "#3a2a2e",
    "accentColor": "#c8375d",
    "radius": 10
  }
}
```

| Field | What it is |
|---|---|
| `id` | `my.<name>` for your own; `<your-github-name>.<name>` for the market. Lower-case letters, digits, `.`, `_` and `-` only, 2 to 64 of them. `instrument`, `type` and `paper` are the built-in themes and can't be used. |
| `name`, `description` | One string, or one per language (`zh-TW`, `zh-CN`, `en`). |
| `version`, `author` | Needed on the market; FullWidget uses `version` to tell an update. |
| `base` | The built-in theme it's made from: `instrument`, `type` or `paper`. Without it the theme stands alone (next section). |
| `appearance` | Colours and shape, below. What you leave out comes from the base theme, or from FullWidget's defaults for a theme that stands alone. |
| `editor` | The theme editor's own values; you don't write these. |

What `appearance` can hold:

| Key | Value | What it sets |
|---|---|---|
| `background` | a colour, e.g. `"#161822"` | the card colour |
| `backgroundOpacity` | 0–1 | how opaque the card colour is; 0 is clear |
| `textColor` | a colour | the text |
| `accentColor` | a colour | the accent: progress, what's selected, key figures |
| `fontFamily` | a font name; `""` for the default | the body font |
| `fontScale` | 0.5–3 | how big the text is |
| `radius` | 0–64 | the card's corners, in px |
| `padding` | 0–64 | the card's padding, in px |
| `shadow` | `true` / `false` | the card's shadow |
| `style` | `"transparent"`, `"frosted"` | a plain card, or frosted glass |
| `opacity` | 0.1–1 | how opaque the whole widget is |

These values are laid on top of each other in this order, each over the one before:

> FullWidget's defaults → the base theme → your theme → the user's Global tweaks → one widget's own settings in My widgets → Look

So people using your theme can still change it to their taste.

## Built on a built-in theme, or standing alone

**Built on one** (with `base`):
- The base theme's `theme.css` loads first, then yours: you write only what changes.
- The touches widgets have for that theme stay. Built on Paper, the countdown still has its vermilion seal.
- `data-theme` on `<html>` still names the built-in theme, so a widget's `html[data-theme="paper"]` rules still apply.
- Most themes are best made this way.

**Standing alone** (no `base`):
- Only FullWidget's basic styles, then your `theme.css`.
- None of the touches widgets have for the built-in themes apply; widgets show their plain look.
- For a style that owes nothing to the built-in themes. The Control Center tells people this when they pick such a theme.

With no base theme to fill things in, a theme that stands alone has to set a whole standard itself. Design a theme in the workshops checks it after every change:
- `appearance` in `theme.json` sets at least `background`, `textColor` and `accentColor`, as `#rrggbb`.
- `:root` sets `color-scheme`: `dark` for a dark card, `light` for a light one.
- The lines and fills `--w-border`, `--w-rule`, `--w-track`, `--w-control-bg` and `--w-hover`: their defaults are white lines for a dark card, so a light card has to set every one or they can't be seen.
- Contrast: `textColor` on `background` at least 4.5, `--w-fg-muted` at least 3, `--w-on-accent` on the accent at least 3, the accent on the card at least 2.
- With `backgroundOpacity` under 0.4, a `--w-text-shadow` keeps the text readable on any wallpaper.
- The shadow fades out within 20px of the card; the window cuts off anything further out.

What each built-in theme is like; start from the closest:

| id | Name | Look |
|---|---|---|
| `instrument` | Instrument | smoked graphite cards, see-through; numbers drawn as quantities (rings, scales) |
| `type` | Type | no card, just the type: thin tall figures with a soft text shadow that reads on any wallpaper; the card shows only under the mouse |
| `paper` | Paper | cream paper cards with a faint fibre, ink type, serif figures; vermilion only for the seal and warnings |

## theme.css

`theme.css` goes into every widget's page, after the base theme's CSS when there is one. A theme mostly works through CSS variables, which every built-in widget uses, as do widgets written by the [widget guide](widget-guide.en.md).

### CSS variables

Set them in `:root { … }`.

**Colours**

| Variable | For |
|---|---|
| `--w-fg` | the main text; usually set with `textColor` instead |
| `--w-fg-muted` | secondary text: labels, notes. E.g. `color-mix(in srgb, var(--w-fg) 64%, transparent)` |
| `--w-fg-faint` | very faint text, dividers |
| `--w-accent` | the accent; usually set with `accentColor` instead |
| `--w-on-accent` | text on the accent colour (on a primary button, say) |
| `--w-warn` `--w-danger` | warnings, danger |
| `--w-border` | the card's border; `transparent` for none |
| `--w-rule` | dividing lines |
| `--w-track` | under progress bars and rings |
| `--w-control-bg` `--w-hover` | input fields; under the mouse |
| `--w-text-shadow` | a shadow on the text; Type uses it so text reads on the wallpaper |
| `--w-system-accent` | Windows' accent colour, read-only. To follow Windows: `--w-accent: var(--w-system-accent)` |

The card colour, `--w-bg` and `--w-bg-solid`, is worked out from `background` and `backgroundOpacity`: change it in `theme.json`, not in CSS.

**Fonts**

| Variable | For |
|---|---|
| `--w-font-fallback` | the fallback list for body text; put Chinese fonts here |
| `--w-font` | body text; usually set with `fontFamily` |
| `--w-font-title` | titles |
| `--w-font-num` | figures |
| `--w-font-display` | the one big figure of a widget (the time, the temperature) |
| `--w-num-weight` | how heavy figures are, e.g. `400` |
| `--w-display-weight` | how heavy the big figure is, e.g. `200` |
| `--w-display-tracking` | the big figure's letter spacing, e.g. `-0.02em` |

For other Chinese fonts in the Simplified Chinese interface, use `:root:lang(zh-CN) { … }`.

**Shape**

| Variable | For |
|---|---|
| `--w-shadow` | the card's shadow (a `box-shadow` value). Divide lengths by `var(--w-size-scale)` so the shadow doesn't grow when a widget is made bigger |
| `--w-radius` `--w-padding` | corners and padding; usually set with `radius` and `padding` |

Leave these alone; FullWidget sets them from a widget's size and the user's settings: `--w-size-scale`, `--w-margin`, `--w-font-scale`, `--w-opacity`, `--w-backdrop`, `--w-backdrop-inset`.

### Shared parts

Buttons, check boxes, input fields and progress bars in widgets use these classes, so a theme can restyle them directly:

| Class | What it is |
|---|---|
| `.w-btn`, `.w-btn.is-primary` | a button, an accent-coloured button |
| `.w-check`, `.w-check[aria-pressed="true"]` | a round check box, a ticked one (the tick is `::after`) |
| `.w-input` | an input field |
| `.w-bar > i`, `.w-bar.is-warn > i` | a progress bar, one in the warning colour |
| `.w-label` `.w-title` `.w-num` `.w-display` | labels, titles, figures, the big figure |
| `.w-rule` | a dividing line |

The card itself is `body`: its background, border and shadow are there.

```css
/* square check boxes, pill-shaped buttons, thin progress bars */
.w-check { border-radius: 3px; }
.w-btn { border-radius: 99px; }
.w-bar { height: 3px; border-radius: 0; }
```

### Aiming at some widgets

`<html>` has these attributes:

| Attribute | Value |
|---|---|
| `data-widget` | the widget's id, e.g. `fullwidget.clock` |
| `data-theme-id` | the theme in use: your theme's id |
| `data-theme-base` | the base theme's id; empty for a theme that stands alone |
| `data-theme` | the base theme's id; a theme that stands alone has its own (widgets from 1.x use this) |
| `data-style` | the card style: `transparent`, `frosted` |
| `data-locked` | `"true"` while the widget is locked |
| `lang` | the interface language: `zh-TW`, `zh-CN`, `en` |

```css
/* only the clock's big figure */
:root[data-widget="fullwidget.clock"] .time { letter-spacing: 0.04em; }

/* a fainter border on frosted cards */
:root[data-style="frosted"] { --w-border: rgba(255, 255, 255, 0.06); }
```

A widget's own classes (the clock's `.time`, say) are in its folder: My widgets → pick it → Edit by hand, or `widgets\` in FullWidget's program folder. They may change when the widget is updated, so use the variables and shared classes above where you can, and aim at one widget only when you must.

### A whole example

Built on Paper: pale pink letter paper, a petal in the corner:

```css
/* Sakura Letter: Paper's fibre, ink check boxes and the countdown's seal stay; this only adds */
:root {
  --w-rule: rgba(58, 42, 46, 0.18);
  --w-track: rgba(200, 55, 93, 0.14);
}

/* a faint petal in the corner of every card */
body::after {
  content: "";
  position: fixed;
  right: -18px;
  top: -18px;
  width: 64px;
  height: 64px;
  border-radius: 60% 0 60% 0;
  background: radial-gradient(circle at 35% 35%, rgba(200, 55, 93, 0.16), rgba(200, 55, 93, 0.04) 70%);
  transform: rotate(18deg);
  pointer-events: none;
}
```

### The editor's part

When you use the theme editor, it writes a part at the top of `theme.css` between these two comments (they're in Chinese):

```css
/* ── 主題編輯器：這一段由編輯器產生，改這裏的值請用主題編輯器 ── */
…
/* ── 主題編輯器產生的到這裏 ── */
```

That part is written again whenever you change something in the editor, so don't edit it by hand. Your own CSS goes after it, and the editor leaves that alone.

## Fonts and pictures

- Put fonts and pictures in the theme's folder and use relative paths:

  ```css
  @font-face {
    font-family: "Sakura Serif";
    src: url(fonts/SakuraSerif.woff2) format("woff2");
    font-weight: 400;
  }
  :root { --w-font-title: "Sakura Serif", var(--w-font-fallback); }
  body { background: url(paper.png) repeat, var(--w-bg); }
  ```

- Use `woff2`; it's much smaller. Chinese fonts are big: keep only the characters you need, use them for titles only, or use a font that comes with Windows (Microsoft JhengHei, Microsoft YaHei, Segoe UI and so on).
- A font comes with its licence file (e.g. `fonts/OFL.txt`), and the licence must let you share it.
- A texture goes in `body`'s `background`, followed by `var(--w-bg)`, or the card colour is lost. The editor's Card texture → Picture does the same.

## Rules

- **Nothing from outside**: no `https://…` or `//…` addresses, no `@import` of outside CSS. A theme's CSS is in every widget's page, so reaching out would tell some server each time a widget opens; the pages' security policy blocks it anyway. Put fonts and pictures in the folder.
- **Size**: at most 10 MB and 200 files, and only CSS, fonts, pictures and text.
- **Leave widgets' words alone**: `content:` for decoration (the petal above, `content: ""`) is fine; using it to replace what a widget says makes the widget unreadable. On the market this is pointed out to the reviewer.
- **Mind the power**: widgets are open all day. No `animation: … infinite`, and no `transition` on what changes every second (figures, progress bars). A theme is on every widget, so one endless animation is a dozen widgets moving.
- **Keep text readable**: widgets sit on all kinds of wallpaper. With a low `backgroundOpacity`, or built on Type, use `--w-text-shadow` or a darker card.

## Try it, export it, share it

- **Try it**: saving applies it. FullWidget watches the themes folder; when `theme.css` or `theme.json` is saved, widgets using the theme load again. Click a theme on the Themes page to use it. To try it on one widget without changing the global theme, use My widgets → Look → Theme.
- **Look at different widgets**: put a clock, the weather, a to-do list, a countdown and the performance monitor up, so you see figures, lists, check boxes, input fields, progress bars and rings.
- **Export**: Themes page → the theme → Export gives a `.fwtheme` file (a zip of the theme's folder). Others double-click it, drop it on the Control Center or use Install a .fwtheme file… on the Themes page; they see what it is first and install it only when they say so.
- **The FullWidget market**: put the theme's folder in the market repository as `themes/<your-github-name>.<theme>/` and open a pull request. The rules are those above; the market's CONTRIBUTING.md has the details. You don't make the picture: the market's build draws the real clock and countdown in your theme.

## Have an AI make it

The easy way is AI Workshop → Design a theme: the AI is told the standard for you, is asked to fix what's wrong, and there are no files to move. Without a key, use Free mode: copy the prompt, paste the answer back.

To do it yourself, paste this whole guide into an AI (ChatGPT, Claude, DeepSeek, Qwen…), then add:

```
Using the guide above, make me a FullWidget theme:
- Look: [e.g. deep-sea blue see-through cards, a teal accent, thin monospaced figures]
- Built on: [instrument / type / paper, or "stands alone"]
- id: my.[name], name: [the name to show]
Give me the full contents of theme.json and theme.css. No outside addresses, no endless animations.
```

Then:
1. In the themes folder (`themes` in Settings → Data folder → Open), make a folder named after the id and put the two files in it.
2. Control Center → Themes: use it.
3. Not quite right? Tell the AI what you see and have it change `theme.css`; save it and the desktop shows the new look.

## Questions

**I changed theme.css and the widgets didn't change.**
Check the widgets use this theme: it's the one picked on the Themes page, or in My widgets → Look → Theme. Then check the CSS: turn on Settings → Developer mode, press F12 on a widget and look at Console and Elements.

**Built on Paper, why is the fibre still there?**
The base theme's `theme.css` loads first. To drop it, write `body { background: var(--w-bg); }` in your `theme.css`, or set Card texture to None in the editor.

**Why don't some widgets take my colours?**
The widget sets its own colours instead of using the `--w-*` variables. The built-in widgets all use them. For someone else's widget, add rules with `:root[data-widget="…"]`, or ask its author to use the variables.

**Can a theme look different by day and by night?**
Not by itself, but Automation can: a rule like "from 22:00 to 07:00, use this theme" switches back when the time is over.

**Do the user's Global tweaks override my theme?**
Yes. They come after the theme, so the user has the last word. Switching themes clears them.
