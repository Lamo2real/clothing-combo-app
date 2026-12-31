# Real clothes on a rotatable male mannequin: research and build spec

Researched 31 December 2026. Nothing was built, measured or signed up for. "Estimate" marks my own figures; everything else links to a source. Prices and model lifecycles move fast: recheck before buying.

## 1. Recommendation

**Build A (parametric garments in three.js, textured from the two photos). Treat D (an optional AI still) as a later, separately approved feature. Do not use B for the wardrobe.**

The key design choice: **no 3D file per garment.** A garment is `template id + fit parameters + fabric + one WebP texture`. Geometry is generated in the browser from shared code; the only GLB is the mannequin. A prefetched swap is then a few thousand vertices rebuilt plus one already-uploaded texture, which should fit well inside 100 ms (estimate, to be measured).

What the user gets is a **faithful colour and pattern preview on a tidy, idealised garment shape**, not a photograph of them wearing it. See section 4.

## 2. Comparison

| | A. Parametric + photo texture | B. Image-to-3D per garment | C. AI try-on stills | D. A + optional C |
|---|---|---|---|---|
| Realism | Medium: true colour and print, generic shape and drape | Shape can look richer; unseen sides invented; output is a solid object, not a wearable shell (inference) | Highest per still | Medium live, high still |
| True 360 | Yes | Yes, of the object; not fitted to the mannequin | **No**: separate 2D images, details can drift between angles | Yes (A only) |
| Cost per 1,000 garments | About $3-10 compute (estimate) | $250-350 (TRELLIS.2 on fal) | $60-75 for one image each; times the number of angles; times the layers in an outfit | A, plus per still requested |
| Latency | 10-40 s once at upload (estimate); swap < 100 ms target | About 3-60 s on an H100, plus queue | 5-17 s per image (FASHN) | Instant; still in seconds |
| Failure modes | Bad mask or landmarks, smeared sides, generic fit | Holes, wrong topology, no layering, baked-in creases | Changed logo/pattern/fit, one garment per call, model retirement | A's, plus C's in the still |
| Licence | All components permissive (section 5.1) | Varies; see below | Vendor terms | As A and C |

### A. Parametric garments
Full control of layering, size and load, and no per-view AI cost. Its weakness is that every polo has the template's drape.

