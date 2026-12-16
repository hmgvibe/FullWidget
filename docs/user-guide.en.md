# FullWidget 2.0 user guide

How to use what 2.0 adds: themes of your own, desks, the AI Workshop, the Workbench, Automation and Glance. Putting widgets up, changing their look and layouts were there in 1.x and explain themselves in the app, so they aren't covered here.

繁體中文：[使用說明](使用說明.md)　·　简体中文：[使用说明](使用说明.md)

Everything starts in the **Control Center**: left-click the FullWidget icon in the system tray.

- [Themes of your own](#themes-of-your-own)
- [Desks: a whole desktop to share](#desks-a-whole-desktop-to-share)
- [AI Workshop: a widget from a sentence](#ai-workshop-a-widget-from-a-sentence)
- [One sentence, a whole desk](#one-sentence-a-whole-desk)
- [Workbench: write it, arrange it yourself](#workbench-write-it-arrange-it-yourself)
- [Design a theme from scratch](#design-a-theme-from-scratch)
- [Automation](#automation)
- [Glance](#glance)
- [Accent colour](#accent-colour)
- [Privacy](#privacy)

---

## Themes of your own

Control Center → Themes.

- **Switch themes**: click one. My widgets → pick a widget → Look → Theme changes just that widget.
- **Save as a new theme…**: keeps the current theme with your Global tweaks as a theme of your own. Build it on one of the built-in themes, and the touches widgets have for that theme stay; or make it stand alone, and widgets show their plain look.
- **Edit**: under a theme of your own, press Edit to set the card colour, text colour, accent, fonts, corners, shadow, card texture and the shape of check boxes and buttons. Widgets on the desktop follow each change at once. Every setting can be reset to the base theme's.
- **Export and install**: Export gives a `.fwtheme` file. Others double-click it (or drop it on the Control Center, or press Install a .fwtheme file… on the Themes page); they see what it is first and install it only when they say so.
- **Themes on the market**: FullWidget Market → Themes. Install one to use it; you're told when there's a new version. A market theme can't be edited directly: Copy to edit gives you your own copy.
- **Shortcuts**: at the bottom of the Themes page, one per theme, plus Next theme.
- **Layouts with a theme**: when managing layouts, give each one a theme, and switching layouts switches the theme too.

To make one from scratch, on top of no built-in theme, see [Design a theme](#design-a-theme-from-scratch); for a more unusual theme written in CSS, the [theme guide](theme-guide.en.md).

## Desks: a whole desktop to share

A desk (`.fwdesk`) is a whole desktop: which widgets, where, set up how, with which theme, and the wallpaper if you like.

**Share your desktop**
1. Control Center → My widgets → Desks… → Export a desk.
2. Choose whether to include the wallpaper. Each widget's settings can be ticked one by one; those marked personal (a city, a feed address, a countdown's name and date) start unticked. What widgets keep, like notes and to-dos, never goes in.
3. Save the `.fwdesk` file and send it. To share it with everyone, submit it to the FullWidget Market.

**Use someone else's desk**
1. Double-click the `.fwdesk` file, drop it on the Control Center, or Desks… → Import a desk…. Or find one under FullWidget Market → Desks.
2. You see what it is first: a picture, the widgets it uses (installed, on the market, in the file, not found), the permissions they need, the theme and the wallpaper.
3. See it on the desktop lays it over your screen, arranged for your screen's size.
4. Apply it if you like it. Missing widgets are installed first (you're asked about their permissions). The desk becomes a new layout, so your own desktop is still there to switch back to; the note after applying has Switch back too.

A screen of another size or scale than the one the desk was made on is fine: places are scaled to fit.

## AI Workshop: a widget from a sentence

AI Workshop in the Control Center's sidebar.

**First, how to use an AI** (switch at the top)
- **Free mode**: no key needed. Write what you want, press Copy prompt, paste it into any AI chat (DeepSeek, Qwen, Kimi, ChatGPT…), then paste the AI's whole answer back (Paste answer…).
- **API mode**: FullWidget asks the AI service you chose directly, and fixes errors by itself. First, in Settings → AI Workshop, pick a service, enter your own key and press Test the connection. DeepSeek, Qwen, Kimi, Zhipu GLM, OpenAI, Claude, Gemini and OpenRouter are built in; any service using OpenAI's format can be added by its address.

**Make a widget**
1. Under What widget would you like?, write a sentence ("a timetable with the current lesson lit up") and press Start.
2. The finished widget appears beside it, ready to click and use.
3. Not quite? Keep talking: "bigger text", "compare with yesterday".
4. **Point at what to change**: press Pick above the preview and click a part of the widget (drag a box for an area, hold Ctrl for more), then write "make this green": the AI changes only that.
5. **Change the look without the AI**: with a part picked, the panel beside it sets colours, type, spacing, corners, border and shadow.
6. **Versions**: each change is kept as a version. Undo and redo at the top step back and forth; in the list of versions, Go back to it, or pick two and compare them side by side.
7. Happy with it? Put on desktop. If the widget wants to reach websites or use other features, they're listed first and it goes up only when you agree. After later changes, press Update on desktop.

**Change an existing widget**: My widgets → pick a widget → Change with AI. A built-in or market widget is copied as your own; the original stays as it was.

**Share it**: Export .fwz… saves a widget file; Submit… checks it against the market's rules first, then tells you how to submit it.

## One sentence, a whole desk

Switch the AI Workshop to Arrange the desk at the top.

1. Under What kind of desk would you like?, write a sentence ("a desk for writing my thesis, dark and simple") and choose the screen.
2. The AI picks widgets, fills in their settings and picks a theme, and they're laid out on the screen around your wallpaper: in its calm areas, off faces, with an accent that suits its colours. FullWidget looks at the wallpaper on this PC first (where it's calm or busy, where faces are, its main colours) and the AI gets what it found; only when the model can see pictures and Send screenshots is on does a small copy of the wallpaper go too.
3. See it on the desktop lays it over your screen. In the box below, say one more thing: "a bigger clock", "to-dos on the left".
4. Apply it if you like it: it becomes a new layout, and your desktop is there to switch back to.
5. Widgets the AI wanted that don't exist yet are listed, and can be handed to the AI Workshop to make in one go.

## Workbench: write it, arrange it yourself

Workbench in the Control Center's sidebar; no AI.

**Write a widget**
1. Write a new widget and give it a name.
2. On the left is the code (tabs for the page, style, script and widget.json), in the middle a live preview: pause typing and it loads again.
3. Pick a part to set its colours, size and spacing in the panel on the right; changes are written back to the CSS.
4. Ctrl+S keeps a version; Ctrl+Z undoes a run of typing.
5. Put on desktop. How to write widgets: the [widget guide](widget-guide.en.md).

**Arrange a desk**
1. Arrange a new desk and pick the screen. In the middle is that screen, made small, with your wallpaper.
2. Drag widgets in from the library on the left, or click one to put it in a free place. Moving and resizing line up with the screen's edges and other widgets; the arrow keys nudge, Delete removes.
3. The panel on the right sets each widget's settings and look, and the desk's theme.
4. See it on the desktop lays it over the real screen; Apply makes it a new layout. You can also Start from your desktop.

## Design a theme from scratch

Both the AI Workshop and the Workbench have Design a theme at the top. What you make stands alone, on top of no built-in theme: colours, card, lines, type and shadow are all yours. The touches widgets have for the built-in themes don't appear; widgets show their plain look.

1. **AI Workshop**: say what it should look like ("old newspaper: cream paper, serif type, vermilion accents") and press Start designing. Not quite? Keep talking. In API mode, text or lines that can't be read go back to the AI to fix; in Free mode, copy the prompt and paste the answer back.
2. **Workbench**: give it a name and start from a plain draft. Write `theme.css` and `theme.json` on the left; pause, and you see the new look.
3. In the middle a set of real widgets wears the theme, with sample contents. Switch what's behind them at the top (your wallpaper, dark or light) to see that it reads anywhere.
4. Style on the right sets it without code: colours, lines, the card, type and shapes. When the card goes from dark to light or back, lines and quiet text follow so they stay readable.
5. Each change is kept as a version: undo it, go back to an old one, or compare two side by side.
6. Save keeps the theme on the Control Center's Themes page and leaves the desktop as it is; after later changes, Save again updates it. To wear it now, press Use theme. Changed your mind? Change back brings back the old theme, your tweaks included. If the desktop is already wearing the theme, saving updates the desktop too.

The two share their drafts, so a theme the AI made can be carried on in the Workbench. Submit… checks it against the market's rules; you can also export a `.fwtheme` file for others.

## Automation

Automation in the Control Center's sidebar: a desktop that changes with what you're doing.

**A rule** reads like a sentence: "when [conditions], then [actions]". Conditions and actions are small pieces you click to change in place.

- **Conditions**: a program in front (or just open), the time and day of the week (past midnight too), how many screens, on battery or plugged in, something playing, a program full screen, a network you're on. Ask for all of them or any; most can be turned around ("not").
- **Actions**: switch to a layout, switch theme, show some widgets only then, hide some widgets then.

**How it works**
- Higher rules win. A change has to last 3 seconds before anything switches, so flicking between programs doesn't make the desktop jump.
- When a rule lets go, the layout and theme go back to what they were (the Global tweaks too). If you changed them yourself meanwhile, yours stay.
- Showing and hiding widgets is for the moment only; their settings don't change.
- Now, beside the rules, shows what the rules see: the program in front, the time, screens, power, media, networks. You can tell why a rule holds or doesn't.
- With no rules, a few examples are offered: click one, then fill in what's missing.
- The switch at the top turns all of it off at once.

## Glance

Press **Ctrl+Alt+G**: every open widget comes above all windows, over a faint dark veil, for a look. Widgets hidden by Hide all widgets, the full-screen pause or Automation come out too.

Press it again, press Esc, click the veil or switch to another program, and they all go back.

Change the shortcut in Settings → Shortcuts.

## Accent colour

Settings → General → Accent colour changes FullWidget's own interface: the Control Center, the AI Workshop, the Workbench, the developer guide and the menus. Pick one of the colours, follow Windows' accent colour, or type your own colour code; it applies at once. A colour too dark to read is made lighter.

Widgets on the desktop keep their colours; change those on the Themes page.

## Privacy

- FullWidget has no accounts, ads or telemetry, and no server of its own.
- **AI Workshop**: in API mode, what you ask for and the files of the widget being made go, with your own key, to the AI service you chose. What widgets keep (notes, to-dos…) and your other widgets don't. The key is stored on this PC with Windows' encryption, never in the settings, backups or logs. Free mode sends nothing: the prompt goes on the clipboard and you paste it yourself.
- **One sentence, a whole desk**: in API mode, what you say, the widgets and themes you can use (names, descriptions, settings), the screen's size, and what FullWidget found looking at your wallpaper on this PC. The wallpaper itself goes, made small, only when the model can see pictures and Send screenshots is on. Your widgets' settings and what they keep don't go.
- **Automation** decides everything on this PC; it doesn't connect.
- **Desks**: what widgets keep never goes in; you decide on personal settings.

The full details are in [the README's privacy section](../README.md#privacy).
