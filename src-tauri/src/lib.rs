//! Auxiox Split desktop shell: a Tauri v2 window around the React UI, plus the engine sidecar.

mod commands;
mod drag;
mod engine;

use engine::Engine;
use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        // Updates: the endpoint is set per build (scripts/build-macos.sh); restart goes through
        // the exit path below, so the engine is stopped before the new version starts.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(Engine::default())
        .setup(|app| {
            // Start the engine as soon as the shell is up; the UI waits on get_engine_info.
            let handle = app.handle().clone();
            app.state::<Engine>().start(&handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_engine_info,
            commands::restart_engine,
            commands::pick_files,
            commands::pick_folder,
            commands::reveal_in_file_manager,
            commands::open_logs_folder,
            commands::allow_preview,
            drag::start_drag,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Auxiox Split");

    app.run(|handle, event| {
        // Quitting, or the last window closing, must never leave an engine behind.
        if let RunEvent::Exit | RunEvent::ExitRequested { .. } = event {
            handle.state::<Engine>().stop();
        }
    });
}
