// Without this a console window opens beside the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod files;
mod history;
mod library;
mod marks;
mod scan;
mod trash;
mod update;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(commands::Current::default())
        .manage(scan::Stop::default())
        .invoke_handler(tauri::generate_handler![
            commands::reopen_library,
            commands::choose_library,
            commands::create_library,
            commands::refresh,
            commands::choose_files,
            commands::add_files,
            commands::create_folder,
            commands::rename,
            commands::move_to,
            commands::arrange,
            commands::mark_files,
            commands::save_tag,
            commands::delete_tag,
            commands::delete,
            commands::restore,
            commands::delete_forever,
            commands::file_away,
            commands::undo,
            commands::join_actions,
            commands::set_dated,
            commands::create_file,
            commands::replace_file,
            commands::find_scanners,
            commands::scan,
            commands::stop_scan,
            commands::end_page,
            commands::show_scan_report,
            commands::clear_scans,
            commands::open_outside,
            commands::show_in_folder,
            update::find_update,
            update::install_update,
            update::show_release,
        ])
        .setup(|_app| {
            update::clear_old();
            // The top bar carries the window buttons on Windows; Linux keeps the desktop's own frame.
            #[cfg(windows)]
            {
                use tauri::Manager;
                if let Some(window) = _app.get_webview_window("main") {
                    window.set_decorations(false)?;
                    window.set_shadow(true)?;
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Umbra could not start");
}
