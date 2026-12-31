# Style rules: modern old money menswear

Research notes and a computable rule set for the outfit engine. Written 2026-12-31.

**How to read the sourcing.** *Consensus* = several independent sources agree. *Opinion* = one author or publication. *Design choice* = a number or rule chosen here so a machine can act on it; no source supplies it. Nearly every threshold, weight and score below is a design choice and should be tuned against the owner's reactions.

**Access limits.** GQ and Esquire block the search tool, so neither informed this document. Permanent Style and Mr Porter refused page fetches (HTTP 403), so claims from them rest on search-result summaries only. Pages read directly: Die, Workwear!, He Spoke Style (pattern mixing), Gentleman's Gazette (formality), Real Men Real Style (temperature), Wikipedia, MDN, Ottosson's Oklab post, and the abstract and introduction of Schloss & Palmer. Every other link also rests on a search-result summary.

## 1. The style on one page

**What it is.** Classic tailoring and knitwear, worn plainly: quiet colours, natural materials, no visible logos, cut that fits. Quiet luxury is usually described as understated, high-quality, logo-free and resistant to trends ([Wikipedia](https://en.wikipedia.org/wiki/Quiet_luxury), consensus). "Old money" is the narrower, heritage-coded variant of it, though the two labels are often swapped (same source).

**This wardrobe's version.**
- Palette: brown, beige, navy, blue, grey, with white and cream as light anchors. One muted accent at most.
- Shapes: straight or slightly relaxed everywhere. Trousers may be wide and straight. Nothing skinny, nothing oversized.
- Pieces: knit and pique polos, oxford and dress shirts, fine knitwear, suits, soft "casual suits", straight trousers, loafers, derbies, chukkas, plain leather sneakers.
- Interest comes from texture and tonal steps (flannel, suede, linen, knit) more than from colour or pattern ([Die, Workwear! on tonal dressing](https://dieworkwear.com/2019/11/10/this-winters-tonalwave-2/), opinion, widely shared).

**Modern versus costume or dated prep.**

| Modern | Costume / dated |
|---|---|
| One or two heritage signals in an ordinary outfit | Every signal at once (crest blazer, club tie, cable knit over shoulders, boat shoes) |
| Muted, tonal | Bright pastel prep, high-contrast nautical |
| Soft, unpadded tailoring; relaxed straight cuts | Shrunken slim blazers, skinny chinos, cropped hems |
| No logos | Large embroidered marks |
| Clothes that look worn and cared for | Showing off wealth |

Derek Guy argues that inherited-wealth dress shows wear and repair, and that the flashy online version is performance ([thread](https://threadreaderapp.com/thread/1832534429652414908), opinion). Soft, natural-shouldered jackets as the smart-casual default: [Mr Porter](https://www.mrporter.com/en-ch/journal/fashion/summer-suit-25468540) (opinion). The rest of the table is editorial judgement (design choice).

**Silhouette.** Cut matters more than detail ([Die, Workwear!](https://dieworkwear.com/post/170092762824/five-relatable-style-lessons), opinion). With wide trousers, [Mr Porter](https://www.mrporter.com/en-ie/journal/fashion/wide-leg-pants-men-guide-25329258) suggests a compact or boxy top rather than a long drapey one, and a slim shoe such as a loafer (opinion). Die, Workwear! and Mr Porter both treat navy and soft tailoring as the workhorse base ([spring tailoring](https://dieworkwear.com/2020/03/14/a-guide-to-spring-tailoring/)).

## 2. Garment taxonomy

Formality 1 (sport) to 5 (most formal). Warmth 0 to 5. Fits allowed: `straight`, `relaxed`, plus `wide` for trousers. `slim` is tolerated but scored down; `skinny` and `oversized` are rejected.

The order of formality follows [Gentleman's Gazette](https://gentlemansgazette.com/the-formality-scale-how): brighter, textured, patterned and unstructured pieces are more casual; loafers < derbies < oxfords; suede is more relaxed than polished calf. [Permanent Style](https://www.permanentstyle.com/2017/12/seven-levels-of-formality) similarly ranks tweed and flannel below worsted. The direction is consensus; the integers are a design choice.

"Jacket" (`outer`) and "coat" are separate slots, so a suit can sit under an overcoat.

| Slot (`slot`) | Subcategory (`sub`) | Formality | Warmth | Typical fit |
|---|---|---|---|---|
| Base top (`base`) | t-shirt | 1 | 1 | straight, relaxed |
| Base top (`base`) | knit polo | 3 | 1 | straight, relaxed |
| Base top (`base`) | pique polo | 2 | 1 | straight, relaxed |
| Base top (`base`) | long-sleeve knit polo | 3 | 2 | straight, relaxed |
| Base top (`base`) | oxford shirt | 3 | 1 | straight, relaxed |
| Base top (`base`) | dress shirt | 4 | 1 | straight, relaxed |
| Base top (`base`) | linen shirt | 2 | 0 | straight, relaxed |
| Base top (`base`) | flannel shirt | 2 | 2 | straight, relaxed |
| Mid layer (`mid`) | fine knit sweater | 3 | 2 | straight, relaxed |
| Mid layer (`mid`) | heavy knit sweater | 2 | 3 | straight, relaxed |
| Mid layer (`mid`) | cardigan | 3 | 2 | straight, relaxed |
| Mid layer (`mid`) | waistcoat | 4 | 1 | straight, relaxed |
| Mid layer (`mid`) | overshirt | 2 | 2 | straight, relaxed |
| Mid layer (`mid`) | hoodie | 1 | 3 | straight, relaxed |
| Jacket (outer) (`outer`) | unstructured blazer | 3 | 2 | straight, relaxed |
| Jacket (outer) (`outer`) | sport coat | 3 | 2 | straight, relaxed |
| Jacket (outer) (`outer`) | suit jacket | 4 | 2 | straight, relaxed |
| Jacket (outer) (`outer`) | linen suit jacket | 3 | 1 | straight, relaxed |
| Jacket (outer) (`outer`) | casual suit jacket | 3 | 2 | straight, relaxed |
| Jacket (outer) (`outer`) | blouson | 2 | 2 | straight, relaxed |
| Coat (`coat`) | trench coat | 3 | 2 | straight, relaxed |
| Coat (`coat`) | mac | 3 | 2 | straight, relaxed |
| Coat (`coat`) | wool overcoat | 4 | 4 | straight, relaxed |
| Coat (`coat`) | parka | 1 | 5 | straight, relaxed |
| Bottom (`bottom`) | jeans | 2 | 2 | straight, relaxed, wide |
| Bottom (`bottom`) | chinos | 3 | 2 | straight, relaxed, wide |
| Bottom (`bottom`) | flannel trousers | 4 | 3 | straight, relaxed, wide |
| Bottom (`bottom`) | suit trousers | 4 | 2 | straight, relaxed, wide |
| Bottom (`bottom`) | linen trousers | 3 | 0 | straight, relaxed, wide |
| Bottom (`bottom`) | casual suit trousers | 3 | 2 | straight, relaxed, wide |
| Bottom (`bottom`) | corduroy trousers | 2 | 3 | straight, relaxed, wide |
| Bottom (`bottom`) | tailored shorts | 2 | 0 | straight, relaxed, wide |
| Bottom (`bottom`) | joggers | 1 | 2 | straight, relaxed, wide |
| Shoes (`shoes`) | oxford shoes | 5 | 2 | n/a |
| Shoes (`shoes`) | derby | 4 | 2 | n/a |
| Shoes (`shoes`) | leather loafers | 3 | 1 | n/a |
| Shoes (`shoes`) | suede loafers | 3 | 1 | n/a |
| Shoes (`shoes`) | chelsea boots | 3 | 3 | n/a |
| Shoes (`shoes`) | suede chukka | 2 | 2 | n/a |
| Shoes (`shoes`) | minimal leather sneakers | 2 | 1 | n/a |
| Shoes (`shoes`) | running shoes | 1 | 1 | n/a |
| Belt (`belt`) | leather belt | 3 | 0 | n/a |
| Belt (`belt`) | suede belt | 2 | 0 | n/a |
| Watch (`watch`) | dress watch | 4 | 0 | n/a |
| Watch (`watch`) | sports watch | 2 | 0 | n/a |
| Accessory (`accessory`) | tie | 4 | 0 | n/a |
| Accessory (`accessory`) | knit tie | 3 | 0 | n/a |
| Accessory (`accessory`) | scarf | 3 | 2 | n/a |
| Accessory (`accessory`) | baseball cap | 1 | 0 | n/a |
| Socks (`socks`) | socks | 3 | 0 | n/a |
| Socks (`socks`) | athletic socks | 1 | 0 | n/a |

**Casual suit:** matching jacket and trousers in cotton, linen, flannel or similar with soft construction. It may be worn with a polo, knit or plain T-shirt. A business suit jacket, casual suit jacket or linen suit jacket is only valid with its own trousers (same `set_id`). Sport coats and unstructured blazers are separates.

## 3. Palette

OKLCH is the cylindrical form of Oklab: L is perceived lightness 0 to 1, C is chroma, h is hue in degrees ([MDN](https://developer.mozilla.org/docs/Web/CSS/color_value/oklch), [Ottosson](https://bottosson.github.io/posts/oklab/)). Values below are computed from the hex with Ottosson's matrices. The hex choices are design choices.

Roles: **neutral** goes with nearly anything; **core** is the brown/beige/blue body of the wardrobe; **accent** is limited to one family per outfit. `*` means "pairs with everything that is not a different-family accent". A pair is compatible if **either** colour lists the other (black is the exception: only its own list counts).

| Name | Hex | OKLCH (L C h) | Role | Family | Pairs with |
|---|---|---|---|---|---|
| white | `#F7F5F0` | 0.970 0.007 89 | neutral | white | * |
| cream | `#EDE6D3` | 0.925 0.026 90 | neutral | white | * |
| stone | `#CBC3B3` | 0.819 0.024 85 | neutral | earth | * |
| light grey | `#B9BBBE` | 0.791 0.005 258 | neutral | grey | * |
| mid grey | `#75787C` | 0.571 0.007 256 | neutral | grey | * |
| charcoal | `#3A3D42` | 0.359 0.010 261 | neutral | grey | * |
| black | `#161616` | 0.200 0.000 0 | neutral | black | white, cream, light grey, mid grey, charcoal, stone, camel |
| navy | `#1F2A44` | 0.288 0.050 266 | neutral | blue | * |
| midnight navy | `#171D2E` | 0.234 0.034 269 | neutral | blue | * |
| mid blue | `#46688F` | 0.508 0.074 253 | core | blue | white, cream, stone, light grey, mid grey, charcoal, navy, midnight navy, beige, tan, camel, tobacco, brown, dark brown, olive |
| light blue | `#AFC6DE` | 0.817 0.042 249 | core | blue | white, cream, stone, beige, tan, camel, tobacco, brown, dark brown, light grey, mid grey, charcoal, navy, midnight navy, mid blue, indigo denim, olive, forest green, burgundy |
| indigo denim | `#2F4361` | 0.380 0.058 258 | core | blue | white, cream, stone, beige, tan, camel, tobacco, brown, dark brown, light grey, mid grey, light blue, olive, burgundy, rust, forest green, dusty pink, sage |
| beige | `#CDB99B` | 0.795 0.047 78 | core | earth | white, cream, navy, midnight navy, mid blue, light blue, indigo denim, brown, dark brown, tobacco, olive, forest green, burgundy, charcoal |
| tan | `#B39570` | 0.688 0.062 72 | core | earth | white, cream, navy, midnight navy, mid blue, light blue, indigo denim, dark brown, brown, charcoal, olive, forest green |
| camel | `#A98055` | 0.630 0.078 67 | core | earth | white, cream, navy, midnight navy, mid blue, light blue, indigo denim, charcoal, mid grey, light grey, dark brown, black, forest green, burgundy |
| tobacco | `#7B5737` | 0.488 0.067 62 | core | earth | white, cream, stone, beige, navy, midnight navy, light blue, mid blue, indigo denim, dark brown, light grey, olive |
| brown | `#62432F` | 0.413 0.053 54 | core | earth | white, cream, stone, beige, tan, navy, mid blue, light blue, indigo denim, light grey, mid grey, olive, sage, dusty pink |
| dark brown | `#402C20` | 0.313 0.036 52 | core | earth | white, cream, stone, beige, tan, camel, tobacco, navy, mid blue, light blue, indigo denim, light grey, mid grey, olive, sage |
| olive | `#5B5B3C` | 0.463 0.047 108 | accent | green | white, cream, stone, beige, tan, navy, midnight navy, brown, dark brown, tobacco, light blue, indigo denim, charcoal |
| sage | `#929C85` | 0.678 0.035 126 | accent | green | white, cream, stone, navy, brown, dark brown, indigo denim, charcoal |
| forest green | `#27422F` | 0.351 0.047 153 | accent | green | white, cream, stone, beige, tan, camel, light grey, mid grey, charcoal, brown, dark brown, light blue, indigo denim |
| burgundy | `#5F222C` | 0.346 0.089 13 | accent | wine | white, cream, stone, navy, midnight navy, light blue, indigo denim, light grey, mid grey, charcoal, beige, camel |
| rust | `#9A5030` | 0.515 0.109 43 | accent | rust | white, cream, stone, navy, midnight navy, indigo denim, dark brown, charcoal |
| dusty pink | `#CBA6A0` | 0.757 0.045 29 | accent | pink | white, cream, navy, mid grey, light grey, charcoal, brown, indigo denim, light blue |

Notes on contested pairs:
- Navy with brown, and navy with grey, are consensus classics ([He Spoke Style](https://hespokestyle.com/most-versatile-suit-color/), [Permanent Style](https://www.permanentstyle.com/2011/03/grey-and-blue-the-classic-combination.html)).
- Black with brown is disputed. Many writers avoid it; some wear it deliberately. Scored low here (design choice).
- Black shoes under navy or grey are a formal standard; brown is the more casual choice ([Gentleman's Gazette](https://gentlemansgazette.com/the-formality-scale-how)).
- Some [Permanent Style](https://www.permanentstyle.com/2016/01/wearing-warm-and-cold-colours) writing separates warm and cold shades (for example, cold dark browns with grey). Opinion; not encoded.

### Mapping a photographed colour

1. Take the garment's dominant colour (white-balanced; background removed). Convert sRGB to linear, then Oklab, then OKLCH.
2. **Raw values** drive the loudness and clash rules (H2, H3) and all lightness tests.
3. **Nearest palette entry** (smallest Euclidean distance in Oklab, among the entries the colour may be read as) gives the name, family, role and pairing list. Call an entry *hued* when its chroma is 0.03 or more (white, cream, stone, the greys and black are not). Call the colour a *khaki* when its chroma is from 0.04 to under 0.06, its L is 0.65 or more and its hue is 100 or less. An entry is *near* when it is hued, its lightness is within 0.31 of the colour's, its hue is within 40 degrees (45 for dusty pink when the colour's L is 0.75 or more), and the colour's hue does not rule it out: above 50 (and below 180) nothing is near pink; above 95 (100 when L is 0.65 or more) and below 180 nothing is near an earth colour; no green is near a khaki.
   - Chroma 0.06 or more: the near entries, leaving out the earth colours when the hue is under 30. With none left, the accent with the closest hue among those within 0.31 in lightness.
   - Chroma under 0.06: a *dark wine red* (chroma 0.04 or more, hue under 20, L from 0.25 to under 0.4) takes no near earth colour. A *pale pink* (chroma 0.023 or more, L 0.75 or more, hue under 35 or over 180, dusty pink near) is read as one of the near entries only. Any other colour may be a near entry (from chroma 0.02 on) or any entry that is not hued, except: cream and stone when the chroma is under 0.01 or the hue is more than 90 degrees from theirs; white from chroma 0.023 on when a blue is near; the greys and black for a dark wine red, from chroma 0.03 on when a blue is near, from 0.04 on when a green is near, and for a khaki with an earth colour near.
   - On leather shoes and belts (every shoe but running shoes, and both belts), rust is cognac: a colour that comes out rust is read as the nearest earth colour it may be read as, if there is one.
4. A distance above about 0.10 means "off palette": keep the mapping but ask the user to confirm the colour (design choice; not exercised by the fixtures).

## 4. Rules

### 4.1 Definitions

- *Clothing* = base, mid, outer, coat, bottom, shoes.
- *Torso warmth* = sum of warmth over base, mid, outer, coat.
- *Tailored* = suit jacket, casual suit jacket, linen suit jacket, suit trousers, sport coat, unstructured blazer, flannel trousers, waistcoat.
- *F* (outfit formality) = weighted mean over clothing: coat 0.2, outer 0.3, bottom 0.3, mid 0.2, base 0.15, shoes 0.25, divided by the sum of weights present.
- *T* = feels-like temperature in °C.
- Missing data defaults: pattern `solid`, texture `smooth`, fit `straight`. Unknown socks score 1.

### 4.2 Hard rules (outfit rejected)

| ID | Reject when | Basis |
|---|---|---|
| H1 | No top (base or mid), no bottom or no shoes; or two items in one slot (accessories excepted) | design |
| H2 | Any item has C > 0.125 | design; keeps everything muted |
| H3 | A red (C ≥ 0.09, h ≤ 40 or h ≥ 350) appears with a yellow (C ≥ 0.09, 75 ≤ h ≤ 115) | owner requirement |
| H4 | Accent-role items from two different families (green, wine, rust, pink) | design |
| H5 | max − min formality over clothing > 2; or running shoes, joggers, athletic socks, hoodie or baseball cap with any tailored item, tie or dress shirt | consensus direction; threshold is design |
| H6 | A suit, casual suit or linen suit jacket without trousers of the same `set_id` | consensus for business suits |
| H7 | A tie or knit tie without an oxford or dress shirt under a jacket or mid layer | consensus, simplified |
| H8 | Any fit is `skinny` or `oversized` | owner requirement |
| H9 | Black shoes with a brown-family belt or the reverse (brown family: brown, dark brown, tobacco, tan, camel). Sneakers exempt | consensus for leather ([Bespoke Post](https://www.bespokepost.com/the-post/the-new-rules-of-matching-your-belt-to-your-shoes)) |
| H10 | Torso warmth < band minimum − 1 or > band maximum + 2; tailored shorts when T < 20; wool overcoat or parka when T ≥ 16; chelsea boots when T ≥ 22 | design |
| H11 | Rain and suede shoes | consensus practice |
| H12 | Three or more patterned items, or two or more large-scale patterns | consensus direction ([He Spoke Style](https://hespokestyle.com/pattern-mixing-rules)) |
| H13 | \|F − occasion target\| > 1.5 | design |
| H14 | More than 5 colour families (all items except watch) | design |
| H15 | Suit trousers with a `set_id` worn without their jacket; or odd suit trousers with a jacket of the same colour family | design, from engine review |
| H16 | Sneakers with a tie or knit tie; or with a suit jacket at an event or under a wool overcoat | design, from engine review |
| H17 | Tailored shorts with shoes other than loafers, sneakers or chukkas; or joggers with shoes other than sneakers | design, from engine review |
| H18 | A waistcoat without an oxford or dress shirt, or without a tailored jacket | design, from engine review |
| H19 | Tailored shorts at work or at an event | design, from engine review |

### 4.3 Soft rules (weights sum to 100)

`score = Σ weight × sub-score`, each sub-score in 0..1.

| Component | Weight |
|---|---|
| Colour harmony | 25 |
| Formality coherence | 20 |
| Value contrast | 15 |
| Fit and silhouette | 12 |
| Pattern mixing | 8 |
| Texture and season | 8 |
| Leather matching | 6 |
| Socks | 3 |
| Colour count | 3 |

**Colour harmony.** Weighted mean of pair scores over every pair of visible items; pair weight = product of their areas.

Areas: coat 0.35, jacket 0.35, bottom 0.35, mid 0.20, base 0.15 (0.35 if there is no mid, jacket or coat), shoes 0.12, tie or scarf 0.04; belt, socks, watch 0.

Pair score, first match wins:
1. Same family, neither black: 1 if same `set_id`, or |ΔL| ≥ 0.10, or textures differ; else 0.8 for the identical palette colour, 0.7 for two different ones.
2. Accents of different families: 0.
3. One is black: both black 1; other is in black's list 1; other is blue 0.85; otherwise 0.5.
4. Compatible per the palette table: 1.
5. Otherwise 0.35.

Background: in a controlled study, pair harmony and preference both rose with hue similarity, preference also leaned on lightness contrast, and strongly contrasting hues were generally judged neither harmonious nor preferable ([Schloss & Palmer 2011](https://palmerlab.berkeley.edu/pdf/Schloss&Palmer(2011).pdf)). That study used colour patches, not clothes. [Ou & Luo 2006](https://doi.org/10.1002/col.20208) is another two-colour model (not read; not used).

**Value contrast.** Let top = coat, else jacket, else mid, else base. ΔL = |L(top) − L(bottom)|.
- ΔL > 0.70: 0.7 (stark)
- else ΔL ≥ 0.15, or same `set_id`, or textures differ: 1
- else ΔL ≥ 0.08: 0.8
- else 0.6 if the colour families differ, 0.4 if they are the same

**Formality coherence.** `0.5 × spreadScore + 0.5 × occasionScore`. spreadScore by max − min formality: 0 → 1, 1 → 0.9, 2 → 0.5, more → 0. occasionScore = `max(0, 1 − max(0, |F − target| − 0.5))`.

**Fit and silhouette.** `0.6 × bottom + 0.4 × mean(tops)`. Bottom: straight, relaxed, wide = 1; slim = 0.4. Tops: straight, relaxed = 1; slim, wide = 0.6. skinny and oversized = 0 (already rejected).

**Pattern mixing.** None, or one small/medium: 1. One large: 0.8. Two: different type and scale 0.9; same type, different scale 0.7; different type, same scale 0.4; same type and scale 0. Three: 0. Mixing types, varying scale and keeping one pattern quiet is consensus ([He Spoke Style](https://hespokestyle.com/pattern-mixing-rules), [Die, Workwear!](https://dieworkwear.com/2019/11/10/this-winters-tonalwave-2/)); whether same-scale mixing of different types works is disputed.

**Texture and season.** Start at 1. For each clothing item: −0.6 if linen and T < 15; −0.6 if flannel, tweed, corduroy or heavy wool and T ≥ 22. Then −0.4 if torso warmth is outside the band's range. Floor 0. Linen for summer, flannel and tweed for cold are consensus.

**Leather matching.** Start at 1; applies to a belt only when shoes are not sneakers. Belt and shoe in different palette colours: 0.8 if |ΔL| ≤ 0.15, else 0.4. One suede, one smooth: −0.1. Black shoes with earth-family trousers (other than stone): −0.4, with or without a belt. Floor 0.

**Socks.** Athletic socks: 0 with tailored items, chinos, casual suit or linen trousers; else 0.7. Other socks: d = smaller of |ΔL| to trousers or to shoes; d ≤ 0.12 → 1, ≤ 0.25 → 0.6, else 0.2. No socks recorded (including invisible socks with loafers in warm weather): 1. Matching socks to trousers is the traditional advice ([FashionBeans](https://www.fashionbeans.com/2016/ate-should-socks-match-shoes-or-trousers/)).

**Choosing accessories (added after review; wins over the lines above where they differ).** Design choices.
- *Belt.* Any brown-family belt works with any brown-family shoe: identical palette colour 1, otherwise 0.8 when |ΔL| ≤ 0.15 and 0.65 beyond it. Prefer the closest. Black goes only with black.
- *Socks, in order.* (1) the trousers' colour family, at most 0.12 lighter or any amount darker; (2) navy or charcoal with blue, grey or black trousers; (3) the shoe's family, no lighter than the shoe, when the trousers are light (L ≥ 0.65); (4) none, with loafers, sneakers or any other low shoe from 12 °C; oxfords and derbies go without only when no sock that passes the rules is owned. Brown socks never go with black shoes, and black or charcoal socks never with brown shoes under light trousers. Accent colours only when nothing above is owned. At an event the tie comes first: a pair that would keep every tie off is changed for one that does not, or left off.
- *Tie.* Darker than the shirt, muted, never white or cream; with no suitable tie, none.
- *Watch.* The closest in formality. It goes on last and costs no points, so its colour never keeps a tie, scarf or socks off; with none that passes, none.

**Colour count.** Families (white, grey, black, blue, earth, green, wine, rust, pink) across all items except watch: ≤3 → 1, 4 → 0.6, 5 → 0.2.

### 4.4 Weakest-link cap and thresholds

A weighted sum lets one bad choice hide behind eight good ones. So cap the score at **69** if any of these is true:
- harmony, formality, contrast, pattern, texture/season, silhouette or leather is below 0.5;
- socks = 0;
- two large items (area ≥ 0.12 each) have a pair score ≤ 0.6.

Outcome: any hard rule → **reject** (ignore the score). Otherwise show outfits with score ≥ 70; prefer ≥ 85. To avoid repetition, pick at random only among outfits that already pass, weighted by score.

## 5. Temperature and rain

| Band | T (°C, feels-like) | Torso warmth | Typical layers |
|---|---|---|---|
| Hot | ≥ 24 | 0–2 | Polo or linen shirt; shorts or linen trousers allowed |
| Warm | 18 to < 24 | 1–4 | Polo or shirt, optional light jacket |
| Mild | 12 to < 18 | 3–6 | Shirt or polo plus knit or jacket |
| Cool | 6 to < 12 | 5–8 | Shirt, knit, jacket or blouson; or suit plus mac |
| Cold | 0 to < 6 | 7–11 | Base, mid or suit, wool overcoat |
| Freezing | < 0 | 9–13 | Base, heavy knit, overcoat or parka |

The layering sequence, using feels-like temperature and adding warmth under the coat first, follows [Real Men Real Style](https://www.realmenrealstyle.com/winter-layering-for-men/) (opinion). The warmth numbers are a design choice and depend on the person; let the user nudge them.

**Rain:** reject suede shoes (H11). When ranking otherwise equal outfits, prefer a mac, trench or parka and rubber-soled leather shoes. Waterproofness is not in the data model yet.

## 6. Reference fixtures

Twenty that must pass (score ≥ 70, no hard rule) and twenty that must not. `expect` is `pass`, `reject` (a hard rule in `rules` fires) or `low` (no hard rule, score < 70). `score` is the reference result. All 40 were run through a script implementing section 4; all passing ones score 93 or more and all `low` ones hit the cap. This shows the rules agree with these examples, not that the examples match the owner's taste.

`slot`, `formality`, `warmth`, `fit`, `pattern` and `texture` are filled in on every clothing item so tests need no lookups. `hex` appears only for off-palette colours.

```json
[
 {"id": "G01", "occasion": "everyday", "temp_c": 21, "rain": false, "expect": "pass", "rules": [], "score": 100, "reason": "Light knit over dark wide trouser; brown leathers match", "items": [
  {"sub": "knit polo", "colour": "cream", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "navy", "fit": "wide", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "suede loafers", "colour": "dark brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "suede belt", "colour": "dark brown", "slot": "belt", "formality": 2, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G02", "occasion": "everyday", "temp_c": 25, "rain": false, "expect": "pass", "rules": [], "score": 96, "reason": "Summer linen, soft blue with beige", "items": [
  {"sub": "linen shirt", "colour": "light blue", "texture": "linen", "slot": "base", "formality": 2, "warmth": 0, "pattern": "solid", "fit": "straight"},
  {"sub": "linen trousers", "colour": "tan", "texture": "linen", "fit": "relaxed", "slot": "bottom", "formality": 3, "warmth": 0, "pattern": "solid"},
  {"sub": "suede loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "suede belt", "colour": "brown", "slot": "belt", "formality": 2, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G03", "occasion": "everyday", "temp_c": 15, "rain": false, "expect": "pass", "rules": [], "score": 93, "reason": "Casual coherent; one muted accent", "items": [
  {"sub": "t-shirt", "colour": "white", "slot": "base", "formality": 1, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "overshirt", "colour": "olive", "fit": "relaxed", "slot": "mid", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "jeans", "colour": "indigo denim", "slot": "bottom", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede chukka", "colour": "brown", "slot": "shoes", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G04", "occasion": "everyday", "temp_c": 9, "rain": false, "expect": "pass", "rules": [], "score": 99, "reason": "Navy, tobacco and stone, three layers", "items": [
  {"sub": "oxford shirt", "colour": "light blue", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "fine knit sweater", "colour": "navy", "slot": "mid", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "blouson", "colour": "tobacco", "texture": "suede", "slot": "outer", "formality": 2, "warmth": 2, "pattern": "solid", "fit": "straight"},
  {"sub": "chinos", "colour": "stone", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede chukka", "colour": "dark brown", "slot": "shoes", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G05", "occasion": "work", "temp_c": 19, "rain": false, "expect": "pass", "rules": [], "score": 100, "reason": "Soft jacket plus knit polo", "items": [
  {"sub": "long-sleeve knit polo", "colour": "navy", "slot": "base", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "unstructured blazer", "colour": "tobacco", "texture": "hopsack", "slot": "outer", "formality": 3, "warmth": 2, "pattern": "solid", "fit": "straight"},
  {"sub": "chinos", "colour": "cream", "fit": "wide", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather loafers", "colour": "dark brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "dark brown", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G06", "occasion": "work", "temp_c": 13, "rain": false, "expect": "pass", "rules": [], "score": 94, "reason": "Classic navy suit, one quiet accent", "items": [
  {"sub": "dress shirt", "colour": "white", "slot": "base", "formality": 4, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit jacket", "colour": "navy", "set_id": "suit", "slot": "outer", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit trousers", "colour": "navy", "set_id": "suit", "slot": "bottom", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "knit tie", "colour": "burgundy", "slot": "accessory", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"},
  {"sub": "oxford shoes", "colour": "black", "slot": "shoes", "formality": 5, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "black", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"},
  {"sub": "socks", "colour": "navy", "slot": "socks", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G07", "occasion": "work", "temp_c": 14, "rain": false, "expect": "pass", "rules": [], "score": 99, "reason": "Navy and grey core pairing", "items": [
  {"sub": "oxford shirt", "colour": "light blue", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "sport coat", "colour": "navy", "texture": "hopsack", "slot": "outer", "formality": 3, "warmth": 2, "pattern": "solid", "fit": "straight"},
  {"sub": "flannel trousers", "colour": "mid grey", "texture": "flannel", "fit": "wide", "slot": "bottom", "formality": 4, "warmth": 3, "pattern": "solid"},
  {"sub": "leather loafers", "colour": "dark brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "dark brown", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"},
  {"sub": "socks", "colour": "mid grey", "slot": "socks", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G08", "occasion": "work", "temp_c": 3, "rain": false, "expect": "pass", "rules": [], "score": 99, "reason": "Camel coat over greys", "items": [
  {"sub": "oxford shirt", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "fine knit sweater", "colour": "mid grey", "slot": "mid", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "wool overcoat", "colour": "camel", "texture": "heavy wool", "slot": "coat", "formality": 4, "warmth": 4, "pattern": "solid", "fit": "straight"},
  {"sub": "flannel trousers", "colour": "charcoal", "texture": "flannel", "slot": "bottom", "formality": 4, "warmth": 3, "pattern": "solid", "fit": "straight"},
  {"sub": "derby", "colour": "dark brown", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "dark brown", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G09", "occasion": "work", "temp_c": 17, "rain": false, "expect": "pass", "rules": [], "score": 100, "reason": "Casual suit with polo", "items": [
  {"sub": "knit polo", "colour": "light blue", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "casual suit jacket", "colour": "tobacco", "set_id": "casual", "slot": "outer", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "casual suit trousers", "colour": "tobacco", "set_id": "casual", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede loafers", "colour": "dark brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "suede belt", "colour": "dark brown", "slot": "belt", "formality": 2, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G10", "occasion": "dinner", "temp_c": 16, "rain": false, "expect": "pass", "rules": [], "score": 100, "reason": "Restrained evening monochrome with value contrast", "items": [
  {"sub": "long-sleeve knit polo", "colour": "black", "slot": "base", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "casual suit jacket", "colour": "mid grey", "set_id": "casual", "slot": "outer", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "casual suit trousers", "colour": "mid grey", "set_id": "casual", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "leather loafers", "colour": "black", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "black", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G11", "occasion": "dinner", "temp_c": 20, "rain": false, "expect": "pass", "rules": [], "score": 98, "reason": "Tonal brown with clear lightness steps", "items": [
  {"sub": "knit polo", "colour": "dark brown", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "unstructured blazer", "colour": "stone", "slot": "outer", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "brown", "fit": "wide", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "suede loafers", "colour": "dark brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G12", "occasion": "dinner", "temp_c": 8, "rain": false, "expect": "pass", "rules": [], "score": 98, "reason": "Textured autumn layering", "items": [
  {"sub": "dress shirt", "colour": "light blue", "slot": "base", "formality": 4, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "sport coat", "colour": "dark brown", "texture": "tweed", "slot": "outer", "formality": 3, "warmth": 2, "pattern": "solid", "fit": "straight"},
  {"sub": "fine knit sweater", "colour": "cream", "slot": "mid", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "flannel trousers", "colour": "mid grey", "texture": "flannel", "slot": "bottom", "formality": 4, "warmth": 3, "pattern": "solid", "fit": "straight"},
  {"sub": "chelsea boots", "colour": "dark brown", "slot": "shoes", "formality": 3, "warmth": 3, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G13", "occasion": "event", "temp_c": 18, "rain": false, "expect": "pass", "rules": [], "score": 98, "reason": "Dark, plain, sleek", "items": [
  {"sub": "dress shirt", "colour": "white", "slot": "base", "formality": 4, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit jacket", "colour": "midnight navy", "set_id": "suit", "slot": "outer", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit trousers", "colour": "midnight navy", "set_id": "suit", "slot": "bottom", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "tie", "colour": "navy", "texture": "silk", "slot": "accessory", "formality": 4, "warmth": 0, "pattern": "solid"},
  {"sub": "oxford shoes", "colour": "black", "slot": "shoes", "formality": 5, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "black", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"},
  {"sub": "socks", "colour": "midnight navy", "slot": "socks", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G14", "occasion": "event", "temp_c": 25, "rain": false, "expect": "pass", "rules": [], "score": 96, "reason": "Summer event linen suit", "items": [
  {"sub": "dress shirt", "colour": "white", "slot": "base", "formality": 4, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "linen suit jacket", "colour": "beige", "set_id": "linen", "texture": "linen", "fit": "relaxed", "slot": "outer", "formality": 3, "warmth": 1, "pattern": "solid"},
  {"sub": "linen trousers", "colour": "beige", "set_id": "linen", "texture": "linen", "fit": "relaxed", "slot": "bottom", "formality": 3, "warmth": 0, "pattern": "solid"},
  {"sub": "derby", "colour": "dark brown", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "dark brown", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G15", "occasion": "event", "temp_c": 2, "rain": false, "expect": "pass", "rules": [], "score": 98, "reason": "Winter formal, three neutrals", "items": [
  {"sub": "dress shirt", "colour": "white", "slot": "base", "formality": 4, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit jacket", "colour": "charcoal", "set_id": "suit", "slot": "outer", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit trousers", "colour": "charcoal", "set_id": "suit", "slot": "bottom", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "wool overcoat", "colour": "navy", "texture": "heavy wool", "slot": "coat", "formality": 4, "warmth": 4, "pattern": "solid", "fit": "straight"},
  {"sub": "tie", "colour": "navy", "slot": "accessory", "formality": 4, "warmth": 0, "pattern": "solid", "texture": "smooth"},
  {"sub": "oxford shoes", "colour": "black", "slot": "shoes", "formality": 5, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "socks", "colour": "charcoal", "slot": "socks", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G16", "occasion": "travel", "temp_c": 17, "rain": false, "expect": "pass", "rules": [], "score": 98, "reason": "Comfortable but composed", "items": [
  {"sub": "pique polo", "colour": "navy", "slot": "base", "formality": 2, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "cardigan", "colour": "mid grey", "slot": "mid", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "stone", "fit": "relaxed", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "minimal leather sneakers", "colour": "white", "slot": "shoes", "formality": 2, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G17", "occasion": "travel", "temp_c": 8, "rain": true, "expect": "pass", "rules": [], "score": 98, "reason": "Rain layer and leather boot", "items": [
  {"sub": "long-sleeve knit polo", "colour": "cream", "slot": "base", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "heavy knit sweater", "colour": "navy", "slot": "mid", "formality": 2, "warmth": 3, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "mac", "colour": "stone", "slot": "coat", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "jeans", "colour": "indigo denim", "slot": "bottom", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chelsea boots", "colour": "dark brown", "slot": "shoes", "formality": 3, "warmth": 3, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G18", "occasion": "everyday", "temp_c": 12, "rain": true, "expect": "pass", "rules": [], "score": 96, "reason": "One accent against neutrals", "items": [
  {"sub": "oxford shirt", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "fine knit sweater", "colour": "forest green", "slot": "mid", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "trench coat", "colour": "beige", "slot": "coat", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "charcoal", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "derby", "colour": "dark brown", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G19", "occasion": "everyday", "temp_c": 27, "rain": false, "expect": "pass", "rules": [], "score": 99, "reason": "Hot day, tailored shorts", "items": [
  {"sub": "knit polo", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "tailored shorts", "colour": "navy", "slot": "bottom", "formality": 2, "warmth": 0, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede loafers", "colour": "tan", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "G20", "occasion": "work", "temp_c": 16, "rain": false, "expect": "pass", "rules": [], "score": 99, "reason": "Two patterns differing in type and scale", "items": [
  {"sub": "oxford shirt", "colour": "white", "pattern": "stripe", "scale": "small", "slot": "base", "formality": 3, "warmth": 1, "texture": "smooth", "fit": "straight"},
  {"sub": "sport coat", "colour": "navy", "pattern": "check", "scale": "large", "texture": "wool", "slot": "outer", "formality": 3, "warmth": 2, "fit": "straight"},
  {"sub": "chinos", "colour": "beige", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "leather loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "brown", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B01", "occasion": "everyday", "temp_c": 20, "rain": false, "expect": "reject", "rules": ["H2", "H3"], "score": 69, "reason": "Saturated yellow with red", "items": [
  {"sub": "pique polo", "colour": "bright yellow", "hex": "#F2C200", "slot": "base", "formality": 2, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "bright red", "hex": "#C8102E", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "minimal leather sneakers", "colour": "white", "slot": "shoes", "formality": 2, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B02", "occasion": "everyday", "temp_c": 20, "rain": false, "expect": "reject", "rules": ["H2", "H3"], "score": 69, "reason": "Muted yellow with red is still banned", "items": [
  {"sub": "knit polo", "colour": "mustard", "hex": "#B8901F", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "brick red", "hex": "#A5352B", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B03", "occasion": "everyday", "temp_c": 20, "rain": false, "expect": "reject", "rules": ["H2"], "score": 95, "reason": "Chroma far above the quiet range", "items": [
  {"sub": "t-shirt", "colour": "royal blue", "hex": "#1F4FD8", "slot": "base", "formality": 1, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "stone", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "minimal leather sneakers", "colour": "white", "slot": "shoes", "formality": 2, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B04", "occasion": "work", "temp_c": 17, "rain": false, "expect": "reject", "rules": ["H5"], "score": 69, "reason": "Running shoes and tee with business suit", "items": [
  {"sub": "t-shirt", "colour": "white", "slot": "base", "formality": 1, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit jacket", "colour": "navy", "set_id": "suit", "slot": "outer", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit trousers", "colour": "navy", "set_id": "suit", "slot": "bottom", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "running shoes", "colour": "white", "slot": "shoes", "formality": 1, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B05", "occasion": "work", "temp_c": 17, "rain": false, "expect": "reject", "rules": ["H6"], "score": 89, "reason": "Orphaned suit jacket", "items": [
  {"sub": "oxford shirt", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit jacket", "colour": "navy", "set_id": "s1", "slot": "outer", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "jeans", "colour": "indigo denim", "slot": "bottom", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "derby", "colour": "dark brown", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B06", "occasion": "work", "temp_c": 17, "rain": false, "expect": "reject", "rules": ["H9"], "score": 69, "reason": "Black shoes with brown belt", "items": [
  {"sub": "oxford shirt", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit jacket", "colour": "mid grey", "set_id": "suit", "slot": "outer", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit trousers", "colour": "mid grey", "set_id": "suit", "slot": "bottom", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "derby", "colour": "black", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "brown", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B07", "occasion": "everyday", "temp_c": 20, "rain": false, "expect": "reject", "rules": ["H8"], "score": 69, "reason": "Skinny trousers", "items": [
  {"sub": "knit polo", "colour": "navy", "fit": "slim", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "chinos", "colour": "beige", "fit": "skinny", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "suede loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B08", "occasion": "everyday", "temp_c": 15, "rain": false, "expect": "reject", "rules": ["H8"], "score": 69, "reason": "Oversized silhouette", "items": [
  {"sub": "t-shirt", "colour": "white", "slot": "base", "formality": 1, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "overshirt", "colour": "navy", "fit": "oversized", "slot": "mid", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "jeans", "colour": "indigo denim", "fit": "oversized", "slot": "bottom", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "suede chukka", "colour": "brown", "slot": "shoes", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B09", "occasion": "everyday", "temp_c": 29, "rain": false, "expect": "reject", "rules": ["H10"], "score": 69, "reason": "Winter layers in heat", "items": [
  {"sub": "oxford shirt", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "heavy knit sweater", "colour": "navy", "slot": "mid", "formality": 2, "warmth": 3, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "wool overcoat", "colour": "camel", "slot": "coat", "formality": 4, "warmth": 4, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "flannel trousers", "colour": "charcoal", "texture": "flannel", "slot": "bottom", "formality": 4, "warmth": 3, "pattern": "solid", "fit": "straight"},
  {"sub": "derby", "colour": "dark brown", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B10", "occasion": "everyday", "temp_c": 1, "rain": false, "expect": "reject", "rules": ["H10"], "score": 69, "reason": "Summer linen in freezing weather", "items": [
  {"sub": "linen shirt", "colour": "white", "texture": "linen", "slot": "base", "formality": 2, "warmth": 0, "pattern": "solid", "fit": "straight"},
  {"sub": "linen trousers", "colour": "beige", "texture": "linen", "slot": "bottom", "formality": 3, "warmth": 0, "pattern": "solid", "fit": "straight"},
  {"sub": "suede loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B11", "occasion": "everyday", "temp_c": 13, "rain": true, "expect": "reject", "rules": ["H11"], "score": 99, "reason": "Suede shoes in rain", "items": [
  {"sub": "oxford shirt", "colour": "light blue", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "blouson", "colour": "navy", "slot": "outer", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "stone", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede loafers", "colour": "tan", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B12", "occasion": "work", "temp_c": 17, "rain": false, "expect": "reject", "rules": ["H12"], "score": 69, "reason": "Three patterns", "items": [
  {"sub": "dress shirt", "colour": "white", "pattern": "stripe", "scale": "medium", "slot": "base", "formality": 4, "warmth": 1, "texture": "smooth", "fit": "straight"},
  {"sub": "sport coat", "colour": "mid grey", "pattern": "check", "scale": "large", "slot": "outer", "formality": 3, "warmth": 2, "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "navy", "pattern": "check", "scale": "large", "slot": "bottom", "formality": 3, "warmth": 2, "texture": "smooth", "fit": "straight"},
  {"sub": "derby", "colour": "dark brown", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B13", "occasion": "everyday", "temp_c": 20, "rain": false, "expect": "reject", "rules": ["H4"], "score": 69, "reason": "Two different accent families", "items": [
  {"sub": "knit polo", "colour": "burgundy", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "forest green", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B14", "occasion": "everyday", "temp_c": 20, "rain": false, "expect": "reject", "rules": ["H7"], "score": 100, "reason": "Tie on a polo with no jacket", "items": [
  {"sub": "knit polo", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "knit tie", "colour": "navy", "slot": "accessory", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"},
  {"sub": "chinos", "colour": "beige", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B15", "occasion": "event", "temp_c": 18, "rain": false, "expect": "reject", "rules": ["H13"], "score": 69, "reason": "Far below event formality", "items": [
  {"sub": "t-shirt", "colour": "white", "slot": "base", "formality": 1, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "jeans", "colour": "indigo denim", "slot": "bottom", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "minimal leather sneakers", "colour": "white", "slot": "shoes", "formality": 2, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B16", "occasion": "work", "temp_c": 16, "rain": false, "expect": "low", "rules": [], "score": 69, "reason": "Black jacket and shoes against brown: muddy", "items": [
  {"sub": "oxford shirt", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "sport coat", "colour": "black", "slot": "outer", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "brown", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "derby", "colour": "black", "slot": "shoes", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "leather belt", "colour": "black", "slot": "belt", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B17", "occasion": "everyday", "temp_c": 20, "rain": false, "expect": "low", "rules": [], "score": 69, "reason": "Low lightness contrast, black shoe and bright sock", "items": [
  {"sub": "knit polo", "colour": "tobacco", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "olive", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suede loafers", "colour": "black", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"},
  {"sub": "socks", "colour": "white", "slot": "socks", "formality": 3, "warmth": 0, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B18", "occasion": "work", "temp_c": 16, "rain": false, "expect": "low", "rules": [], "score": 69, "reason": "Two stripes of equal scale", "items": [
  {"sub": "dress shirt", "colour": "white", "pattern": "stripe", "scale": "medium", "slot": "base", "formality": 4, "warmth": 1, "texture": "smooth", "fit": "straight"},
  {"sub": "sport coat", "colour": "navy", "pattern": "stripe", "scale": "medium", "slot": "outer", "formality": 3, "warmth": 2, "texture": "smooth", "fit": "straight"},
  {"sub": "chinos", "colour": "beige", "slot": "bottom", "formality": 3, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "leather loafers", "colour": "brown", "slot": "shoes", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B19", "occasion": "everyday", "temp_c": 27, "rain": false, "expect": "low", "rules": [], "score": 69, "reason": "Corduroy in summer heat", "items": [
  {"sub": "pique polo", "colour": "navy", "slot": "base", "formality": 2, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "corduroy trousers", "colour": "brown", "texture": "corduroy", "slot": "bottom", "formality": 2, "warmth": 3, "pattern": "solid", "fit": "straight"},
  {"sub": "suede chukka", "colour": "dark brown", "slot": "shoes", "formality": 2, "warmth": 2, "pattern": "solid", "texture": "smooth"}]},
 {"id": "B20", "occasion": "work", "temp_c": 17, "rain": false, "expect": "reject", "rules": ["H5"], "score": 69, "reason": "Athletic socks with a suit", "items": [
  {"sub": "oxford shirt", "colour": "white", "slot": "base", "formality": 3, "warmth": 1, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit jacket", "colour": "charcoal", "set_id": "suit", "slot": "outer", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "suit trousers", "colour": "charcoal", "set_id": "suit", "slot": "bottom", "formality": 4, "warmth": 2, "pattern": "solid", "texture": "smooth", "fit": "straight"},
  {"sub": "oxford shoes", "colour": "black", "slot": "shoes", "formality": 5, "warmth": 2, "pattern": "solid", "texture": "smooth"},
  {"sub": "athletic socks", "colour": "white", "slot": "socks", "formality": 1, "warmth": 0, "pattern": "solid", "texture": "smooth"}]}
]
```

## 7. Occasions

| Occasion | Target F | Effect |
|---|---|---|
| Everyday | 2.5 | Polos, knits, chinos, jeans, loafers, plain sneakers |
| Work | 3.5 | Jacket or casual suit, collared or knit polo, leather shoes |
| Dinner | 3.25 | Darker colours, soft jacket or fine knit, loafers or boots |
| Event | 4.25 | Dark suit, dress shirt, oxfords or derbies; linen suit in summer |
| Travel | 2.25 | Knits, relaxed straight trousers, easy shoes, a removable layer |

Full formality marks within 0.5 of the target; rejection beyond 1.5. Darker, plainer and smoother reads as more formal ([Gentleman's Gazette](https://gentlemansgazette.com/the-formality-scale-how)); the targets are design choices. Let the user override the work target, since dress codes vary widely.

## Open questions

- Black tie and other strict dress codes are not modelled; "event" means smart, not tuxedo.
- Multicolour garments use the dominant colour only; a busy print could slip a clash through. Check secondary colours against H2 and H3 if the classifier provides them.
- Phone photos shift colour, especially navy against black and beige against stone. Let the user correct the detected palette colour.
- Body shape, height and trouser break are not considered.
- Weights and thresholds are untested with real feedback.
