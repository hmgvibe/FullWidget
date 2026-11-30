# Making a FullWidget widget

FullWidget puts small web pages ("widgets") on the Windows desktop. A widget is a folder:

- `widget.json` — what the widget is (JSON; `//` comments allowed).
- `index.html` — the page. It links `style.css` and `main.js` with relative paths.
- `style.css`, `main.js` — and any other files the page uses (`.svg` pictures included).

## widget.json

```json
{
  "id": "my.example",            // keep the id you are given
  "name": "Example",             // or { "zh-TW": "…", "zh-CN": "…", "en": "…" }
  "description": "One line on what it shows",
  "version": "1.0.0",
  "entry": "index.html",
  "icon": "icon.svg",            // optional
  "size": { "width": 260, "height": 150, "minWidth": 180, "minHeight": 110, "grow": 1 },
  "permissions": [],             // only what the widget uses, see below
  "settings": [                  // the Control Center builds a form from these
    { "key": "city", "type": "text", "label": "City", "default": "", "private": true },
    { "key": "unit", "type": "select", "label": "Unit", "default": "c",
      "options": [{ "value": "c", "label": "°C" }, { "value": "f", "label": "°F" }] }
  ]
}
```

- `size`: the card's size in pixels. `"grow": 1` zooms the content with the card when the user makes it bigger.
- Setting types: `toggle`, `text`, `textarea`, `number` (`min`, `max`, `step`), `slider`, `select` (`options`), `color`, `font`, `date`, `folder`.
- `"private": true` on settings that are the user's own (a city, an address, a name, a date).
- Permissions: `"system"` (CPU, memory, network speed, drives, battery), `"notify"` (Windows notifications), `"audio"` (volume), `"media"` (what's playing), `"shell.open"` (open links in the browser), `"network:api.example.com"` (one host; `"network:*.example.com"` for its subdomains). Ask only for what the code uses.

## The page

`<body>` is the card: FullWidget gives it its background, corners, padding and shadow from the user's theme. Don't set them yourself. Style with these variables so the widget follows every theme:

- Colours: `--w-fg` (text), `--w-fg-muted`, `--w-fg-faint`, `--w-accent` (progress, highlights), `--w-on-accent`, `--w-warn`, `--w-danger`, `--w-rule` (thin lines), `--w-track` (empty part of a bar), `--w-control-bg`, `--w-hover`, `--w-bg-solid` (the card's colour, opaque).
- Fonts: `--w-font`, `--w-font-title`, `--w-font-num` (figures), `--w-font-display` (the one big number).
- Shape: `--w-radius`, `--w-padding`.
- Size text in `rem` (1rem = 14px, scaled by the user's font size).

Ready-made classes: `w-label` (small muted text), `w-num` (tabular figures), `w-display` (one big number), `w-title`, `w-rule` (a divider), `w-bar` (`<div class="w-bar"><i style="width:40%"></i></div>`, a progress bar), `w-input`, `w-btn` (`w-btn primary` for the main one), `w-check` (a checkbox).

Use meaningful class names (`.temp`, `.next-class`), not `.a1` or `.box2`: people change the look by aiming at them.

## main.js: the `widget` object

FullWidget provides a global `widget`; no import needed.

```js
widget.settings.get()                 // { key: value } from widget.json settings
widget.settings.get("city")
widget.settings.onChange((s) => …)    // the user changed a setting
await widget.storage.get("items")     // kept across restarts (JSON values)
await widget.storage.set("items", list)
widget.locale                         // "zh-TW", "zh-CN", "en"…
widget.t({ "zh-TW": "…", "zh-CN": "…", en: "…" })   // text in the user's language
const r = await widget.fetch(url, { method, headers, body })   // needs "network:<host>"
r.ok; r.status; await r.json(); await r.text()
widget.system.subscribe(["cpu", "memory", "network", "disk", "battery"], (d) => …, { interval: 1000 })  // needs "system"
await widget.notify({ title, body })  // needs "notify"
await widget.shell.open(url)          // needs "shell.open"
widget.keepFresh(load, { every: 30 * 60 * 1000 })   // runs load now, again on a timer and after the PC wakes
widget.appearance.onChange((a) => …)  // the theme or look changed (a.theme: "instrument", "type", "paper"…)
widget.log("something", value)        // shows in FullWidget's log
```

The full type definitions follow at the end.

## Rules

- No code, styles or fonts from the web: no `<script src="https://…">`, no CDN, no Google Fonts. Write it yourself or put the file in the folder.
- Use `widget.fetch` for the network (there is no `widget.net`), never `fetch`/`XMLHttpRequest`, and declare each host. Prefer free APIs that need no key.
- Keep data with `widget.storage`, not `localStorage`.
- Write the widget's text in the user's language.
- Keep it small and calm: update every second only what changes every second; no endless animations.
- Don't use `alert`, `confirm`, `prompt` or pop-up windows.
