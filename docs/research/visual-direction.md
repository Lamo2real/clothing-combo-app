# Visual direction: "Last Light Tailoring"

> **Interface parts replaced.** On 2026-12-31 the owner asked for an app like those of large social and music companies.
> [`docs/design.md`](../design.md) now decides colour, type, shapes, layout, motion and words, and wins over this file.

Research date: 31 December 2026. An original direction for a menswear wardrobe web app whose home screen is today's outfit on a rotatable 3D mannequin.

**What we borrow:** mood, light, colour relationships and composition. **What we never borrow:** logos, fonts, artwork, characters, names, maps, UI assets or monograms (see section 6).

How to read this:

- **[Saw]** = observed directly on the cited page on the research date.
- **[Reported]** = stated by a cited secondary source, not verified by us.
- **[Inference]** = our judgement or design decision. Sections 2 to 7 are decisions unless marked otherwise.

Limits of the research: trailers were **not** played back frame by frame. Image observations come from official stills and site imagery. No phone testing has been done, so every performance number is a target.

---

## 1. Observed traits

### Sources

- Official site: <https://www.rockstargames.com/VI>
- Media and screenshots: <https://www.rockstargames.com/VI/media>, <https://www.rockstargames.com/VI/media/screenshots>
- "Only in Leonida": <https://www.rockstargames.com/VI/only-in-leonida>
- Site motion audit (May 2025): <https://motion.dev/blog/supercharging-the-gta-vi-website-with-motion>
- Trailer tech coverage (secondary): <https://libertycity.net/news/gta-6/8997-digital-foundry-analyzes-gta-6s-second.html>, <https://rockstarintel.com/digital-foundry-reacts-to-gta-6-trailer-astonishing-detail-but-60fps-mode-unlikely/>
- Luxury reference: <https://us.louisvuitton.com/eng-us/homepage>

### Light, sky, atmosphere

- [Saw] A home-page city shot at dusk: indigo-violet sky at the top, lavender in the middle, a narrow coral-to-crimson band on the horizon, then warm window and dock lights over dark blue water.
- [Saw] Light sources repeat in the water as long, broken vertical streaks.
- [Saw] One still uses a low sun as a hard backlight with a starburst, a warm rim on shoulders and arms, and soft fill on the face. The clouds hold detail and are not clipped to flat white.
- [Saw] One landscape still layers a dark tree silhouette, warm ground and a pale hazy skyline. Haze separates near from far.
- [Saw] Night and interior stills use one dominant coloured light (violet-blue, or red and blue) with deep, tinted shadows. Daylight stills are far more neutral: olive, tan and khaki.
- [Reported] Lighting relies on ray-traced global illumination, with indirect bounce light most visible on characters. Ray-traced reflections appear on smaller water bodies, screen-space reflections on larger water and glass.

### Palette samples (approximate)

[Saw] Averaged from downscaled official stills in the browser: darkest 10 %, middle tones, brightest 10 %. These are measurements of compressed images, not brand colours.

| Kind of still | Shadow | Mid | Highlight |
|---|---|---|---|
| Golden sunset landscape | `#170B03` | `#6A452D` | `#F1E0C2` |
| Backlit late sun | `#231B13` | `#856851` | `#F4F0E8` |
| Violet night interior | `#060320` | `#3038AD` | `#AB9CF1` |
| Blue dusk street | `#08070F` | `#353951` | `#AF94BB` |
| Teal water by day | `#0F2837` | `#32746F` | `#C1E1D2` |
| Pink-violet evening | `#3F2552` | `#925598` | `#D0A3E4` |

[Inference] Shadows are never neutral black. They lean towards the colour of the sky or the ground. Highlights are warm ivory more often than pure white.

### Lens and framing

- [Saw] People are often framed low and close, with a foreground object (car door, window frame) making a frame within the frame.
- [Saw] Wide establishing shots put the horizon near the middle and give the sky plenty of room.
- [Inference] Character shots read as moderate-to-long lenses with shallow but not extreme depth of field. Lens values are not published.

### Skin and cloth

