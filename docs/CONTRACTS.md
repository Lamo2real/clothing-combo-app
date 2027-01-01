# Contracts

The single source of truth for how the parts fit together. If code and contract disagree, the contract wins, and it
changes in the same commit as the code. Shared shapes live in `web/src/shared/`.

## 1. Principles

1. The outfit engine, the 3D scene and the photo baking run **in the browser**. Next and Back never touch the network.
2. The app opens from a local copy of the wardrobe, shows today's outfit, and syncs afterwards.
3. No outfit is shown unless it passes every hard rule in `docs/research/style.md`. Showing nothing, with a clear
   reason, is better than showing a bad outfit.
4. Nothing personal in this public repository.

## 2. Outfit engine (`web/src/engine`)

Rules, palette and weights: `docs/research/style.md`. Pure TypeScript, deterministic per day and wardrobe.

## 3. 3D (`web/src/scene`, `web/src/bake`)

Interface: `web/src/shared/scene.ts`. Method: `docs/research/mannequin-3d.md` sections 5.4 to 5.11. Look:
`docs/research/visual-direction.md` section 3. Where the two disagree, visual-direction wins on light and camera,
mannequin-3d wins on geometry and textures.

- A garment is a template, a fit, a fabric and one baked atlas. There is no 3D file per garment.
- `web/src/scene/templates/` holds the only definition of each garment's shape, panels and landmark names. Both the
  scene and the baker import it; neither copies it.
- Units are metres, the mannequin faces +Z, feet at y = 0. "Left" always means the wearer's left.
- Atlas: `u` is the angle around the segment, `v` the height, sRGB, WebP, straight alpha. 1024 px for torso and legs,
  512 for shoes, 256 for belt, watch and the thumbnail.
- The body grid every garment is cut from is code (`scene/body.ts`). What is seen is a CC0 human mesh fitted to it
  (`body-mesh.bin`, sources in `docs/THIRD-PARTY.md`). Only the first outfit waits for that file, at most 4 s, with the flat
  view on screen; if it fails, the mannequin built in code is worn for that session.
- Colours stay true: a garment lit in the scene must still be recognisable as its photographed colour.
- Idle draws zero frames.

## 4. API

JSON shapes: `web/src/shared/api.ts` and `web/src/shared/types.ts`. Python mirrors them in `api/src/wardrobe_api/models.py`,
and a test compares the enums on both sides. The API is served by CloudFront at `/v1/*`, the same origin as the app: no
CORS. The user id comes only from the verified token's `sub`; another user's id always answers 404. Errors are
`ApiError`; messages are plain words that can be shown to the user.

| Route | Body → answer |
|---|---|
| `GET /v1/health` (public) | → `{ok, version}` |
| `GET /v1/me`, `PATCH /v1/me` | `{style?, onboarded?, settings?, consent?}` → `Me` (created on first use; `admin` only says whether to show People) |
| `POST /v1/session/media`, `DELETE /v1/session/media` | → 204 and the CloudFront signed cookies for `/img/{sub}/*`, 12 hours |
| `POST /v1/garments/batch` (at most 25) | `{garments: NewGarment[]}` → `BatchResult` |
| `POST /v1/garments/{id}/uploads` | `{sides}` → `{uploads}`: sign again, add or replace a side |
| `DELETE /v1/garments/{id}/uploads` | → `Garment`: stop waiting for photos not in storage; restore the previous one or drop the side, free. After 15 minutes `retry` does the same for a queued or processing garment; when no photo is missing, it asks for the cut-out or the tags again, free |
| `GET /v1/garments?cursor=` | → `SyncPage`, 500 per page |
| `PATCH /v1/garments/{id}` | `GarmentPatch` → `Garment`; 409 on a stale version |
| `POST /v1/garments/{id}/bake` | → `BakeUpload` |
| `POST /v1/garments/{id}/baked` | `{bakeId, landmarks, hex}` → `Garment` with status `ready` |
| `POST /v1/garments/{id}/retry` | → `Garment` |
| `DELETE /v1/garments/{id}` | → 204; images deleted, tombstone kept 90 days |
| `GET /v1/outfits/marks`, `PUT /v1/outfits/marks/{key}` | `{mark: "liked"\|"disliked"\|"saved"\|null, outfit?}` |
| `GET /v1/wear?from=`, `PUT /v1/wear/{day}`, `DELETE /v1/wear/{day}` | `{pieceIds}` → `WearEvent` |
| `GET /v1/weather?lat=&lon=` | → `WeatherNow`; one decimal only; cached 1 hour per place |
| `POST /v1/export`, `GET /v1/export/{id}` | → `ExportJob` |
| `DELETE /v1/account` | token issued in the last 5 minutes → 202 |
| `/v1/admin/people…` | admins only, section 4.5 |