### B. Image-to-3D
- [TRELLIS.2](https://huggingface.co/microsoft/TRELLIS.2-4B): MIT; needs an NVIDIA GPU with 24 GB or more; about 3 s (512³) to 60 s (1536³) on an H100; raw meshes may have small holes. [On fal](https://fal.ai/models/fal-ai/trellis-2): $0.25 / $0.30 / $0.35 per generation, listed for commercial use.
- [Meshy API](https://docs.meshy.ai/en/api/pricing): 30 credits for textured image or multi-image to 3D; needs a Pro plan; the page gives no dollar price per credit.
- Tripo and Rodin: paid plans are reported to include commercial use ([comparison, secondary source](https://www.cloudspress.com/which-ai-3d-model-generator-can-agencies-use-for-paid/)). Not verified against vendor terms.
- Hunyuan3D: **not usable here.** Its [licence](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/LICENSE) excludes the EU, UK and South Korea.
- Verdict: cannot be layered, re-fitted or kept inside a triangle budget without clean-up we have no tool for. At most a later experiment for shoes.

### C. AI virtual try-on
- **Amazon Nova Canvas is gone.** It reached end of life on 30 September 2026 ([Bedrock lifecycle](https://docs.aws.amazon.com/bedrock/latest/userguide/model-lifecycle-legacy.html)). I found no AWS-native replacement (one search; not exhaustive).
- [Google Virtual Try-On](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/vto/virtual-try-on-001): $0.06 per image ([pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing)); available in europe-north1 and other EU regions; one person image plus one product image. Secondary sources report a retirement date in March 2027, but the official page I fetched listed none. **Confirm before building.**
- Gemini image models: about $0.034-0.067 per 1K image ([pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing)). General editors, so garment fidelity needs testing.
- [FASHN API](https://docs.fashn.ai/api-reference/tryon-v1-6): 1 credit per image at [$0.075 per credit](https://fashn.ai/pricing), about 5 / 8 / 12-17 s by quality mode; tops, bottoms, one-pieces only. Commercial-use licence stated, terms not reviewed.
- Self-hosting [FASHN VTON 1.5](https://github.com/fashn-AI/fashn-vton-1.5) (Apache-2.0): **licence trap.** Its [human parser](https://github.com/fashn-AI/fashn-human-parser) inherits the NVIDIA SegFormer licence, which restricts commercial use (verify the text). Do not ship it without replacing the parser or getting legal sign-off.
- Shoes, belts and watches are poorly covered by these services.
- Rotation: these produce single images. Eight angles is eight independent generations that need not agree, and the model has seen only your front and back photos.

### D. Hybrid
"Make a photo-real still" button: render the current A view, send it as the person image with one garment photo per call. Cost per 3-garment still: about $0.18-0.23. Label it "AI impression, details may differ". It sends garment photos to a second cloud, so it needs a privacy notice and the owner's approval. Using the mannequin render as the person image is untested: run 10 samples first.

## 3. Top risks
1. **Photo-to-template alignment** fails on crumpled, hung, folded or low-contrast photos.
2. **Looks like a paper doll**, especially at the sides, armpits, crotch, collars and lapels.
3. **Weak source for some categories**: front and back photos do not show what matters on shoes, watches and belts.

## 4. What is not achievable
- No true drape, weight, stretch or personal fit. Static pose only.
- Side surfaces are not in either photo. They are extrapolated; stripes and checks will not match perfectly there.
- Sheen, pile, transparency and weave depth cannot be measured from one lit photo. They come from a fabric preset the user can change.
- Colour depends on the phone's white balance and the room's light. Offer a colour correction control; do not promise a match.
- Shoes: a toe view and a heel view do not show the side. Ask for an extra side photo, or accept a generic shoe in the sampled colour.
- Watches and belts: a recognisable stand-in (dial crop, strap colour, buckle), no more.
- Open coats, linings, pleats, cargo pockets and chunky knit relief are flat or absent.

## 5. Build specification

### 5.1 Components and licences
[three.js](https://threejs.org) 0.188 (MIT), @gltf-transform 4.5 (MIT), meshoptimizer 1.3 (MIT), sharp 0.35 (Apache-2.0) as reported by npm. Segmentation: [BiRefNet](https://huggingface.co/ZhengPeng7/BiRefNet) (model card says MIT; have the training-data terms checked). Do not use a segmentation model without a commercial licence.

### 5.2 Mannequin (assets for the owner to approve; none were saved)

| Candidate | URL | Licence | Size / format | Notes |
|---|---|---|---|---|
| **MakeHuman base mesh (preferred)** | [base.obj](https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/3dobjs/base.obj) | [CC0 for assets](https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/LICENSE.md) | 1.75 MB OBJ | Keep only group `body`; the rest is helpers |
| Male shape targets | [targets/macrodetails](https://github.com/makehumancommunity/mpfb2/tree/master/src/mpfb/data/targets/macrodetails) | CC0 | about 40-130 KB each, `.target.gz` | Text vertex offsets, easy to apply in code |
| Rig and weights | [rigs/standard](https://github.com/makehumancommunity/mpfb2/tree/master/src/mpfb/data/rigs/standard) | CC0 | 41 KB + 3.0 MB JSON (`game_engine`) | Used once at build to lower the arms |
| Innerscene male base | [page](https://www.innerscene.com/tools/library/3d-parts/male-base-mesh-3d-person-rigged-a-pose-380e6d89) | CC0 (third-party repack of MakeHuman) | 4.3 MB GLB, about 109k triangles | Ready GLB, but must be decimated |
| Blender Human Base Meshes 1.4.1 | [demo files](https://www.blender.org/download/demo-files/) | CC0 | about 49 MB zip of `.blend` | Needs Blender or `bpy` to export; size from search results (the page refused automated fetch) |
| Mint male base | [page](https://mint.gg/free-3d-models/male-base-body-mesh) | CC0 claimed | 1.1 MB GLB, 18.8k triangles | Generated by the site's modelling tool; weak provenance, not advised |

Note: during research the first candidate's text was streamed through a pipe to check its header and group names. Nothing was saved to disk.

The MakeHuman code is GPL/AGPL. Do not copy its code; read only the CC0 data with our own script. Pin a commit hash and keep the licence file beside the output.

**Code-generated fallback** (no asset at all): loft superellipses `|x/a|^n + |z/b|^n = 1` through a table of stations (ankle, calf, knee, thigh, hip, waist, chest, shoulder, neck; upper arm, elbow, wrist) with half-width `a`, half-depth `b`, exponent `n` (2 to 2.6), 48 segments. Head is a plain ellipsoid, hands and feet simple wedges. It reads as a shop mannequin, which is acceptable, and it uses the same body table as below, so it is also the right first milestone.

Finish: matte mid-grey, featureless face (no likeness issues).

### 5.3 Build pipeline without Blender (`scripts/build-mannequin.mjs`)
1. Parse `base.obj`; keep `body` quads (roughly 13k vertices / 27k triangles, verify).
2. Apply male targets with weights: `v += w * delta`.
3. Rotate arm vertices about the shoulder joint with the rig weights to an A-pose about 15° from the torso; repair the armpit with a few smoothing passes.
4. Scale 0.1 (source units are decimetres), put the feet at y = 0.
5. Ray-cast from each segment axis (torso, each arm, each leg) on a fixed `(height, angle)` grid: write `body-grid.json`. Every garment is built from this.
6. Bake simple ambient occlusion into vertex colours.
7. Write GLB with @gltf-transform, then weld, quantize, meshopt. Target under 300 KB (estimate).

Every step is a Node script; no Python or Blender is required.

### 5.4 Templates and fits
One generator per family, pure functions `(bodyGrid, params) -> BufferGeometry`, used by both the browser and the texture baker.

| Family | Categories | Parameters |
|---|---|---|
| Torso + sleeves | T-shirt, polo, shirt, knitwear | sleeve length, neckline (crew, V, polo, collar), hem, tucked |
| Open front | blazer, coat, cardigan | length, lapel width, button stance, open or closed |
| Legs | straight and wide trousers, shorts | rise, thigh and hem width, break |
| Footwear | sneaker, derby, loafer, boot | 4 lofted lasts, sole height |
| Accessories | belt, watch | width, buckle; dial diameter, strap colour |

Starting ease, added to body **circumference**, in cm (estimates, tune by eye): tops slim 6, regular 10, relaxed 16, oversized 26. Knitwear +2. Blazer 12-18, coat 18-28. Trouser hem circumference: slim 34, straight 40, wide 52.

Collars, lapels, plackets and buttons are small extra strips sharing the garment texture.

### 5.5 Layers without clipping
All garments use the same `(height, angle)` grid per segment, so clipping is prevented by construction:

```
r[layer](h,θ) = max( body(h,θ) + ease[layer](h),  r[inner](h,θ) + gap )
```

- Order: body, shirt or tee, trousers, belt, knit, blazer, coat. Tucked tops go before trousers, untucked after.
- `gap` 3-6 mm. Smooth `r` once after the max to remove steps.
- Drop triangles of the body and inner layers where an outer layer covers them (ring and angle ranges), keeping a margin at necklines, cuffs, hems and jacket openings. This also removes z-fighting.
- Sleeves use the arm axis the same way; outer sleeves clamp over inner ones; cuffs may show 1.5 cm.
- Trouser hems clamp outside the shoe's ankle radius.
- Junctions (armpit, crotch) do not fit a radius grid: give them hand-tuned patch rings and test every layer pair.
- Recompute on the CPU at outfit change (estimate: under 5 ms). No physics.

### 5.6 Segmentation and alignment (at upload, Lambda)
1. Capture guidance in the UI: flat lay, sleeves spread slightly, trousers legs apart, plain contrasting floor, whole item in frame.
2. Apply EXIF rotation, segment, keep the largest component, close small holes, erode 2-3 px to remove the background halo.
3. Find landmarks from the mask for the chosen category:
   - tops: symmetry axis, collar centre, shoulder points, armpits (deepest concavities), cuffs (farthest points), hem corners;
   - trousers: waist corners, crotch notch, outer and inner hem corners;
   - shoes, belt, watch: bounding box and main axis only.
4. Match them to the same landmarks on the template's flat pattern. Warp with piecewise-affine triangles over landmarks plus resampled outline points (thin-plate spline if creasing is visible).
5. Score: mask/panel overlap and left-right asymmetry. Below the threshold, show the photo with draggable points. **Ship this editor in v1**; it is the answer to risk 1.

Category and fabric are chosen or confirmed by the user at upload, not guessed silently.

### 5.7 UV and projection maths
Do **not** project orthographically in 3D: it smears the sides and cannot handle sleeves that are spread in the photo but hang on the mannequin. Unroll instead.

For a ring at height `h`, angle `θ` (0 = front centre, positive toward the wearer's left), with `L(θ)` the arc length from the front centre and `Lq = L(90°)`:

```
front panel (|θ| <= 90°):  s = 0.5 + L(θ) / (2·Lq)            image left = wearer's right
back panel  (|θ| >  90°):  s = 0.5 - sign(θ)·(2·Lq - |L(θ)|) / (2·Lq)   image left = wearer's left
t = (h - hem) / (collar - hem)
photo_xy = warp[panel](s, t)
```

This assumes a ring symmetric front to back; otherwise use each half's own arc length. Neither photo is mirrored: at the wearer's left side, the front photo's right edge meets the back photo's left edge. Sleeves and trouser legs do the same about their own axes.

Seam blend, baked once into the texture atlas (atlas `u` = angle around the segment, `v` = height):

```
w = smoothstep(90° - δ, 90° + δ, |θ|)
colour = (1 - w)·front(s_f, t) + w·back(s_b, t)
```

- Clamp `s` to [0.015, 0.985] so background never leaks in.
- Before blending, match the back photo to the front using median Lab colour in the two seam bands.
- δ = 6° for plain fabric; 1-2° for stripes and checks, because a wide blend ghosts patterns.
- Fill uncovered texels by edge dilation.
- Flatten lighting gently: divide by a heavily blurred luminance inside the mask, limited to ±15%.
- The runtime then uses one ordinary material, with no custom shader.

### 5.8 Materials
`MeshStandardMaterial`, metalness 0 (buckle and watch case excepted). Albedo from the baked atlas (sRGB). Normal maps are small tiles **generated by our code** (no licence question), on a second UV set in metres so weave size stays constant.

| Fabric | Roughness | Normal tile | Strength |
|---|---|---|---|
| Cotton jersey | 0.90 | fine knit | 0.2 |
| Piqué (polo) | 0.90 | dot grid | 0.5 |
| Poplin / oxford | 0.80 / 0.85 | plain / basket weave | 0.15 / 0.35 |
| Wool suiting | 0.80 | twill | 0.25 |
| Coating wool | 0.95 | felt noise | 0.3 |
| Chunky knit | 0.95 | rib or cable | 0.8 |
| Denim / chino | 0.85 | diagonal twill | 0.5 / 0.3 |
| Leather | 0.45 | grain noise | 0.3 |

Light with one `RoomEnvironment` PMREM plus one directional light; neutral or no tone mapping, so photo colours are not shifted. No live shadows: a soft contact blob and baked occlusion.

### 5.9 Budgets and texture format
- Triangles: mannequin 27k, garment 3-8k, visible outfit under 80k, under 15 draw calls.
- Atlas: 1024×1024 for tops, outerwear and trousers; 512 for shoes; 256 for belt and watch. Plus a 256 px thumbnail. About 80-200 KB each in WebP (estimate).
- **Use WebP.** Atlases are made per user in Lambda, WebP needs no transcoder, and it keeps first view small. It does unpack fully in GPU memory ([Khronos guide](https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md)): about 5.6 MB per 1024² with mipmaps, so keep an LRU of about 16 uploaded atlases and `dispose()` the rest.
- Revisit KTX2 only if phones run out of memory. Use UASTC then: ETC1S handles busy colour and normal maps badly (same guide), and [KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html) adds a WASM transcoder.
- WebP has no effect on mesh size; meshopt handles the GLB.

### 5.10 Loading and swapping
- First view: show a static poster at once, lazy-load three.js, load mannequin and body grid, then the current outfit. Target under 2 s on 4G (estimate, measure).
- Prefetch the neighbours in each category carousel: fetch, `createImageBitmap` off the main thread (set orientation there, `flipY` is ignored for bitmaps), `renderer.initTexture()`, prebuild geometry.
- Swap in a single frame. Never block on the network: show the thumbnail colour until the atlas arrives.

### 5.11 Rendering on demand and fallback
- Render only when something changed: controls `change`, damping still settling, texture ready, resize, outfit change. Idle must draw 0 frames.
- DPR `min(devicePixelRatio, 2)`; `OrbitControls` limited to horizontal rotation and a little zoom; `touch-action` set so page scroll still works.
- Low tier (slow measured frames): DPR 1-1.5, no normal maps, no antialias.
- On `webglcontextlost`, prevent default and rebuild on restore; after a second loss, or without WebGL 2, show a 2D layered cut-out view with front/back toggle. It needs only the masks from 5.6.
- Keyboard and button rotation, with a text list of the outfit for screen readers.

### 5.12 AWS flow (eu-north-1)
Presigned upload to S3 -> SQS -> container Lambda (arm64): segment, landmarks, warp, bake with NumPy, write WebP -> DynamoDB holds template, parameters, fabric, landmarks and version -> CloudFront. Keep originals so garments can be re-baked when templates improve. Check that the segmentation model's cold start and memory fit Lambda before committing; this is unmeasured. All deployment goes through the project's normal CI.

### 5.13 Testing
- **Fixtures**: synthetic garment photos generated by script (checks, stripes, a letter on each side) with known landmarks. No real user photos in the public repo.
- **Unit**: UV orientation (the "L" mark lands on the wearer's left), seam continuity, `r[outer] >= r[inner] + gap` over every layer pair and fit.
- **Screenshots** (Playwright, fixed viewport and DPR): 0, 45, 90, 180, 270° for a set of outfits, compared with approved images with a small pixel tolerance.
- **Clipping**: render body and inner layers in flat ID colours; any ID pixel inside a covered zone fails. Run all pairs at 8 angles.
- **Performance**: assert triangle and draw-call limits from `renderer.info`, zero frames while idle, swap time via `performance.now()`. Headless GPU timing is not phone timing: measure 60 fps and swaps on a real mid-range Android and an iPhone.
- **Fidelity**: a person compares 30 real garments with their renders before launch.

## 6. Order of work
1. Code-generated mannequin, one T-shirt and one trouser template, synthetic textures. Proves swap speed and layering.
2. Segmentation, landmarks, manual point editor, baker. **Go/no-go on 30 real garments.**
3. MakeHuman mannequin (after asset approval), remaining templates.
4. Shoes, belt, watch (decide on a side photo for shoes).
5. Optional AI still, after a 10-sample spike and a check of the vendor's retirement date and terms.

## 7. Owner decisions needed
1. Approve the MakeHuman CC0 files in 5.2.
2. May the app ask for a side photo of shoes?
3. Is sending images to a non-AWS service acceptable for an AI still?
4. Legal check of the segmentation model's training-data terms.