- [Saw] Skin shows pores, stubble, arm hair and warm light bleeding at thin edges. It is matte with small specular patches, not plastic.
- [Saw] Cloth reads by weave and wear: ribbed cotton, faded screen print, denim seams and a soft sheen at grazing angles.
- [Reported] Improved skin shading, self-shadowing and hair rendering ([RockstarINTEL](https://rockstarintel.com/digital-foundry-reacts-to-gta-6-trailer-astonishing-detail-but-60fps-mode-unlikely/)). We found no source that analyses the cloth technique.

### Key art and typography

- [Saw] Cover art is a grid of illustrated panels with thick dark-violet gutters, in pink, violet, peach and teal.
- [Saw] The site uses its own "ArtDeco" families (regular, medium, bold, condensed bold). Big headings are tall, condensed, uppercase and cream. Body text is a rounded geometric sans.
- [Saw] One intro sentence is large, centred and filled with a coral-to-amber gradient on near-black.
- [Inference] Feel: tall and confident display type against quiet, friendly text.

### Website layout and motion

- [Saw] Near-black indigo pages, large rounded media cards, pill buttons, one compact pink "buy" pill that stays at the top, and very large areas of imagery.
- [Saw] Computed CSS: most common transitions are `1s ease-out`, then `.15s ease-out`, `.2s ease-in-out` and `.5s ease-in-out`. Backgrounds are layered linear and radial gradients. The home page had 2 video and 3 canvas elements.
- [Saw, via the audit] Scroll-driven reveals, pinned sections and masks built with GSAP ScrollTrigger. The same audit reports slow loading, layout thrashing and low frame rates ([motion.dev](https://motion.dev/blog/supercharging-the-gta-vi-website-with-motion)).
- [Inference] Borrow the calm cinematic reveals. Do not borrow the scroll hijacking.

### Luxury reference

- [Saw] The Louis Vuitton home page is mostly full-bleed photography, one centred headline and one underlined text link. Chrome is thin, buttons are black or outlined pills, and there is a visible pause control for motion.
- [Inference] Luxury here means restraint: one subject, one action, generous space.

---

## 2. Our direction

**One sentence:** a well-cut navy jacket seen at the last hour of sun, on a quiet terrace after rain.

Rules:

1. **The scene carries the sunset. The interface stays calm.** Gradients live in the sky behind the mannequin, never on buttons, text or cards.
2. **Clothes keep their true colour.** Warm the light around garments, not the garments themselves.
3. **One primary action per screen.**

### Colour tokens

Ratios are WCAG 2.x contrast, computed for these exact hex values. `bg / surface / raised` means the ratio against each of the three backgrounds. OKLCH values are converted from the hex.

#### Dark ("dusk", default)

| Token | Hex | OKLCH | Contrast bg / surface / raised | Use |
|---|---|---|---|---|
| `bg` | `#10121F` | `oklch(18.7% 0.027 276.8)` | n/a | page |
| `surface` | `#191C2B` | `oklch(23.1% 0.029 275.2)` | n/a | sheets, cards |
| `raised` | `#232637` | `oklch(27.4% 0.032 276.4)` | n/a | menus, pressed |
| `line` | `#34384A` | `oklch(34.5% 0.032 274.9)` | 1.60 / 1.46 / 1.29 | decorative dividers only |
| `control` | `#767B93` | `oklch(58.7% 0.037 275.9)` | 4.45 / 4.04 / 3.58 | input and button borders |
| `text` | `#F3EDE3` | `oklch(94.8% 0.015 80.7)` | 15.98 / 14.52 / 12.85 | body |
| `muted` | `#B9B2A8` | `oklch(76.7% 0.016 77.0)` | 8.86 / 8.05 / 7.12 | secondary |
| `accent` | `#F2B279` | `oklch(81.1% 0.105 62.2)` | 10.12 / 9.19 / 8.13 | primary CTA fill |
| `on-accent` | `#1C1420` | `oklch(20.7% 0.026 314.2)` | 9.76 on `accent` | CTA label |
| `coral` | `#F09089` | `oklch(75.2% 0.118 24.7)` | 8.03 / 7.29 / 6.45 | saved, favourite |
| `dusk` | `#B3A6E6` | `oklch(75.9% 0.092 293.4)` | 8.43 / 7.66 / 6.78 | links, info |
| `success` | `#9CC9A4` | `oklch(79.4% 0.070 149.9)` | 10.02 / 9.10 / 8.05 | done |
| `danger` | `#FF9D90` | `oklch(79.3% 0.119 28.2)` | 9.29 / 8.43 / 7.46 | errors |
| `focus` | `#FFD6A8` | `oklch(90.0% 0.075 69.9)` | 13.68 / 12.43 / 11.00 | 2 px focus ring |

#### Light ("linen")

| Token | Hex | OKLCH | Contrast bg / surface / raised | Use |
|---|---|---|---|---|
| `bg` | `#F6F1E8` | `oklch(96.0% 0.013 82.4)` | n/a | page |
| `surface` | `#FFFBF5` | `oklch(99.0% 0.009 78.3)` | n/a | sheets, cards |
| `raised` | `#ECE4D7` | `oklch(92.2% 0.019 80.1)` | n/a | menus, pressed |
| `line` | `#DDD3C3` | `oklch(87.1% 0.024 79.7)` | 1.32 / 1.44 / 1.17 | decorative dividers only |
| `control` | `#837969` | `oklch(58.1% 0.027 79.6)` | 3.81 / 4.15 / 3.39 | input and button borders |
| `text` | `#171A2B` | `oklch(22.4% 0.033 275.7)` | 15.31 / 16.71 / 13.65 | body |
| `muted` | `#5A554E` | `oklch(45.2% 0.013 76.5)` | 6.56 / 7.16 / 5.85 | secondary |
| `accent` | `#1F2A4A` | `oklch(29.2% 0.061 268.2)` | 12.54 / 13.69 / 11.18 | primary CTA fill (navy) |
| `on-accent` | `#FFFBF5` | `oklch(99.0% 0.009 78.3)` | 13.69 on `accent` | CTA label |
| `brass` | `#8A4C17` | `oklch(48.2% 0.105 56.1)` | 5.97 / 6.51 / 5.32 | warm text accent |
| `coral` | `#A33A45` | `oklch(50.0% 0.139 17.5)` | 5.75 / 6.27 / 5.12 | saved, favourite |
| `dusk` | `#554A93` | `oklch(45.6% 0.116 287.8)` | 6.70 / 7.31 / 5.97 | links, info |
| `success` | `#2C613D` | `oklch(44.6% 0.082 152.2)` | 6.47 / 7.06 / 5.77 | done |
| `danger` | `#9E2D29` | `oklch(47.1% 0.150 26.7)` | 6.52 / 7.12 / 5.82 | errors |
| `focus` | `#8F4718` | `oklch(48.1% 0.113 49.5)` | 6.06 / 6.61 / 5.40 | 2 px focus ring |

Never put text straight on the sky. Put it on a `surface` sheet, whose contrast is known.

#### Old money garments against the scene

| Garment | Hex | vs dark `bg` | vs dusk sky mid `#6E5A86` | vs horizon `#C9807A` | vs light backdrop `#E9DACD` |
|---|---|---|---|---|---|
| Navy | `#1F2A44` | 1.31 | 2.36 | 4.65 | 10.44 |
| Beige | `#C9B79A` | 9.50 | 3.09 | 1.56 | 1.43 |
| Brown | `#5A3E2E` | 1.92 | 1.60 | 3.17 | 7.11 |
| Grey | `#7D7F84` | 4.64 | 1.51 | 1.31 | 2.93 |

[Inference] Navy and brown disappear against the dark page, and beige and grey can melt into the sky. So: keep the glow behind the torso and legs, always keep the warm rim light and the cool rim light, and name each colour in text in the outfit list. Garment edges are pictorial, so test them by eye with these four colours before shipping.

#### Sky gradients (our own)

```css
--sky-dusk: linear-gradient(180deg, #232850 0%, #6E5A86 46%, #C9807A 68%, #EDB48A 74%, #2A2233 75%, #10121F 100%);
--sky-linen: linear-gradient(180deg, #C3CEDF 0%, #E9DACD 58%, #F5DFC2 74%, #D8CBB8 75%, #F6F1E8 100%);
```

### Type

Two families, both SIL OFL 1.1, self-hosted, latin subset, `font-display: swap`.

| Role | Family | File | Weight on the wire |
|---|---|---|---|
| Display: outfit name, screen titles, item names | [Newsreader](https://fontsource.org/fonts/newsreader) | static 500 woff2 | 25,148 bytes |
| UI and body | [Instrument Sans](https://fontsource.org/fonts/instrument-sans) | variable 400–700 woff2 | 29,248 bytes |

Total about 54 kB. Sizes are from the `@fontsource` 6.0.x package index on jsDelivr. Check them again when you pin versions. Latin-only covers Swedish and most Western European text. Add `latin-ext` only if needed.

- Scale (px / line height): 13/18 caption, 15/22 secondary, 17/26 body, 22/28 title, 32/36 display, 44/48 desktop hero.
- Body is never below 15 px. Inputs are 16 px or larger, so iOS does not zoom.
- Sentence case. No tracked uppercase labels. Tabular figures for counts.

### Spacing, radius, depth

- Spacing: 4, 8, 12, 16, 24, 32, 48, 72. Screen gutter 16 on phones, 32 on desktop.
- Radius: 8 chips and thumbnails, 14 cards and inputs, 24 sheets, full pill for primary buttons only.
- Depth: tone steps and one soft shadow on sheets. No `backdrop-filter` over the live canvas.
- Targets: at least 44 × 44 px. Primary CTA is 52 px tall.

### Layout

**Phone (design at 390 × 844, verify at 360 × 640)**

- The scene is full-bleed to the top, using `100svh` and safe-area insets.
- Bottom sheet, resting at about 30 % height: outfit name, one line of garments, then `Back` · **Wear today** · `Next` in the thumb zone.
- Tab bar below: Today, Wardrobe, Add.
- On short screens the sheet collapses to the name and three controls.

**Desktop (900 px and up)**

- Two columns: scene 60 %, detail panel 40 % (min 360, max 480 px).
- Tabs move to a slim left rail. Content max width 1280 px.
- Left and right arrow keys mean back and next. All actions are reachable by keyboard.

---

## 3. 3D scene recipe (three.js)

Colour values and intensities are **starting points to tune by eye**, not measured results. They assume a current release with physical light units and sRGB output.

### Renderer and tone mapping

```js
renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.toneMapping = NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
```

- `NeutralToneMapping` is listed in the [WebGLRenderer docs](https://threejs.org/docs/pages/WebGLRenderer.html). [Khronos PBR Neutral](https://www.jonpeddie.com/news/khronos-releases-tone-mapper-specifications/) is designed to keep product colours true, which matters more here than a filmic look. Compare once with `AgXToneMapping`, and keep Neutral unless navy, brown and beige still match their swatches.
- The sky is a **CSS gradient behind a transparent canvas**. It costs no GPU shading and is not tone-mapped.

### Lights

The mannequin faces +Z, towards the camera. Positions are in metres.

| Light | Type | Colour | Intensity | Position | Job |
|---|---|---|---|---|---|
| Golden key | `DirectionalLight` | `#FFC48E` | 2.8 | (2.6, 2.0, 2.2), low, about 25° up | shape and warmth |
| Warm rim | `DirectionalLight` | `#FF8F6E` | 2.2 | (-2.0, 1.8, -2.4) | sunset edge |
| Cool rim | `DirectionalLight` | `#8FA4FF` | 1.2 | (2.4, 2.6, -2.0) | separates navy and brown |
| Sky fill | `HemisphereLight` | sky `#A7AEDC`, ground `#5A4034` | 0.9 | n/a | tinted shadows, bounce |

In light mode, use key `#FFE2C2` at 2.4, halve both rims and raise the fill to 1.3.

### Environment

- Build a tiny gradient scene (sky colours plus one warm emissive card), run `PMREMGenerator.fromScene()` once, set `scene.environment` with `environmentIntensity` about 0.5. Then dispose of the generator. No HDRI download.
- [RoomEnvironment](https://threejs.org/docs/pages/RoomEnvironment.html) is an acceptable first placeholder, but it gives no dusk tint.

### Materials

- Wool, cotton, knit: `MeshStandardMaterial`, roughness 0.75–0.95, metalness 0, a small tiling normal map (512 px) for the weave.
- Sheen needs `MeshPhysicalMaterial`, which the [docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html) say costs more per pixel. Use it only on the high tier, for flannel, velvet or cashmere (`sheen` 0.4, `sheenRoughness` 0.8).
- Leather shoes and belt: roughness 0.35–0.5.
- [Inference] Make the mannequin a tailor's form with a matte warm stone or wood finish. Realism should come from cloth and light. A half-real face reads as uncanny and is expensive.
- The user's garment photos are not 3D scans. Use them for colour and pattern on a small set of well-made garment meshes, and show the real photo in the item list so nothing is misrepresented.

### Ground, wet reflection, haze

- Ground: a 6 m disc, colour `#171522`, roughness 0.35, edge faded with a radial alpha map.
- Contact shadow: one pre-baked soft blob texture (256 px) under the feet.
- Wet look (high tier): a mirrored copy of the mannequin under a semi-transparent ground, visible only in a small patch near the feet, opacity about 0.18, fading downwards. No `Reflector` render target.
- Haze: `scene.fog = new Fog('#8E6A80', 7, 14)` applied to the ground and distant props only, not the mannequin.
- No bloom, depth of field or screen-space effects. Get the glow from the CSS sky, for example a soft radial sun behind the shoulder.

### Camera and framing

- `PerspectiveCamera` with vertical FOV **24°** (about an 85 mm portrait lens).
- Position (0, 1.05, 5.3), looking at (0, 0.98, 0). A 1.85 m figure then fills about 82 % of the frame height.
- Shift the framing with `setViewOffset` so the figure sits above the bottom sheet, without tilting the camera.
- Default pose is turned 15° from front, a three-quarter view.
- Drag horizontally to rotate, with slight inertia. `touch-action: pan-y`. No pinch-zoom or vertical orbit on Today. Provide "Rotate left" and "Rotate right" buttons for keyboard and assistive users.
- Item focus: ease the camera to torso (distance 2.8), legs or shoes over 500 ms.

### Render on demand

Render only while dragging, settling, transitioning or loading, then **stop**. Pause when the tab is hidden or the canvas is off screen. There is no idle spin.

### Tiers

| | High | Low (weak phone) |
|---|---|---|
| Pixel ratio | up to 1.75 | 1 |
| Lights | 3 directional + hemisphere | key + warm rim + hemisphere |
| Shadows | one 1024 px map from key | baked blob only |
| Reflection | mirrored patch | none |
| Materials | standard, sheen on some | standard, no normal maps |
| Textures | 1024 px | 512 px |
| Anti-alias | on | off |
| Triangles / draw calls | ≤ 80k / ≤ 30 | ≤ 35k / ≤ 15 |

- Start low on a weak signal (`deviceMemory` ≤ 4, `saveData`, or a software renderer). `deviceMemory` is not available everywhere, so also measure the first 30 rotating frames and step down if the average is over 22 ms.
- **No WebGL, lost context or load failure:** show a pre-rendered still of the mannequin on the same CSS sky, with the outfit list and all buttons working.

---

## 4. Motion spec

Principles: motion explains cause and effect, only `transform` and `opacity` animate in the UI, input is never blocked, and every animation can be interrupted. See [web.dev on animation performance](https://web.dev/articles/animations-guide).

### Tokens

| Token | Value |
|---|---|
| `--dur-press` | 90 ms |
| `--dur-fast` | 160 ms |
| `--dur-base` | 280 ms |
| `--dur-slow` | 480 ms |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` |
| `--ease-in` | `cubic-bezier(0.55, 0, 1, 0.45)` |
| `--ease-both` | `cubic-bezier(0.65, 0, 0.35, 1)` |
| `spring-ui` | stiffness 320, damping 32, mass 1 |
| `spring-soft` | stiffness 170, damping 24, mass 1 |
| `spring-pop` | stiffness 420, damping 26, mass 1 |

Every button: scale to 0.97 on press (`--dur-press`), back with `spring-ui`.

### Moments

| Moment | Motion | Haptic (ms) | Reduced motion |
|---|---|---|---|
| **Next outfit** | Name and list: old moves -24 px and fades (160 ms, `ease-in`), new arrives from +24 px (280 ms, `ease-out`). Mannequin turns 30° with `spring-soft`, garments swap mid-turn. | 10 | 160 ms crossfade of text and canvas, no turn |
| **Back** | Exact mirror of Next | 10 | same crossfade |
| **Save / Wear today** (signature) | Button dips to 0.97, springs with `spring-pop`. A warm light band crosses it (`translateX`, 480 ms, clipped). Label crossfades to "Wearing today" with a tick scaling 0.6 → 1. A pre-made warm glow layer behind the mannequin fades 0 → 0.5 → 0 over 700 ms, like the sun catching him. | 12, pause 40, 18 | label and tick swap with a 160 ms fade |
| **Photo captured** | White-ivory flash layer 0 → 0.7 → 0 (180 ms), once only. The frozen frame scales to 0.92, then flies to the tray with `spring-ui`. | 20 | no flash, no flight: thumbnail fades into the tray |
| **Upload complete** | Progress bar fills with `scaleX`. Tile fades from 0.6 to 1 and scales 0.98 → 1 (280 ms), a tick fades in. Several finishing together stagger by 40 ms, up to 6. | 10, pause 60, 10 (once per batch) | opacity only |
| **Tab change** | Indicator slides with `spring-ui`. Content fades and rises 8 px (200 ms). | none | instant indicator, 120 ms fade |
| **Sheet open / close** | `translateY` with `spring-ui`, scrim fades | none | fade only |
| **Error** | Button shifts ±4 px twice (240 ms total) with a text message | 30 | message only |

Do not show success before the server has confirmed it. "Wear today" may be optimistic if it visibly rolls back with a message on failure.

### Haptics

Use `navigator.vibrate?.()` as a bonus only. Safari on iOS does not support it ([caniuse](https://caniuse.com/vibration)), so feedback must be complete without it. Vibrate only after a user action, and offer an off switch.

### Reduced motion

- Default to the static state and add movement inside `@media (prefers-reduced-motion: no-preference)`. Do not blanket-set durations to near zero ([Chrome guidance](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/motion)).
- Apply the same rule to JavaScript and three.js: no auto turn, inertia or camera flights. Manual drag stays.
- Nothing loops or auto-plays, and nothing flashes more than once.
- If code waits for `animationend`, continue at once when there is no animation.

---

## 5. Screen by screen

### Sign in

- Full-bleed dusk sky with a pre-rendered still of the form in silhouette (no three.js here).
- One line in Newsreader: "Dressed for the day." Then the sign-in action and one quiet secondary link.
- Errors sit next to the field in plain words. Allow paste and password managers.

### Style choice

- Two to four large portrait cards, for example "Old money", "Smart casual", "Relaxed". Each uses our own render or licensed photo, never brand imagery.
- Selection: 2 px `focus` border, tick and a 0.98 → 1 scale. Multi-select is allowed. "Skip for now" is visible.
- Sticky bottom CTA: "Continue".

### Photo capture

- Camera is full screen and neutral. No tint, filter or gradient over the live image, so colour stays honest.
- A thin ivory garment outline as a guide, with one tip: "Lay it flat in daylight".
- Large shutter in the thumb zone, a tray of thumbnails, "Choose from library" as an equal path.
- Ask for camera access only when the user taps the button, and explain why. Upload in the background with per-tile progress and retry.
- Strip location metadata from photos before upload.

### Wardrobe grid

- Two columns on phones, four to six on desktop. 4:5 tiles on a neutral `raised` backing, with the garment large and centred.
- Filter chips: All, Tops, Trousers, Jackets, Shoes. Item name in Instrument Sans under the tile.
- No sunset behind garments. This is the fitting room: calm and colour-true.
- Empty state: one outline drawing of our own and "Photograph your first piece".

### Today (home)

- Sky, ground, mannequin. A short date line, the outfit name in Newsreader, garment names with small real-photo chips.
- `Back` (outlined) · **Wear today** (accent, widest) · `Next` (outlined).
- Tapping a garment chip opens item detail and eases the camera to that area.
- Loading: the sky and text appear first, the still image next, then the live model crossfades in. Buttons never wait for 3D.
- Fewer than the needed pieces: say which piece is missing and link to Add.

### Item detail

- The real photo leads, large, on a neutral backing. Name in Newsreader, then colour name, category and "Worn in N outfits".
- Primary: "Wear with this". Secondary: edit. Delete sits apart, in `danger`, with confirm or undo.
- Desktop: photo left, details right. Phone: a sheet that drags down to close, plus a close button.

---

## 6. Avoid

### Legal and brand

- Rockstar: the VI and Grand Theft Auto wordmarks, the Pricedown and "ArtDeco" site fonts, cover-art panel collage, characters, Leonida and Vice City names, maps, screenshots, trailer audio, site assets and lookalikes of their pill header.
- Louis Vuitton: the LV logo, monogram, Damier check, wordmark styling, product photos and the brand name anywhere in the product.
- Do not ship any sampled still or screenshot in the app or repo. Do not market the app as "GTA style" or as affiliated with any brand.

### Generic AI-looking design

- Purple-to-blue gradient buttons or gradient headline text.
- Neon glows, synthwave grids, palm silhouettes, chrome lettering.
- Glassmorphism on every card, blurry blobs, floating orbs.
- Sparkle icons, "AI-powered" badges, emoji used as icons.
- Three identical feature cards, centred everything, a hero with two vague buttons.
- Tiny tracked uppercase eyebrows, thin grey text on dark.
- Cards inside cards, coloured left-border stripes, uniform 16 px radius on all things.
- Bouncing, pulsing or endlessly spinning elements, confetti, fade-up on every scroll block.
- Fake crests, "est. 1897" badges and gold script to signal old money.
- Glossy plastic mannequins, purple-magenta light on skin and cloth, heavy bloom, fake lens flares.
- Stock copy such as "Elevate your style" or "Curate your journey".

---

## 7. Performance budget

[Inference] Targets for a mid-range Android phone on a throttled 4G profile. Measure on real devices and adjust. Sizes are compressed transfer on a cold load, and cumulative code is cached after first use.

All screens: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 ([Web Vitals](https://web.dev/articles/vitals)), no layout animation, no main-thread task over 50 ms on interaction.

| Screen | New JS | Images / 3D assets | Total first view | Frame target | Notes |
|---|---|---|---|---|---|
| Sign in | ≤ 90 kB (app shell) | ≤ 60 kB still | ≤ 250 kB | 60 fps | no three.js |
| Style choice | ≤ 20 kB | ≤ 160 kB (4 AVIF) | ≤ 220 kB | 60 fps | prefetch 3D code when idle, unless `saveData` |
| Photo capture | ≤ 40 kB | none | ≤ 60 kB | preview 30 fps or better | resize to 1600 px long edge in a worker |
| Wardrobe grid | ≤ 25 kB | ≤ 25 kB per thumbnail, 8 eager | ≤ 300 kB | 60 fps scroll | lazy-load, `content-visibility`, virtualise over ~200 items |
| Today | ≤ 220 kB (three.js chunk) | poster ≤ 60 kB, mannequin + outfit glTF ≤ 1.2 MB | ≤ 400 kB before 3D, ≤ 1.8 MB with 3D | 60 fps high, ≥ 30 fps low, 0 when idle | 3D ready ≤ 4 s |
| Item detail | ≤ 15 kB | ≤ 150 kB photo | ≤ 180 kB | 60 fps | reuse the Today scene, never a second WebGL context |

Today, further limits: GPU textures ≤ 64 MB high and ≤ 24 MB low, preload only the next and previous outfit, dispose of unused geometry and textures, compress meshes (meshopt) and textures (KTX2) if the decoder cost pays off. Check draw calls with `renderer.info`.

### Checks before calling it done

1. Screenshots at 360 px, 390 px and 1440 px in both themes.
2. Navy, beige, brown and grey outfits side by side with their swatches, in the 3D view.
3. A weak real phone: rotate and press Next repeatedly, watch frame time and heat.
4. Reduced motion on, WebGL off, and keyboard only.
5. A blind look by someone else: does it read as warm, cinematic menswear, and nothing like a copy of a game or a fashion house?