### 4.1 Photo flow

1. The phone resizes to 1600 px JPEG (which drops location data), registers a batch and uploads straight to S3.
2. `cut` removes the background, writes the cut-outs, and passes the garment on when all its sides are done.
3. `tag` asks the vision model for the taxonomy fields, writes them except where `edited` or `given`, and sets `review`.
   The dominant colour is measured from pixels, not asked from the model.
4. The phone sees `review` on its next sync, bakes the atlas and thumbnail, uploads them and calls `baked`. At landmark
   confidence 0.7 or more this happens by itself; below it, or when the measured colour is more than 0.10 (Oklab) from
   every palette colour it may be read as (`style.md` section 3), the garment waits under "Check these".
5. Every step is idempotent, claims the work before paying for it, and ends in `failed` with a `problem` and a retry
   rather than in a loop.

### 4.2 Keys

Table `wardrobe-prod-data` (`pk`, `sk`, `gsi1` = `gsi1pk`, `gsi1sk`, TTL `ttl`): `USER#{sub}` with `PROFILE`, `GARMENT#{id}`,
`HASH#{sha256}`, `MARK#{key}`, `WEAR#{day}`, `USAGE#{day}`, `EXPORT#{id}`; `SYSTEM` with `CONFIG`, `DAY#{day}`,
`WEATHER#{lat},{lon}`; `PEOPLE` with `{sub}`: the day last used and, while being deleted, `closing`, never more. `gsi1` is `USER#{sub}` / `U#{updatedAt}#{id}` for sync.
Media bucket: `in/{sub}/{garmentId}/{side}/{uploadId}` (originals, never served), `img/{sub}/{garmentId}/{name}-{version}.webp`
(served, immutable), `export/{sub}/` (deleted after 1 day). Only `api/src/wardrobe_api/keys.py` builds keys.

### 4.3 Functions

Python 3.13, arm64, package `wardrobe_api`, names `wardrobe-prod-<name>`.

| Name | Handler | Package | Memory, timeout | Trigger |
|---|---|---|---|---|
| `api` | `wardrobe_api.http.handler` | zip | 1024, 15 s | HTTP API |
| `signup` | `wardrobe_api.signup.handler` | zip | 256, 5 s | Cognito PreSignUp, PostConfirmation |
| `tag` | `wardrobe_api.tag.handler` | zip | 512, 150 s | SQS |
| `account` | `wardrobe_api.account.handler` | zip | 1024, 900 s | async invoke by `api` (export, purge) and `admin` (close) |
| `admin` | `wardrobe_api.admin.handler` | zip | 512, 15 s | HTTP API, `/v1/admin/*` |
| `cut` | `wardrobe_cut.handler.handler` | container `api/cut/` | 6144, 60 s | SQS from S3 `in/` |

Environment: `TABLE_NAME`, `MEDIA_BUCKET`, `USER_POOL_ID`, `ACCOUNT_FUNCTION`, `CUT_QUEUE_URL`, `TAG_QUEUE_URL`,
`TAG_MODEL_ID`, `CDN_KEY_PAIR_ID`, `CDN_PRIVATE_KEY_PARAM` (SSM SecureString name), `APP_ORIGIN` (from the CloudFront
domain, read from SSM to avoid a cycle), `APP_VERSION`. Limits default in code and can be changed in `SYSTEM/CONFIG`.

### 4.4 Limits

1,500 garments a user, 800 photos a user a day, 5,000 photos a day in total, 10 retries a garment, one export a day; sign-up
closes for the day at 20 confirmed accounts or 30 attempts. Reserved atomically before any paid work. A reservation is
good on the UTC day it was made: a photo processed on a later day is counted again on that day. A switch in `SYSTEM/CONFIG` stops sign-up, cutting or tagging.

### 4.5 Admin

An admin sees who uses the app and manages their accounts, never what they add. That is enforced by the `admin`
function's own role, not by its code: it may use the sign-in service, the `PEOPLE` partition and the account function, and
nothing else. Anything added to `PEOPLE` or to these answers must keep to that.

| Route | Body → answer |
|---|---|
| `GET /v1/admin/people?email=&cursor=` | → `PeoplePage`, 60 a page; `email` is how the address starts |
| `POST /v1/admin/people` | `{email}` → 201 `Person`; Cognito emails a temporary password that works for 7 days |
| `POST /v1/admin/people/{id}/{pause\|resume\|invite}` | → `Person`; `invite` sends a new temporary password to someone who has not joined |
| `DELETE /v1/admin/people/{id}` | password entered in the last 5 minutes → 202; locked out at once, then removed like a deleted account |

- **Who is an admin:** members of the Cognito group `admin`. Each call needs the group in the token and an enabled member
  right now. The group is changed only with the owner's AWS credentials ([DEPLOYMENT.md](DEPLOYMENT.md) section 1);
  no function may add to it or set a password. An admin's own account cannot be paused or deleted here.
