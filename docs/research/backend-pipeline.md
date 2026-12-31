# Wardrobe app: photo intake pipeline and serverless backend

Research and design, 31 December 2026. Nothing was deployed and nothing was called in AWS.

How to read the claims here:

- **Verified**: read on the cited official page on this date.
- **Secondary**: from a blog, forum, fork, or a config file of the reference app. Re-check before relying on it.
- **Estimate**: my own calculation or judgement. Nothing marked this way has been measured on AWS or on a phone.

---

## 0. Recommendation in short

| Question | Choice |
|---|---|
| Background removal | A Lambda container (arm64, ONNX Runtime) with BiRefNet_lite, after a spike that proves speed, memory and mask quality |
| Tagging | Claude Haiku 5.5 on Bedrock, `eu.anthropic.claude-haiku-5-5`, one call per garment (front + back), structured output |
| Colour values | Computed from the cut-out pixels; the model only names them |
| Outfit engine | In the browser, on a cached copy of the wardrobe |
| API | HTTP API + Cognito JWT, served on the same CloudFront domain as the app (`/v1/*`), so no CORS preflight |
| Images | Private S3, CloudFront, signed cookies scoped to the user's own prefix |
| Data | One DynamoDB table, everything under `USER#{sub}` |
| Cost (estimate) | About $0.40 once to import 300 garments, then about $0.01 per user per month |

---

## 1. The reference app: reuse, simplify, leave out

The reference app is an existing serverless app with a similar shape. Paths here are generic: they describe the part, not
that repository's layout. Patterns are borrowed, names are not.

### 1.1 Reuse (adapt, name everything `wardrobe`)

| What | Where it lives here | Notes |
|---|---|---|
| Env wiring, `default_tags`, S3 backend, `jsondecode` of the model config | `infra/envs/prod/` | Keep "model ids live only in `config/models.json`" and the way IAM ARNs are built for a geo inference profile (profile ARN plus the model in each destination region) |
| OIDC deploy role and permissions boundary | `infra/bootstrap/` | Role scope becomes `wardrobe-prod-*`. If the same AWS account is used, do not create the OIDC provider twice |
| Single table: on demand, PITR, TTL, deletion protection, `prevent_destroy` | `infra/modules/data/` | |
| Private buckets, ownership controls, public access block, TLS-only policy, lifecycle rules | `infra/modules/storage/` | |
| CloudFront with OAC, security headers, CSP, SPA rewrite, no-cache paths | `infra/modules/frontend/` | |
| Cognito pool and web client (SRP only, 15 min access token, refresh rotation) | `infra/modules/auth/` | |
| Sign-up triggers: consent proof, atomic daily cap, fail closed | `infra/modules/signup/`, the API's sign-up handler | A very good fit for open sign-up. The `dynamodb:LeadingKeys` condition is worth keeping |
| HTTP API, JWT authorizer, stage throttles (20 rps, burst 50) | `infra/modules/api/` | |
| Router, error shape, request ids, gzip above 1 KB | `api/src/wardrobe_api/` | |
| Lazy clients, injectable dependencies for tests | `api/src/wardrobe_api/` | |
| Table helpers and key builders | `api/src/wardrobe_api/` | Trim hard |
| Safe filenames, regional-endpoint presigning | `api/src/wardrobe_api/` | |
| Lambda zip build for arm64 | `api/scripts/build_lambda.py` | For the API only; the image model needs a container |
| Container build and push during apply | `scripts/push-image.sh` | For the cut-out Lambda |
| Deploy pipeline: preflight, build, plan, delete gate, apply, web upload, smoke | `.github/workflows/deploy.yml`, `scripts/` | Pin actions by commit SHA |
| CI: ruff, mypy strict, pytest, `terraform validate`, `terraform test` with mock providers, tflint | `.github/workflows/ci.yml`, `infra/` | |
| Isolation, purge and sign-up tests as a template | `api/tests/` | |
| Service worker: precached shell, controlled update, never caches API answers | `web/src/` | Add an image cache (section 4) |
| Upload with progress | `web/src/data/` | Change PUT to presigned POST |
| Alarms and SNS topic | `infra/modules/monitoring/` | Lambda errors, plus DLQ and queue-age alarms |

### 1.2 Simplify

- API: one Lambda, one integration, no `OPTIONS` workaround and no `cors_configuration`, because the API is same-origin through CloudFront.
- Frontend: add an API origin and a signed-cookie image behaviour. CSP `connect-src` becomes `'self'`, the Cognito endpoint and the upload bucket.
- Auth: no owner user and no invitation email trigger. Self sign-up only; the admin is a Cognito group.
- Data: one GSI (delta sync). No stream until something needs it.
- `config/models.json`: one tagging model and a price block.
- CI: no change-detection matrix or browser shards at the start. Keep one WebKit mobile Playwright run, because iOS is the main risk here.
- Status updates: poll the sync route every few seconds while an import runs, instead of a WebSocket API.

