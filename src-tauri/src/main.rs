// Without this a console window opens beside the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .setup(|_app| {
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
