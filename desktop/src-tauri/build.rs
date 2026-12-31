//! Bakes the address of the deployed web app into the program.
//!
//! `WARDROBE_APP_URL` is read at build time. A release build without it fails, so an app that points nowhere is never
//! shipped. Debug builds fall back to the local dev server.

use std::env;

const DEV_URL: &str = "http://localhost:5173/";

fn main() {
    println!("cargo:rerun-if-env-changed=WARDROBE_APP_URL");
    let release = env::var("PROFILE").is_ok_and(|p| p == "release");
    let raw = env::var("WARDROBE_APP_URL").unwrap_or_default();
    let raw = raw.trim();
    let app_url = if raw.is_empty() {
        assert!(!release, "WARDROBE_APP_URL is not set: set it to the address of the deployed app");
        DEV_URL.to_owned()
    } else {
        origin(raw)
    };
    println!("cargo:rustc-env=WARDROBE_APP_URL_RESOLVED={app_url}");
    tauri_build::build();
}

/// https anywhere, plain http only for this machine. Only the origin matters: the app is served from the root.
fn origin(raw: &str) -> String {
    let url = url::Url::parse(raw)
        .unwrap_or_else(|e| panic!("WARDROBE_APP_URL {raw:?} is not an address: {e}"));
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    match url.scheme() {
        "https" => {}
        "http" if local => {}
        other => panic!("WARDROBE_APP_URL must use https, got {other}://"),
    }
    assert!(url.host_str().is_some_and(|h| !h.is_empty()), "WARDROBE_APP_URL has no host");
    url.origin().ascii_serialization() + "/"
}