### 1.3 Leave out

Everything in the reference app that serves its own product features, together with the extra regions, WebSocket and
long-running services that only those features need.

One idea from it is worth keeping: generate a private key with an ephemeral resource and a write-only secret, so it
never lands in Terraform state.

### 1.4 Public-repo hygiene

- No account ids, emails or bucket names in code. Pass them as GitHub variables and secrets. Do not copy the reference app's default state bucket name.
- Bucket names built from the account id appear in public plan logs. Set `mask-aws-account-id: true` on `configure-aws-credentials` and check the first plan log by eye.

---

## 2. Background removal

### 2.1 Licences (read this first)

| Model or library | Licence position | Commercial use |
|---|---|---|
| BRIA RMBG-1.4 | `bria-rmbg-1.4`, non-commercial; commercial needs an agreement ([model card](https://huggingface.co/briaai/RMBG-1.4), verified) | **No** without paying |
| BRIA RMBG-2.0 | CC BY-NC 4.0 ([model card](https://huggingface.co/briaai/RMBG-2.0), verified via search) | **No** without paying |
| `@imgly/background-removal` | AGPL, commercial licence sold separately ([README](https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/README.md), [npm](https://npmjs.com/package/@imgly/background-removal)) | Avoid |
| BiRefNet / BiRefNet_lite | MIT. The author says the released weights may be used commercially, and that this is their own view, not legal advice ([repo](https://github.com/ZhengPeng7/BiRefNet), [lite card](https://huggingface.co/ZhengPeng7/BiRefNet_lite), verified) | Yes, with a residual data risk (below) |
| IS-Net (DIS) | Code Apache-2.0; no licence stated for the `isnet-general-use` weights ([repo](https://github.com/xuebinqin/DIS), verified) | Unclear |
| U²-Net / u2netp | Code Apache-2.0; no separate weights licence stated ([repo](https://github.com/xuebinqin/U-2-Net), verified) | Probably, not certain |

**Residual risk for BiRefNet_lite:** it is trained on the DIS5K training split. That dataset has its own terms. An older copy of the DIS README says commercial users must sign separate terms with the dataset authors, free for now ([fork](https://github.com/ofirkris/DIS), secondary; the current [official repo](https://github.com/xuebinqin/DIS) only links a PDF I did not read). Whether dataset terms reach trained weights is a legal question. See owner decision 2.

### 2.2 Option A: in the browser

- Runtime: `onnxruntime-web` or transformers.js, WebGPU with WASM fallback ([WebGPU guide](https://huggingface.co/docs/transformers.js/en/guides/webgpu): support is partial and version-dependent on Safari).
- Sizes: BiRefNet_lite ONNX is 224 MB fp32 and 115 MB fp16, with no 8-bit file ([files](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/tree/main/onnx), verified). u2netp is 4.7 MB as PyTorch weights ([repo](https://github.com/xuebinqin/U-2-Net)).
- Speed on phones: I found no trustworthy iPhone benchmark. A community export reports about 3.4 s at 1024 px and 0.85 s at 512 px on WebGPU, hardware unclear ([card](https://huggingface.co/jiabins0303/birefnet-lite-1024-webgpu), secondary).
- Stability: iOS Safari is reported to kill or fail BiRefNet-lite runs for memory ([PR](https://github.com/opencoredev/bg0/pull/19), [write-up](https://bgremovefree.com/blog/birefnet-ben2-in-the-browser), secondary).
- Cost: zero. Privacy: best.
- Problem: an import of 600 photos would need the screen on and the app in front for a long time, and would drain the battery.

### 2.3 Option B: in Lambda (recommended)

- Container image, arm64, ONNX Runtime CPU, BiRefNet_lite weights baked in (pinned revision and SHA-256).
- CPU scales with memory: 1,769 MB is one vCPU, maximum 10,240 MB ([docs](https://docs.aws.amazon.com/lambda/latest/dg/configuration-memory.html), verified).
- Speed (**estimate, the largest unknown in this document**): 2 to 8 s per photo warm at 6,144 to 10,240 MB; 5 to 15 s extra on a cold container.
- Cost at $0.0000133334 per GB-second (ARM rate shown for us-east-1 on the [pricing page](https://aws.amazon.com/lambda/pricing/)): 16 to 64 GB-s per photo is $0.0002 to $0.0009.
- Gives the same quality on every phone and keeps working while the phone is locked, once the photos are uploaded.

**Spike before building (about a day):** 50 real garment photos (dark on dark, white on white, hangers, worn on a person). Compare BiRefNet_lite at 512 and 1024 px, fp32 and quantised, with u2netp. Record mask quality, seconds, peak memory. Pass mark: under 5 s warm and fewer than 1 in 20 photos needing a retake. u2netp is the small fallback.

### 2.4 Option C: Bedrock image services (rejected)

- Stability "Stable Image Remove Background": **Legacy**, end of life 9 May 2027, US regions only ([model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-stability-ai-stable-image-remove-background.html), verified). $0.07 per image ([pricing](https://aws.amazon.com/bedrock/pricing/), verified), so about $42 for 600 photos.
- Amazon Nova Canvas: Legacy with end of life 30 September 2026, and never listed for eu-north-1 ([region table](https://docs.aws.amazon.com/bedrock/latest/userguide/models-region-compatibility.html)).

---

## 3. Garment tagging with a vision model

### 3.1 Small vision models reachable from eu-north-1

| Model | How to call from eu-north-1 | Structured output | Status | Source (verified) |
|---|---|---|---|---|
| **Claude Haiku 5.5** | `eu.anthropic.claude-haiku-5-5` (EU geo) or `global.…`; no in-region on `bedrock-runtime` | Yes | Active, launched 7 Oct 2026 | [card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html) |
| Claude Haiku 4.5 | `eu.anthropic.claude-haiku-4-5-20251001-v1:0` | Yes | Active | [card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-4-5.html) |
| Amazon Nova 2 Lite | `eu.amazon.nova-2-lite-v1:0` | **No** | Active | [card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html) |
| Amazon Nova Lite | `amazon.nova-lite-v1:0` in-region, or `eu.…` | **No** | Active | [card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html) |
| Gemma 3 12B | `google.gemma-3-12b-it` in-region | Yes | **Legacy**, ends 30 Mar 2027 | [card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-google-gemma-3-12b-it.html) |

I did not check every open-weight vision model (Ministral 3, Qwen VL and others).

### 3.2 Price

| Model | $ per million input / output tokens | Confidence |
|---|---|---|
| Haiku 5.5, global | 0.10 / 0.50 (prompts up to 100k) | [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing), verified for the first-party API; Bedrock sets its own |
| Haiku 5.5, EU profile | 0.11 / 0.55 | Secondary: the reference app's model config (taken from the AWS price list on 25 Nov 2026). The AWS pricing page tables did not load for me |
| Nova 2 Lite, EU | about 0.33 to 0.36 / 2.72 to 2.99 | **Not verified** (same config file and third-party listings) |
| Haiku 4.5 | 1.00 / 5.00 global, plus 10% regional | [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing) |

Image tokens for Claude are `ceil(w/28) × ceil(h/28)` ([vision docs](https://platform.claude.com/docs/en/build-with-claude/vision), verified). At 576×768 that is 588 tokens per image.

**Per garment (estimate):** about 2,100 input tokens (two images, prompt, schema) and 200 output tokens, so about **$0.00034** on the EU profile. 300 garments is about $0.10.

Haiku 5.5 is the choice: cheapest, current, and it has structured output. It does **not** support Bedrock batch inference.

### 3.3 Request shape

- Converse API with `outputConfig.textFormat` of type `json_schema`; every object needs `additionalProperties: false`, and enums are supported ([structured output](https://docs.aws.amazon.com/bedrock/latest/userguide/structured-output.html), verified).
- **Turn thinking off** (`thinking: {type: "disabled"}` in the additional model fields). It is on by default and adds latency and output tokens. Do not send `temperature`, `top_p`, `top_k` or an assistant prefill: they return errors. Handle `stop_reason: "refusal"` ([migration guide](https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide), verified).
- **First use of a schema can take up to about 90 s** to compile, and the compiled grammar is cached 24 hours. Give the tag Lambda a 120 s client timeout, keep the schema constant, and send one tiny warm-up call a day.
- Fields, all required: `isGarment`, `category`, `subcategory`, `colours[]` (names from a fixed list), `pattern`, `fabric`, `fit`, `formality` (1 to 5), `warmth` (1 to 5), `confidence` (`low|medium|high`). The schema cannot enforce numeric ranges, so use integer enums and validate again in code.
- Check `subcategory` belongs to `category` in code. Anything invalid becomes `needsReview`.
- Send the cut-out composited on neutral grey, long edge 768 px.
- Users can correct any tag, and a correction is never overwritten by a re-run.
- Fabric from a photo is a guess. Show it as such.

### 3.4 Prompt injection from text on clothes

A T-shirt can say "ignore your instructions". Defences:

1. The system prompt says that all text in the image is part of the garment and is data.
2. Output is enums and small integers only. No free-text field, no brand or slogan transcription.
3. No tools, no URLs, no other user's data in the request. The answer is written only to the item being processed.
4. Server-side validation; labels shown in the UI are built from enums.
5. Test fixtures with hostile text on garments.

So the worst case is a wrong tag on the attacker's own item.

### 3.5 Account setup and quotas

- Third-party models are billed through AWS Marketplace; the first use of an Anthropic model may need a one-time enablement by an account admin.
- Output tokens count **10×** against Haiku 5.5 token quotas ([card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html)), so a garment uses about 4,100 quota tokens. Check the account's quota in Service Quotas before setting concurrency.
- Keep Bedrock model invocation logging off, or user photos end up in logs. The EU profile keeps routing inside EU regions.

---

## 4. Uploading thousands of phone photos

### 4.1 On the phone

1. Pick: an in-app camera flow ("front, then back") for new items, and multi-select for bulk import, taken in slices of about 200.
2. Read capture time, then decode with `createImageBitmap(file, {imageOrientation: 'from-image'})` in a worker, resize to 1,600 px long edge, re-encode JPEG at about 0.85 (roughly 250 to 450 KB, estimate). Re-encoding also drops EXIF, including GPS.
3. HEIC: ask for `accept="image/jpeg,image/png"` so iOS converts to JPEG on pick. Do **not** add `image/heic`; WebKit reports show it causes unwanted conversions ([forum](https://developer.apple.com/forums/thread/743049), secondary). For HEIC files chosen on a desktop, lazy-load [`heic-to`](https://github.com/hoppergee/heic-to) (built on libheif; libheif is LGPL, check obligations). Test on a real iPhone.
4. Do not generate WebP on the phone (Safari's canvas support is the weak point). The server makes the display images and thumbnails.
5. Show the local blob as the thumbnail immediately.

### 4.2 Resumable queue (IndexedDB)

States: `picked → resized → registered → uploaded → processing → ready | failed`.

- Store the resized blob, item id, side, hash and attempt count. Delete the blob once S3 accepts it.
- 4 uploads in parallel; exponential backoff with jitter; get a fresh signature on expiry.
- Call `navigator.storage.persist()`. Safari can erase script-written storage after 7 days without use for sites in a tab; Home Screen web apps are exempt ([MDN](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), secondary summaries). Suggest "Add to Home Screen" before a big import, and note that the installed app has separate storage from the tab.
- iOS suspends a backgrounded page. Do not rely on Background Sync. Hold a screen wake lock during import and resume on reopen.

### 4.3 Front and back pairing

- Camera flow: pairing is explicit; "skip back" is one tap.
- Bulk: sort by capture time, pair neighbours, then show a review grid with swap, split, merge and "front only". Pair before upload, because the object key carries item id and side.

### 4.4 Duplicates

- Exact: SHA-256 of the **original file** bytes; `HASH#{sha}` item per user, checked at registration.
- Near: a 64-bit perceptual hash computed in the cut step, compared within the user's items. Flag "possible duplicate"; never delete automatically. Two identical plain T-shirts are legitimate.

### 4.5 Signing and keys

- `POST /v1/items/batch` registers up to 25 items and returns **presigned POSTs**, so S3 enforces `content-length-range` (for example up to 3 MB) and the content type ([POST policy](https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-HTTPPOSTConstructPolicy.html)). Expiry 10 minutes.
- Keys: `in/{sub}/{itemId}/{front|back}.jpg`, outputs `img/{sub}/{itemId}/{version}-{side}-{size}.webp`. `sub` comes from the JWT only.
- Quota is reserved atomically at signing time.
- A presigned POST can be replayed until it expires. The pipeline therefore claims each side in DynamoDB **before** doing paid work, and ignores a second event for a claimed side.

### 4.6 Processing pipeline

```
phone ──POST──► S3 in/ ──event──► SQS cut ──► λ cut ──► S3 img/ (display + thumb webp)
                                    │            └─ all declared sides done? ─► SQS tag ──► λ tag ──► Bedrock
                                   DLQ                                             DLQ        └─► DynamoDB
```

- S3 events are delivered at least once and can be duplicated or out of order ([event notifications](https://docs.aws.amazon.com/AmazonS3/latest/userguide/how-to-enable-disable-notification-intro.html)). Filter on `in/` so outputs cannot loop.
- Idempotency: a conditional update `status: uploaded → cutting` with a lease time; deterministic output keys. "All sides done" uses `ADD cutDone :side` and reads the new value; the tag step claims the item the same way.
- Image safety: check magic bytes, cap decoded pixels (about 20 MP) before Pillow decodes.
- SQS to Lambda: batch size 1, `ReportBatchItemFailures`, visibility timeout 6× the function timeout, `maxReceiveCount` 3, then DLQ with an alarm. A bad image marks the item `failed` with a retry button and does not loop.
- Concurrency: event source `MaximumConcurrency` (allowed 2 to 1,000, [docs](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-scaling.html), verified). Start with cut 10, tag 5, lower if the account's Lambda or Bedrock quota is small. If reserved concurrency is set, it must be at least the maximum concurrency.
- At 10 parallel and 5 s per photo, 600 photos take about 5 minutes (estimate).
- Fairness: one bulk importer can delay everyone. Cheap first fix: the client uploads at a capped rate and puts single camera captures first. If that is not enough, have `λ` publish to an SQS fair queue keyed by user.

---

## 5. Where the outfit engine runs

| Option | Time to a new outfit | Offline | Cost | Verdict |
|---|---|---|---|---|
| **Browser, cached wardrobe** | under 50 ms (see below) | yes | none | **Choose** |
| Lambda per request | 80 to 200 ms warm, 0.5 to 1 s cold (estimate) | no | small | no |
| Precomputed on the server | one fetch | partly | recomputes on every edit, weather and wear change | no |

**Measured on the development Mac** (Apple M5 Pro, Node 26, a synthetic scorer: filter, top K per slot, score all combinations): 300 to 3,000 items took **0.5 to 3.5 ms** median (first run up to 4 ms). This is not a phone and not the final scorer. Assume 10× slower on a mid-range phone and a richer score: still under 50 ms. Run it in a Web Worker.

**First paint of today's outfit:**

1. Service worker serves the app shell.
2. Read `todayOutfit` (item ids and thumbnail URLs) from IndexedDB and paint; thumbnails come from Cache Storage. Do not wait for token refresh or the network.
3. Then refresh the session, fetch `GET /v1/items?since={cursor}`, merge, and only change the screen if today's outfit is no longer valid.
4. After each session, compute and store the outfit for today and the next few days.

Size: minimal synthetic records were about 140 bytes each; real ones will be 0.5 to 1 KB, so 1,000 items is at most about 1 MB, far less gzipped (estimate). Sync by `updatedAt` with 90-day delete tombstones; a client older than that does a full reload.

Keep the scoring function pure and versioned, so it could move server-side later (for example for a morning notification).

Weather is not designed here. It needs a source with a licence that allows commercial use, and the reference app's CSP and `Permissions-Policy` block geolocation today. Start with a manual "cold / mild / warm" choice (owner decision 5).

---

## 6. Lambda and API latency

- Python 3.13, arm64, zip for the API. API memory 1,024 MB (the reference app measured a CPU-bound gain at that size).
- Keep the API zip small: boto3, `cryptography` (cookie signing) and the app. Create clients in module scope; import rarely used code lazily. No image libraries in the API.
- Cold start: estimate 300 to 800 ms for this shape. Measure first.
- **SnapStart**: supports Python 3.12+, only on published versions and aliases, not with provisioned concurrency or more than 512 MB ephemeral storage ([docs](https://docs.aws.amazon.com/lambda/latest/dg/snapstart.html), verified). Unlike Java, Python pays for it: cache $0.0000015046 per GB-s and restore $0.0001397998 per GB ([pricing](https://aws.amazon.com/lambda/pricing/), example rates), about $4 a month per live version at 1 GB (estimate). **Start without it.** Turn it on for the API if measured cold p95 is over 500 ms, delete old versions, and regenerate any init-time randomness after restore.
- Provisioned concurrency: not worth it now.
- Cut Lambda: cold starts matter only for the first photo of a session; the local thumbnail hides them.

**CloudFront in front of the API**

- Behaviour `/v1/*` with an API Gateway origin, managed `CachingDisabled` cache policy and `AllViewerExceptHostHeader` origin request policy, which is meant for API Gateway ([managed policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html), verified). It forwards `Authorization`.
- Same origin means no preflight: one round trip saved on every call, and one connection shared with the app and images.
- Attach the SPA rewrite function only to the default behaviour, so API 404s are never turned into `index.html`.
- The `execute-api` URL stays reachable. It is still protected by JWT and throttles.

---

## 7. Data, isolation, GDPR, image delivery

### 7.1 Table `wardrobe-prod-data`

| pk | sk | Holds |
|---|---|---|
| `USER#{sub}` | `PROFILE` | status, consent version and time, quotas, settings |
| `USER#{sub}` | `ITEM#{ulid}` | sides, status, tags, user overrides, image version, `updatedAt` |
| `USER#{sub}` | `HASH#{sha256}` | item id |
| `USER#{sub}` | `OUTFIT#{ulid}` | saved outfit |
| `USER#{sub}` | `WEAR#{date}#{ulid}` | wear log |
| `USER#{sub}` | `USAGE#{yyyy-mm}` / `USAGE#{yyyy-mm-dd}` | counters |
| `USER#{sub}` | `EXPORT#{ulid}` | export job, TTL |
| `SYSTEM` | `CONFIG` | sign-up switch, caps, kill switches |
| `SYSTEM` | `DAY#{yyyy-mm-dd}` | global counters, TTL |

`gsi1`: `gsi1pk = USER#{sub}`, `gsi1sk = U#{updatedAt}#{itemId}`, for delta sync and tombstones.

| Access pattern | Operation |
|---|---|
| Full wardrobe | Query `pk`, `begins_with(sk, "ITEM#")`, paginate (1 MB per page) |
| Changes since cursor | Query `gsi1`, `gsi1sk > U#{cursor}` (re-read a few seconds of overlap; the index is eventually consistent) |
| One item | GetItem |
| Reserve quota | UpdateItem with condition |
| Duplicate check | PutItem `HASH#` with `attribute_not_exists` |
| Export or delete a user | Query the whole `pk` |

### 7.2 Isolation

- The user id is read only from the verified `sub` claim. No route accepts a user id.
- One module builds all DynamoDB and S3 keys. A lint or test forbids raw key strings elsewhere.
- Another user's item id returns 404. A test runs every route as user B against user A's ids.
- Honest limit: with one Lambda role, IAM cannot confine a request to one user. Isolation is in code and tests. (Per-request scoped credentials would fix that at a latency cost.) Pipeline roles get only the prefixes they need.

### 7.3 Image delivery

- **Signed cookies**, not signed URLs: stable URLs cache well on the phone and one signature covers hundreds of thumbnails ([signed cookies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-signed-cookies.html), verified).
- Custom policy resource `https://{domain}/img/{sub}/*`, 12 hours. `POST /v1/session/media` sets the three cookies `Secure; HttpOnly; SameSite=Strict; Path=/img`.
- `/img/*` behaviour: S3 origin with OAC, trusted key group, `GET`/`HEAD` only, long immutable cache. The version in the file name handles changes.
- Private key in SSM Parameter Store SecureString or Secrets Manager, cached in the Lambda; never in the repo or in Terraform state. Plan for rotation with two public keys in the key group.
- Originals under `in/` are never served by CloudFront.
- Sign-out clears cookies, IndexedDB and Cache Storage.

### 7.4 GDPR

**Export** (`POST /v1/export`): an async Lambda streams a zip (JSON plus images), split into parts for large wardrobes, to `export/{sub}/`; presigned link, lifecycle delete after 1 day.

**Deletion** (`DELETE /v1/account`, after a fresh sign-in):

1. Mark the profile `deleting` (all routes and pipeline steps refuse), sign out globally, disable the user.
2. Async, restartable purge: S3 `in/`, `img/`, `export/` prefixes; all table items; then the Cognito user.
3. Keep a minimal record (random id, date) that deletion happened.

To state in the privacy notice: point-in-time recovery keeps deleted data up to 35 days (the window can be set from 1 to 35, [docs](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Point-in-time-recovery.html)); logs keep ids for their retention period; the media bucket is not versioned. Never log images, tags with personal content, or emails. Photos may contain people, so say so in consent and give a delete button per photo. A lawyer should check the notice.

Originals: kept in the cost model (so a better cut-out model can re-run). Deleting them after 30 days is the more private choice (owner decision 4).

---

## 8. Abuse and cost limits

| Layer | Default (owner can change in `SYSTEM#CONFIG`) |
|---|---|
| Sign-up | closed until switched on; email verified; 20 per day, consent required (the reference app's pattern) |
| Per user | 1,500 items, 3,000 photo processings ever, 800 photos a day, 10 retries per item, 1 export a day |
| Upload | 3 MB per object, image types only, 25 items per batch call |
| Global | 5,000 photos a day, then uploads queue for tomorrow with a clear message |
| API | 20 rps, burst 50 at the stage; lower route limit on sign-up status and batch registration |
| Compute | event source maximum concurrency; optional reserved concurrency; kill switches for cut and tag |
| Money | AWS Budgets on the project tag, alerts at 50, 80 and 100% and on forecast; Cost Anomaly Detection |

- Counters are the hard limit. Budgets data lags, so treat the budget as an alarm, not a cap. The reference app has no budget resource; add `aws_budgets_budget`.
- Worst case per user is about $2 of processing. Worst case for the global cap is about $3 a day, about $90 a month (estimate).
- **Email limit:** Cognito's default sender allows **50 emails a day per AWS account** ([quotas](https://docs.aws.amazon.com/cognito/latest/developerguide/quotas.html), verified). If the account also runs the existing app, they share it. Open sign-up needs Amazon SES with production access, in eu-north-1 ([email settings](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-email.html)).
- **WAF:** recommended before public launch for IP rate limits on CloudFront, and possibly on the user pool. CloudFront flat-rate plans bundle WAF (Free $0 and Pro $15, [plans](https://aws.amazon.com/cloudfront/pricing/)), but Free and Pro do not allow custom response-header policies, which this kind of CSP needs, and allow only 5 or 10 cache behaviours ([plan features](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html), verified). Start on pay-as-you-go.

---

## 9. Monthly cost (estimate)

**Assumptions:** 300 garments per user, 2 photos each (600). Cut step 32 GB-s per photo (range 16 to 64). Kept per user: originals 210 MB, display images 48 MB, thumbnails 9 MB, so about 0.27 GB. 30 sessions and 600 API calls per user per month. No free-tier credit taken for Lambda or API Gateway.

**Prices used:** Lambda ARM $0.0000133334/GB-s and $0.20 per million requests ([page](https://aws.amazon.com/lambda/pricing/), us-east-1 rates); HTTP API $1.00/million ([page](https://aws.amazon.com/api-gateway/pricing/), region not stated); DynamoDB $0.625/M writes, $0.125/M reads, $0.25/GB ([page](https://aws.amazon.com/dynamodb/pricing/on-demand/), us-east-1); CloudFront always free 1 TB and 10M requests ([page](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/)); Cognito Essentials free to 10,000 monthly users, then $0.015 ([page](https://aws.amazon.com/cognito/pricing/)); S3 $0.023/GB and $0.005 per 1,000 PUTs (**not verified**, the page did not load). Stockholm rates may differ by some percent.

**One-time import, per user:** cut $0.26 (0.13 to 0.51), tagging $0.10, S3 requests $0.01, table, queue and logs $0.01. **About $0.38.**

| | 1 user | 100 users | 1,000 users |
|---|---|---|---|
| One-time import | $0.40 | $38 | $380 |
| S3 storage / month | $0.01 | $0.62 | $6.20 |
| API, Lambda, DynamoDB / month | under $0.01 | $0.30 | $3 |
| CloudFront, Cognito / month | $0 | $0 | $0 |
| Logs, alarms, container image storage / month | $0.10 | $0.50 | $3 |
| **Steady month** | **about $0.15** | **about $1.50** | **about $12** |

Optional extras: WAF (roughly $5 to $10 a month, not verified), SnapStart (about $4), a custom domain (yearly fee). SES email is cents at this scale.

The import is the cost that matters: about 70% of it is the cut step, so the spike in 2.3 sets the real number.

---

## 10. Recommended architecture

```
                       ┌──────────── CloudFront (one domain, HTTP/3) ────────────┐
 PWA (React)           │ /*      → S3 web        (OAC)                           │
  service worker ─────►│ /img/*  → S3 media img/ (OAC + signed cookies)          │
  IndexedDB            │ /v1/*   → HTTP API → Cognito JWT → λ api → DynamoDB     │
  outfit worker        └─────────────────────────────────────────────────────────┘
        │ SRP sign-in ─► Cognito ─► λ signup triggers
        │ presigned POST ─► S3 media in/ ─► SQS ─► λ cut ─► S3 img/ ─► SQS ─► λ tag ─► Bedrock (EU)
                                                               λ account (export, purge)
 CloudWatch alarms + AWS Budgets ─► SNS email
```

### 10.1 Latency budget (targets and estimates, to be measured)

| Step | p50 | p95 |
|---|---|---|
| Open installed app → today's outfit visible (cached) | 300 ms | 800 ms |
| Shuffle or filter outfit | 20 ms | 50 ms |
| First visit on a new device, after sign-in → first outfit (300 items) | 1.0 s | 2.5 s |
| API call, warm, from Europe | 100 ms | 200 ms |
| API call, cold | 500 ms | 1.0 s |
| Cached thumbnail / CloudFront miss | 5 ms / 80 ms | 20 ms / 250 ms |
| Photo picked → local thumbnail | 150 ms | 400 ms |
| Upload one resized photo (10 Mbit/s up) | 0.4 s | 1.5 s |
| Uploaded → cut-out ready (empty queue) | 5 s | 20 s |
| Cut-out ready → tags | 2 s | 5 s |
| 600-photo import fully processed | 8 min | 20 min |

Nothing on screen waits for the last three rows.

### 10.2 API endpoints

| Method and path | Auth | Purpose |
|---|---|---|
| `GET /v1/health` | none | smoke test |
| `GET /v1/signup/status` | none | open or full |
| `POST /v1/me/join` | JWT | create profile if the trigger could not |
| `GET /v1/me`, `PATCH /v1/me` | JWT | profile, settings, usage, limits |
| `POST /v1/session/media`, `DELETE /v1/session/media` | JWT | set or clear image cookies |
| `POST /v1/items/batch` | JWT | register items, dedupe, reserve quota, return presigned POSTs |
| `POST /v1/items/{itemId}/uploads` | JWT | re-sign or add a back photo |
| `GET /v1/items?since=&cursor=` | JWT | full or delta sync |
| `GET /v1/items/{itemId}` | JWT | one item |
| `PATCH /v1/items/{itemId}` | JWT | correct tags, swap sides, archive |
| `POST /v1/items/{itemId}/retry` | JWT | re-run a failed step |
| `DELETE /v1/items/{itemId}` | JWT | delete item and images |
| `POST /v1/outfits`, `DELETE /v1/outfits/{outfitId}`, `GET /v1/outfits` | JWT | saved outfits |
| `POST /v1/wear`, `GET /v1/wear?from=&to=` | JWT | wear log |
| `POST /v1/export`, `GET /v1/export/{exportId}` | JWT | data export |
| `DELETE /v1/account` | JWT, recent sign-in | delete everything |
| `GET /v1/admin/config`, `PUT /v1/admin/config` | JWT, `admin` group | switches and caps |

### 10.3 Terraform modules (prefix `wardrobe-prod`)

| Module | Main resources |
|---|---|
| `infra/bootstrap` | deploy role (GitHub OIDC), boundary for `wardrobe-prod-*` |
| `modules/data` | `wardrobe-prod-data` table, `gsi1` |
| `modules/storage` | web and media buckets, lifecycle (`export/` 1 day, unfinished uploads 1 day), CORS for the upload POST only |
| `modules/auth` | `wardrobe-prod-users` pool, `wardrobe-prod-web` client, `admin` group, SES sender |
| `modules/signup` | `wardrobe-prod-signup` |
| `modules/api` | `wardrobe-prod-api` Lambda, `wardrobe-prod-http` API, JWT authorizer, throttles |
| `modules/pipeline` | `wardrobe-prod-cut` (container, ECR), `wardrobe-prod-tag`, `-cut-queue`, `-tag-queue`, both DLQs, S3 notification |
| `modules/account` | `wardrobe-prod-account` (export and purge) |
| `modules/frontend` | distribution, OAC, three behaviours, public key and key group, headers, SPA rewrite |
| `modules/monitoring` | `wardrobe-prod-alarms`, Lambda errors, DLQ depth, queue age, API 5xx, budget, anomaly monitor |

Region eu-north-1, state key `wardrobe/prod/terraform.tfstate`.

### 10.4 Build order

1. Spike: cut-out model (2.3), then a tagging accuracy check on about 100 labelled garments (Haiku 5.5; try 512, 768 and 1024 px).
2. Skeleton: bootstrap, data, storage, frontend, auth, API same-origin, CI and deploy.
3. Pipeline and upload queue; test on a real iPhone.
4. Outfit engine and offline.
5. Export, deletion, limits, budget. Open sign-up only after this.

---

## 11. Decisions for the owner

1. **Cut-out place.** Server-side (recommended: reliable, about $0.26 per 300 garments) or on the phone (free and more private, but slow and fragile on iOS).
2. **Model licence risk.** Accept BiRefNet_lite on the author's MIT statement, despite the dataset-terms question; or ask the DIS5K authors or a lawyer first; or pay for a commercial model licence.
3. **Model data route.** EU profile (recommended, photos processed in EU regions) or global profile (about 10% cheaper).
4. **Originals.** Keep (re-processing possible) or delete after 30 days.
5. **Weather.** Manual choice first (recommended), or choose and pay for a weather source and ask for location.
6. **Limits and launch.** Confirm the caps in section 8, the monthly budget figure, and whether sign-up is open or invite-only at launch.
7. **AWS account.** Same account as the existing app (shared email, Lambda and Bedrock quotas) or a separate one (recommended).
8. **Domain and email.** A custom domain plus SES is needed before real open sign-up.

## 12. Not verified

- Cut-out speed, memory and quality on Lambda; any in-browser timing on a real phone.
- Bedrock EU prices for Haiku 5.5 and Nova 2 Lite from an AWS page; S3 prices; Stockholm rates in general.
- The account's Bedrock and Lambda quotas (would need AWS access).
- DIS5K terms PDF; licence of the IS-Net and U²-Net weights.
- Current iOS behaviour for HEIC picking and storage eviction (test on a device).
- Tagging accuracy of any model on garments.
