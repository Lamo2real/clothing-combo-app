// No console window next to the app on Windows (release builds only).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Wardrobe desktop: one window that shows the deployed web app (docs/CONTRACTS.md section 8).
//! It bundles no web pages, and the page gets no access to anything on the computer (capabilities/main.json).

mod update;

use tauri::{Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

/// The deployed app, baked in by build.rs from `WARDROBE_APP_URL`.
const APP_URL: &str = env!("WARDROBE_APP_URL_RESOLVED");

/// Runs before the page's own scripts on every load: marks the desktop app and sends other sites outward.
const INIT_SCRIPT: &str = include_str!("init.js");

const TITLE: &str = "Wardrobe";

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        // Saves size, position and maximised state on close and restores them on the next start.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(update::Downloaded::default())
        .setup(|app| {
            let app_url = Url::parse(APP_URL)?;
            let home = app_url.clone();
            let handle = app.handle().clone();
            let version = app.package_info().version.to_string();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(app_url))
                .title(TITLE)
                .inner_size(1200.0, 820.0)
                .min_inner_size(380.0, 600.0)
                .center()
                .user_agent(&user_agent(&version))
                // Photos dropped on the window go to the page, not to Tauri.
                .disable_drag_drop_handler()
                .initialization_script(INIT_SCRIPT)
                .on_navigation(move |url| {
                    if stays_inside(&home, url) {
                        return true;
                    }
                    if opens_outside(url) {
                        if let Err(err) = handle.opener().open_url(url.as_str(), None::<&str>) {
                            eprintln!("could not open the link in the system browser: {err}");
                        }
                    }
                    false
                })
                .build()?;
            update::start(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Wardrobe could not start");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            update::install(app.state::<update::Downloaded>().inner());
        }
    });
}

/// Pages of the app itself, plus the blank and in-memory pages the web view uses.
fn stays_inside(home: &Url, url: &Url) -> bool {
    url.origin() == home.origin() || matches!(url.scheme(), "about" | "blob")
}

/// Links that belong in the system browser or mail app. Anything else (file:, other schemes) is dropped.
fn opens_outside(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

/// The web app never offers itself for download when the user agent contains `WardrobeDesktop`. Web views cannot
/// append to the default, so this is a full user agent in the usual shape for the platform's engine.
fn user_agent(version: &str) -> String {
    let base = if cfg!(target_os = "windows") {
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 \
         Safari/537.36 Edg/130.0.0.0"
    } else {
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)"
    };
    format!("{base} WardrobeDesktop/{version}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn only_the_apps_own_pages_stay_inside() {
        let home = url("https://app.example.test/");
        assert!(stays_inside(&home, &url("https://app.example.test/wardrobe?x=1")));
        assert!(stays_inside(&home, &url("about:blank")));
        assert!(!stays_inside(&home, &url("http://app.example.test/")));
        assert!(!stays_inside(&home, &url("https://app.example.test.evil.test/")));
        assert!(!stays_inside(&home, &url("https://other.example.test/")));
        assert!(!stays_inside(&home, &url("data:text/html,hi")));
    }

    #[test]
    fn only_web_and_mail_links_open_outside() {
        assert!(opens_outside(&url("https://example.com/")));
        assert!(opens_outside(&url("mailto:a@example.com")));
        assert!(!opens_outside(&url("file:///etc/hosts")));
        assert!(!opens_outside(&url("ms-settings:privacy")));
    }

    #[test]
    fn the_page_is_told_it_is_the_desktop_app() {
        assert!(user_agent("1.2.0").ends_with(" WardrobeDesktop/1.2.0"));
        assert!(INIT_SCRIPT.contains("window.__WARDROBE_DESKTOP__ = true"));
    }
}
