//! Commands the UI calls through `invoke` (src/platform/index.ts is the only caller).

use std::path::PathBuf;

use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::engine::{log_dir, Engine, EngineInfo};

const AUDIO_EXTENSIONS: &[&str] = &["mp3", "m4a", "flac", "wav", "aif", "aiff", "ogg"];

/// Port, token and log folder of the running engine; waits for its readiness handshake.
#[tauri::command]
pub async fn get_engine_info(app: AppHandle, engine: State<'_, Engine>) -> Result<EngineInfo, String> {
    let engine = engine.inner().clone();
    let logs = log_dir(&app);
    tauri::async_runtime::spawn_blocking(move || engine.wait_ready(&logs)).await.map_err(|e| e.to_string())?
}

/// Stops the engine (and its job processes) and starts a fresh one on the same port and token.
#[tauri::command]
pub async fn restart_engine(app: AppHandle, engine: State<'_, Engine>) -> Result<(), String> {
    let engine = engine.inner().clone();
    let logs = log_dir(&app);
    tauri::async_runtime::spawn_blocking(move || {
        engine.restart(&app);
        engine.wait_ready(&logs).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Native multi-select file dialog, audio types only. Returns absolute paths (empty if cancelled).
#[tauri::command]
pub async fn pick_files(app: AppHandle) -> Result<Vec<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().add_filter("Audio", AUDIO_EXTENSIONS).blocking_pick_files()
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(picked
        .unwrap_or_default()
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect())
}

#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().blocking_pick_folder())
        .await
        .map_err(|e| e.to_string())?;
    Ok(picked.and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned()))
}

/// Selects the file in Finder / Explorer / the Linux file manager.
#[tauri::command]
pub fn reveal_in_file_manager(app: AppHandle, path: String) -> Result<(), String> {
    app.opener().reveal_item_in_dir(PathBuf::from(path)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_logs_folder(app: AppHandle) -> Result<(), String> {
    let dir = log_dir(&app);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Lets the webview load these files through the asset protocol (stem previews, the original).
/// Scoped per file instead of opening the whole disk to the webview.
#[tauri::command]
pub fn allow_preview(app: AppHandle, paths: Vec<String>) -> Result<(), String> {
    let scope = app.asset_protocol_scope();
    for p in paths {
        let path = PathBuf::from(&p);
        if !path.is_absolute() {
            return Err(format!("Not an absolute path: {p}"));
        }
        scope.allow_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}
