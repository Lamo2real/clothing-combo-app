# Wardrobe desktop

A thin Tauri v2 window for Mac and Windows that shows the deployed web app. It bundles no web pages: what the site
ships, the app shows. Built and published only by `.github/workflows/desktop.yml` (docs/DEPLOYMENT.md, section 9).

- The address is baked in at build time (`WARDROBE_APP_URL`). A release build without it fails.
- Size and place are remembered. Other sites open in the system browser. The page gets no native access.
- Local run (needs Rust): `npm ci && npm run dev`, with the web app on `http://localhost:5173`.
- Icons are committed. `npm run icons` (Mac only) makes them again from `web/public/icons/icon-512.png`.
- `src-tauri/Cargo.lock` pins every crate. The workflow lets Cargo drop unused entries but refuses any new one
  (`scripts/check-cargo-lock.py`).

The installers are not signed with an Apple or Microsoft certificate, so the first open asks once more.