- A paused person cannot log in; what is open stops when its token ends, within 15 minutes;
  the cookies for their own pictures last up to 12 hours. Nothing of theirs is removed.
- Someone invited agrees to the terms when they choose their password (`consent` on `PATCH /v1/me`).
- `GET /v1/me` keeps the day someone used the app, once a day.
- The app is free. There is no plan, price or payment anywhere yet.

## 5. AWS

Everything is named `wardrobe-prod-*`, except the deploy role `wardrobe-github-deploy`, which is outside the prefix on
purpose so that it cannot manage itself. Everything is in `eu-north-1`, in Terraform (`infra/envs/prod`,
`infra/modules/*`, `infra/bootstrap`). It shares an account with other apps: apart from that role, nothing here may read,
change or delete a resource without the prefix, and account-wide settings are left alone. Deploys run only in GitHub
Actions on `main` through OIDC. The table, the
user pool and the media bucket have `prevent_destroy`. No account id, email or bucket name is written in the repository.
Repository secrets: `AWS_DEPLOY_ROLE_ARN`, `ROLE_BOUNDARY_ARN`, `ALARM_EMAIL` (optional); variable: `TF_STATE_BUCKET`.

## 6. Web app (`web/src`)

React 19, no router or state library. Look, words and motion: `docs/design.md`. Text uses the device's own faces;
nothing loads from another site.

| Folder | What |
|---|---|
| `app/` | shell, navigation, service worker registration |
| `ui/` | tokens, buttons, rows, fields, tabs, sheet, chips, toast, icons, motion, sound, haptics |
| `data/` | IndexedDB, sync, API client, auth, upload queue, mock mode |
| `screens/today`, `screens/capture`, `screens/wardrobe`, `screens/account`, `screens/people` | one folder per area; People (`/people`) is opened from Account, by admins only |

- `data/store.ts` is the only way screens read or change data. It answers from memory, saves to IndexedDB and syncs in the
  background; changes made offline are queued and replayed.
- Today paints from IndexedDB before auth or network. three.js, the baker and Amplify load only when needed.
- Screens are loaded by `app/screens.ts`, not `React.lazy`: React holds back what replaces a Suspense fallback for
  300 ms. The first screen's code is asked for while the local copy is read, one that has arrived is drawn at once, the
  old screen stays while the next is on its way, and placeholders appear only after 1 s.
- Failures the store reports by itself (`onNotice`) are error toasts.
- An outfit is named by one function (`screens/today/words.ts`): colour and kind of the outermost top and the trousers.
  The engine's `reason` is stored whole; the screen shows only a remark that can be checked (rain, warmth, matching
  leather), as a fragment, and otherwise nothing.
- Mock mode (`npm run dev:mock`) runs everything in the browser with a drawn demo wardrobe of about 60 garments. No AWS.
- Everything works with a keyboard, a screen reader, reduced motion and without WebGL.

## 7. Decisions after the first build (these win over anything above)

1. **Module names.** `web/src/scene/index.ts` exports `createScene(canvas, options): SceneHandle`; the scene handles drag
   on its canvas. `web/src/bake/index.ts` exports `guessLandmarks(template, side, image)`, `bakeGarment(input)` and
   `dominantColour(image)`. `data/baker.ts` adapts to these names. A missing or failing module is reported, never silent.
2. **Consent.** Sign-up sends `custom:consent` with the version date the API expects. The pool schema defines it from the
   first apply. The daily sign-up place is counted when an account is confirmed; unconfirmed attempts have their own,
   larger cap. Each refusal has its own message, and a refusal is not a Lambda error.
3. **Deleting an account** needs a real sign-in in the last 5 minutes: the API checks `auth_time`, the app asks for the
   password again.
4. **Marks.** `liked` and `disliked` exclude each other; `saved` is separate and never removes a like.
   `PUT /v1/outfits/marks/{key}` takes `{opinion?: "liked"|"disliked"|null, saved?: boolean, outfit?}` and answers 204.
   Saved outfits are listed in Wardrobe. `reason` may be empty.
5. **Limits and switches** answer 409 with code `limit` or `paused`. Bake uploads are limited (30 a garment a day), an
   unconfirmed bake is cleaned up, and a failed photo cannot be reprocessed without a new reservation. A reservation that no run
   has used (the photo had not arrived, or the step never started) pays for the next run or retry.
6. **`review` with a `problem`** is never baked automatically: the user sees the problem and decides.
7. **Replacing a photo** keeps the garment's id, favourite and history: `store.replacePhotos` uses
   `POST /v1/garments/{id}/uploads`.
