use tauri::Manager;

#[tauri::command]
fn sync_voidcat_widget(state: String, _timer_started_at: Option<f64>) -> Result<(), String> {
    let _ = state;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            #[cfg(target_os = "linux")]
            {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.with_webview(|webview| {
                        use webkit2gtk::glib::object::Cast;
                        use webkit2gtk::{
                            PermissionRequestExt, SettingsExt, UserMediaPermissionRequest,
                            UserMediaPermissionRequestExt, WebViewExt,
                        };
                        let inner = webview.inner();
                        if let Some(settings) = inner.settings() {
                            settings.set_enable_media_stream(true);
                            settings.set_enable_webrtc(true);
                            settings.set_enable_mediasource(true);
                        }
                        inner.connect_permission_request(|_, request| {
                            if let Some(media_req) =
                                request.downcast_ref::<UserMediaPermissionRequest>()
                            {
                                if media_req.is_for_audio_device()
                                    && !media_req.is_for_video_device()
                                {
                                    request.allow();
                                    return true;
                                }
                            }
                            false
                        });
                    });
                }
            }
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![sync_voidcat_widget])
        .run(tauri::generate_context!())
        .expect("error while running VoidCat");
}
