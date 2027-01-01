# Interface design

The owner's words, 2026-12-31: the app looked "way too AI"; it should feel like an app from a large social or music
company, with Spotify and Instagram as references for UI and UX. This file replaces the interface parts of
`docs/research/visual-direction.md` (colour, type, shapes, copy). We take principles, never logos, fonts, icons, artwork
or signature colours.

## Direction

- **Product.** Tells a man what to wear today, from the clothes he owns.
- **Character.** Direct, quick, quiet.
- **World.** A photo studio: plain backdrop, one good light, clothes.
- **Moment.** The dressed mannequin. Everything else is black, white and grey.
- **Signature.** The backdrop takes a very dark (or very pale) tone of the outfit's main garment and changes with it.

Test for every element: does it help pick, find or add clothes? If not, it goes. Every feature stays reachable.

## Colour

No hue in the interface except red. Theme ids stay `dusk` and `linen` in stored data; people read Dark and Light.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#0e0e0f` | `#ffffff` | page |
| `--surface` | `#1a1a1c` | `#f3f3f4` | fields, chips, secondary buttons |
| `--raised` | `#232325` | `#ffffff` | sheets, menus, toasts |
| `--line` | `#2c2c2f` | `#e3e3e6` | 1 px dividers |
| `--control` | `#7a7a80` | `#85858c` | switch track, unselected outline (3:1) |
| `--text` | `#fafafa` | `#0e0e0f` | |
| `--muted` | `#a8a8ae` | `#66666c` | |
| `--accent` / `--on-accent` | `#fafafa` / `#0e0e0f` | `#0e0e0f` / `#ffffff` | the one primary action, the chosen item |
| `--like` | `#ff4356` | `#e0263a` | the filled heart only |
| `--danger` | `#ff6b6b` | `#c8202f` | delete, errors |

- No gradients, glows, coloured shadows, blur or glass in the interface. Shadow only under sheets, menus and toasts.
- Stage backdrop: the main garment's hue at low chroma, OKLCH lightness 0.16 to 0.22 dark, 0.90 to 0.95 light, plain or with
  one soft lighter patch behind the figure. It never lights the figure, cross-fades in 250 ms and is computed before it is
  needed. White clothes on light and black clothes on dark must still stand out.
- Stage light: neutral studio key and fill with a clean white rim. No sunset, horizon, wet floor or coloured rims; a soft
  contact shadow.

## Type

System sans for everything (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`): what both references use on the
web or advise, with nothing to load. No serif. Sizes in rem so that the reader's text size works.

| Role | Size/line | Weight |
|---|---|---|
| Screen title | 24/28 | 700 |
| Outfit name, sheet title | 17/22 | 600 |
| Body, rows, fields | 16/22 | 400 |
| Buttons, chips | 15/20 | 600 |
| Meta | 13/18 | 400, `--muted` |

Sentence case, normal tracking, tabular figures, no full stop on labels, titles and one-line messages.

## Shape and space

- 4 px grid. Gutter 16 on phones, 32 on computers. Inside a group 4 to 8, between groups 24 to 32.
- Buttons and chips are pills: 48 high for main actions, 32 for chips. Secondary is filled `--surface`, never outlined.
- Fields: filled, radius 12, no border until focus. Sheets: top corners 20, a grab handle, a centred title, a visible close.
- Photo tiles: radius 0, 1 px gaps, edge to edge. No cards, and never a card in a card: use space or a 1 px line.
- Rows: 52 high, icon 24 in one column, chevron or switch at the end.
- Icons: one set, 24 px, 1.75 stroke, outline; filled when on or current. Our own drawings.
- Targets at least 44 px, 48 in the bottom bar.

## Screens

**Bottom bar (phones).** Four icons and no words: Today, Wardrobe, Add, Account. Filled and `--text` when current, outline and
`--muted` otherwise. No pill, no glow. 1 px line on top, solid background, safe area. Names stay for screen readers and as
tooltips. Computers: a left rail with the same icons and words.

**Today.** The outfit is the song that is playing. The figure fills everything above the controls, from the very top. On it:
weather and occasion as one small line, top left; a small turn-round icon, top right. Under it one line: outfit name (17/600)
with the heart at its end. Then the transport row: Back (icon), Wear today (the one filled pill), Next (icon). Nothing else.
Swiping up, or the small chevron by the name, opens the sheet: piece thumbnails, then plain rows for save, not for me,
laundry, with the reason as one muted line only when it states a fact that can be checked. Double tap on the figure likes it, with a heart that pops once. Dragging the figure only ever turns it.
The end of the day's outfits and a waiting laundry question must be noticed with the sheet closed.
The app offer never appears on this first view on phones; it is a row in Account, and one line on a computer.

**Piece sheet.** Photo, name, one meta line, then rows: Wear with this, Put in the wash, Open in wardrobe.

**Wardrobe.** Title row with search and select as icons. One scrolling chip row; the chosen chip is inverted. Sort and flags
in one sheet behind one icon. Then the grid: 3 columns on phones, 5 to 8 on computers, 3:4 tiles, no captions, small corner
marks for favourite, wash and needs a look. Clothes and Saved are underlined tabs. Saved outfits are square collages.
The first photo starts within 170 px of the top on a phone.

**Item.** Image first and large, front and back by swipe with dots and buttons. Name, one meta line, a row of icon actions, then
rows. Editing is rows with their value and a chevron. Delete is the last row, in red.

**Add.** Two choices at once: take photos, choose photos. No instruction paragraph; the tip lives on the camera screen. What
is uploading shows as tiles with their own progress. "Needs a look" is one row with a count that opens the first item, with the pieces to
check listed under it. Computers have a drop area and the latest pieces below.

**Sign in.** The word Wardrobe, two fields, Log in, Forgot password, and Create account at the bottom. No picture, no slogan.
**Onboarding.** Two steps, skippable, one question or action each.
**Account.** Rows in groups with small muted headings. Log out, then delete account, last. Admins also have a People row.
**People (admins).** Back, title, count, and Add person as an icon. A search field, then one row a person: email, one muted
line (last used, joined), status at the end when it is not active. A row opens a sheet with what can be done.

## Words

Say what it is or does: Log in, Add photos, Wear today, Try again, Undo. No slogans, no explaining what is already visible, no
poetry in outfit names ("Cream sweater, blue jeans"). Sentences only for errors, permission, legal text and deleting.

## Motion and speed

- Press 90 ms, small things 150 in and 100 out, sheets 280 in and 200 out, `cubic-bezier(.2,.7,.2,1)`. Transform and opacity only.
- Button feedback (press, busy ring, tick, nudge, the two sounds): `docs/CONTRACTS.md`, "Button feedback". Every action uses it.
- Likes, saves and wash marks show at once and sync after; undo in the toast.
- A screen that is already downloaded shows without a loading state. Under 1 s nothing spins; longer waits get placeholders in
  the exact shape of what comes.
- Nothing loops while idle. Reduced motion keeps fades only.