8. **Onboarding** opens for any signed-in user with `onboarded: false`, wherever they land.
9. **Style** reaches the engine as `OutfitContext.style`.
10. **Sounds** are on by default in the app, the mock and the API.
11. **Tabs** share sign-in state: a different user in one tab stops sync and uploads in the others and clears their data.
12. **Caps**: sign-up closes at 20 confirmed accounts a day and takes at most 30 attempts a day. Accounts already waiting
    for their code can still confirm, so a day can exceed 20.
13. **The phone view.** Below 900 px one bar lies along the bottom with Today, Wardrobe, Add and Account: icons only, each
    named for screen readers and as a tooltip, targets at least 48 px, clear of the safe area. The current place has a filled
    (or, for the hanger, heavier) icon in the text colour, the others are outline and muted, so colour is not needed. The rail
    on a computer has the same four, with words: under the icons, and beside them from 1264 px. On a phone or
    tablet held upright, Today opens with the sheet closed: the figure, one line of weather and occasion, Back, the main
    action and Next. `Details`, a swipe up, opens the rest (name, marks, pieces, reason, laundry); it closes by
    `Details`, a swipe down on its top row or Escape. Held sideways and on computers everything shows. This replaces the tab
    bar and resting sheet in `visual-direction.md` section 3. Today places `GetAppOffer` (`ui/GetApp.tsx`) at the top of
    the sheet, loaded on demand.

## 8. Desktop app and getting it

- `desktop/` is a thin Tauri v2 window for Mac (universal `.dmg`) and Windows (`.exe`) on the deployed web app, whose
  address is baked in at build time. It bundles no web pages and gives the page no native access. It remembers size and
  place, keeps navigation to the app's own origin and opens other web and mail links in the system browser. It sets
  `window.__WARDROBE_DESKTOP__` and ends its user agent with `WardrobeDesktop/<version>`.
- Self-update exists only when the build had an update key: a signed newer version is downloaded quietly and installed
  when the app is closed.
- `.github/workflows/desktop.yml` publishes `downloads/Wardrobe.dmg`, `downloads/Wardrobe-Setup.exe` and, after them,
  `downloads/manifest.json`: `{version, files: {mac?: {path, size}, windows?: {path, size}}}`; with a key also
  `downloads/latest.json` and `downloads/updates/<version>/`. The web upload never touches `downloads/`. CloudFront never
  caches the two JSON files, follows the installers' five minutes, and answers 404 for a missing one.
- The web app (`app/device.ts`, `app/install.ts`, `ui/GetApp.tsx`) offers a Mac or Windows computer its installer only
  when the manifest lists it (paths under `/downloads/` only); else the browser's own install, else nothing. iPhone and
  Android get the Home Screen steps. **Installed** means: a standalone or window-controls window, iOS standalone, the
  desktop app, or remembered in `localStorage` `wardrobe-installed` (the browser said installed, or the person said "I
  installed it" or "It's on my phone"; a download alone does not count; signing out keeps it). Once installed, the front
  page never offers it again; Account still does. "Not now" hides the front-page offer for 30 days.

## Button feedback

Every button and link answers a press the same way (`ui/feedback.ts`, `ui/press.tsx`, `ui/press.css`). No control is
wired by hand for the press or the tap.

- **Sound** (Web Audio, no files, gain 0.7², 20 ms lead, each at most once in 60 ms; 2 ms rise to the peak, then decay).
  Screen Tap for a press: sine 1200 Hz 0.035 s 0.5, plus noise through a 3000 Hz band-pass (Q 2) 0.012 s 0.3. Double
  Buzz for a failure: square 150 Hz 0.3, at 0 for 0.08 s and at 0.11 s for 0.1 s. Disabled and `aria-disabled` controls
  and refused forms buzz; busy controls and `data-sound="off"` are silent.
- **One sound an action.** A failure within 100 ms takes the tap back; one failure reported twice buzzes once; a success
  within 2 s of a heard click adds nothing.
- The audio device is made while idle, never inside a tap, and resumed on a gesture. On iPhone the audio session is
  `ambient`: music keeps playing and the silent switch is respected. The sounds and haptics switches apply. Vibration:
  10 ms on success, `[14, 50, 14]` on failure.
- **Press:** 0.97 on pointer down (90 ms), spring back (240 ms), and a flat tint while held.
- **Results:** `<Button>`, `IconButton`, an action `Row` and `WearButton` whose `onClick` returns a promise show busy (ring; taps ignored,
  focus kept), then done (drawn tick, 1600 ms) only once it resolved, or error (nudge, 900 ms) when it rejects or answers
  `false`. A handler that catches its own error must return `false`. The reason is shown by the caller, with
  `toastError` for a toast. The store's changes resolve to `false` when this device could not write them down (its
  notice says so), so no tick is drawn. The button's width does not change.
- Reduced motion stills the press, ring, tick and nudge.
