# CLAUDE.md

Read this first, then [docs/CONTRACTS.md](docs/CONTRACTS.md). If code and contract disagree, the contract wins, and it
changes in the same commit as the code.

## What the owner asked for

- Opens on today's outfit, already chosen. Next gives another, Back returns, as often as wanted.
- Combinations are calculated, never random: modern old money for men. Straight or slightly relaxed fits, nothing tight,
  wider straight trousers, polos, suits, casual suits; brown, beige, navy, blue, grey. No clashes such as yellow with red.
- Clothes are photographed once, front and back, possibly thousands of photos. Everything can be added: clothes,
  shoes, accessories.
- A realistic mannequin wears the clothes and can be turned all the way round.
- The look: inspired by the light and mood of GTA VI, with a fashion house's restraint. Never copy either one's logos,
  fonts, artwork or names. Pleasant animations on the main buttons. Since 2026-12-31, for the interface: it looked "way
  too AI"; it should feel like an app from a large social or music company, with Spotify and Instagram as references for
  UI and UX ([docs/design.md](docs/design.md)).
- **Speed matters most.** Serverless where possible. Same AWS account and same way of working as the owner's other apps.

## Rules

1. Public repository: no account ids, emails, names, secrets, real garment photos or names of the owner's other projects.
2. The AWS account is shared. Touch only `wardrobe-prod-*`. Deploys run only in GitHub Actions on `main`.
3. Never replace or destroy the table, the user pool or the media bucket.
4. Never push to `main`, merge red, or weaken a test to get green.
5. Next and Back never wait for the network or for 3D. Entry JavaScript stays under 90 kB gzipped; idle draws no frames.
6. Garment colours on the mannequin must look like the garment.
7. New assets, fonts and models need a licence that allows commercial use and the owner's approval.

## Checks

```bash
cd web && npx tsc -p tsconfig.json && npx eslint . && npx vitest run
cd web && npx playwright test                      # mock mode; PW_CHROMIUM_PATH / PW_WEBKIT_PATH point to installed browsers
cd api && uv run --frozen ruff check . && uv run --frozen mypy && uv run --frozen pytest -q
cd api/cut && uv run --frozen ruff check . && uv run --frozen mypy && uv run --frozen pytest -q
terraform fmt -check -recursive infra && for t in scripts/test-*.sh; do bash "$t"; done
```

## Not proven yet

Nothing has run on real AWS, a real phone or real garment photos until this section says so.
