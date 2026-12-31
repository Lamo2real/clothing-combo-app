//! Self-update, and only when the build was given an update key: the workflow then adds `plugins.updater` to the
//! configuration. Without it nothing here runs and nothing is asked of the network.
//!
//! A newer version is downloaded quietly and installed when the app is closed. The signature is checked against the
//! public key built into the app.

use std::sync::Mutex;

use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct Downloaded(Mutex<Option<(Update, Vec<u8>)>>);

pub fn start(app: &AppHandle) -> tauri::Result<()> {
    if !app.config().plugins.0.contains_key("updater") {
        return Ok(());
    }
    app.plugin(tauri_plugin_updater::Builder::new().build())?;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = fetch(&app).await {
            eprintln!("update check failed: {err}");
        }
    });
    Ok(())
}

async fn fetch(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    let bytes = update.download(|_, _| {}, || {}).await?;
    if let Ok(mut slot) = app.state::<Downloaded>().0.lock() {
        *slot = Some((update, bytes));
    }
    Ok(())
}

pub fn install(downloaded: &Downloaded) {
    let ready = downloaded.0.lock().ok().and_then(|mut slot| slot.take());
    if let Some((update, bytes)) = ready {
        if let Err(err) = update.install(bytes) {
            eprintln!("update could not be installed: {err}");
        }
    }
}
