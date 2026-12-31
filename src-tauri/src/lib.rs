use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};
#[cfg(not(mobile))]
use tauri::menu::{Menu, MenuItem};
#[cfg(not(mobile))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

const NATIVE_MIC_CHUNK_SAMPLES: usize = 1280; // 80ms @ 16 kHz = 2,560 bytes raw Int16 LE PCM

struct NativeMicState {
    stop_flag: Mutex<Option<Arc<AtomicBool>>>,
}

#[cfg(not(mobile))]
#[derive(Default)]
struct TrayCloseGuard {
    tray_ready: AtomicBool,
    allow_exit: AtomicBool,
}

impl Default for NativeMicState {
    fn default() -> Self {
        Self {
            stop_flag: Mutex::new(None),
        }
    }
}

struct LinearResampler {
    ratio: f64,
    pos: f64,
    prev_raw: f32,
    prev_filt: f32,
    out: Vec<u8>,
}

impl LinearResampler {
    fn new(src_rate: u32, dst_rate: u32) -> Self {
        Self {
            ratio: (src_rate.max(1) as f64) / (dst_rate.max(1) as f64),
            pos: 0.0,
            prev_raw: 0.0,
            prev_filt: 0.0,
            out: Vec::with_capacity(NATIVE_MIC_CHUNK_SAMPLES * 2),
        }
    }

    fn push_mono(&mut self, samples: &[f32], filt: &mut Vec<f32>, emit: &mut impl FnMut(Vec<u8>)) {
        if samples.is_empty() {
            return;
        }
        let n = samples.len();
        // Match the web AudioWorklet 3-tap anti-aliasing box filter when downsampling >= 2x
        filt.clear();
        if self.ratio >= 2.0 {
            filt.reserve(n);
            for j in 0..n {
                let a = if j > 0 { samples[j - 1] } else { self.prev_raw };
                let b = samples[j];
                let d = if j + 1 < n { samples[j + 1] } else { b };
                filt.push((a + b + d) / 3.0);
            }
        } else {
            filt.extend_from_slice(samples);
        }
        let nf = n as f64;
        while self.pos < nf {
            let idx = self.pos.floor() as isize;
            let frac = (self.pos - idx as f64) as f32;
            let a = if idx <= 0 {
                self.prev_filt
            } else {
                filt[(idx - 1) as usize]
            };
            let b = filt[(idx.max(0) as usize).min(n - 1)];
            let val = (a + (b - a) * frac).clamp(-1.0, 1.0);
            let s16 = (val * 32767.0).round() as i16;
            self.out.extend_from_slice(&s16.to_le_bytes());
            if self.out.len() >= NATIVE_MIC_CHUNK_SAMPLES * 2 {
                let mut chunk = Vec::with_capacity(NATIVE_MIC_CHUNK_SAMPLES * 2);
                std::mem::swap(&mut chunk, &mut self.out);
                emit(chunk);
            }
            self.pos += self.ratio;
        }
        self.pos -= nf;
        self.prev_raw = samples[n - 1];
        self.prev_filt = filt[n - 1];
    }
}

fn push_interleaved_to_mono<T: cpal::Sample>(
    data: &[T],
    channels: usize,
    to_f32: impl Fn(T) -> f32,
    mono: &mut Vec<f32>,
) {
    mono.clear();
    let ch = channels.max(1);
    for frame in data.chunks(ch) {
        let mut sum = 0.0f32;
        for &s in frame {
            sum += to_f32(s);
        }
        mono.push(sum / (frame.len().max(1) as f32));
    }
}

#[derive(Clone, Debug)]
struct ScheduledDesktopNotif {
    tag: String,
    trigger_at_ms: i64,
    title: String,
    body: String,
    silent: bool,
}

#[derive(Clone, Default)]
struct DesktopNotifScheduler {
    inner: Arc<(Mutex<HashMap<String, ScheduledDesktopNotif>>, Condvar)>,
    started: Arc<AtomicBool>,
}

#[derive(Serialize)]
struct DesktopNotifStatus {
    supported: bool,
    ok: bool,
    backend: &'static str,
    error: Option<String>,
}

#[derive(Clone, Serialize)]
struct DesktopNotifFiredPayload {
    tag: String,
    title: String,
    body: String,
    ok: bool,
    error: Option<String>,
}

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn send_native_desktop_notification(
    title: &str,
    body: &str,
    silent: bool,
) -> Result<(), String> {
    let mut n = notify_rust::Notification::new();
    n.summary(title).body(body);

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        n.appname("VoidCat").auto_icon();
        if silent {
            n.hint(notify_rust::Hint::SuppressSound(true));
        }
        return n
            .show()
            .map(|_| ())
            .map_err(|e| format!("DBUS_NOTIFY_FAILED: {e}"));
    }

    #[cfg(target_os = "macos")]
    {
        let _ = silent;
        let _ = notify_rust::set_application(if tauri::is_dev() {
            "com.apple.Terminal"
        } else {
            "app.voidcat.desktop"
        });
        return n
            .show()
            .map(|_| ())
            .map_err(|e| format!("MACOS_NOTIFY_FAILED: {e}"));
    }

    #[cfg(target_os = "windows")]
    {
        let _ = silent;
        n.appname("VoidCat");
        if let Ok(exe) = tauri::utils::platform::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                let curr_dir = exe_dir.display().to_string();
                let sep = std::path::MAIN_SEPARATOR;
                if !(curr_dir.ends_with(&format!("{sep}target{sep}debug"))
                    || curr_dir.ends_with(&format!("{sep}target{sep}release")))
                {
                    n.app_id("app.voidcat.desktop");
                }
            }
        }
        return n
            .show()
            .map(|_| ())
            .map_err(|e| format!("WINDOWS_NOTIFY_FAILED: {e}"));
    }

    #[cfg(not(any(unix, target_os = "windows", target_os = "macos")))]
    {
        let _ = silent;
        Err("UNSUPPORTED_DESKTOP_PLATFORM".to_string())
    }
}

fn ensure_scheduler_thread(scheduler: &DesktopNotifScheduler, app: &AppHandle) {
    if scheduler
        .started
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    let shared = Arc::clone(&scheduler.inner);
    let app_handle = app.clone();
    std::thread::Builder::new()
        .name("voidcat-notif-scheduler".into())
        .spawn(move || {
            let (lock, cvar) = &*shared;
            loop {
                let mut due: Vec<ScheduledDesktopNotif> = Vec::new();
                {
                    let mut map = match lock.lock() {
                        Ok(g) => g,
                        Err(e) => e.into_inner(),
                    };
                    loop {
                        let now = now_epoch_ms();
                        let mut next_due_ms: Option<i64> = None;
                        let mut due_keys: Vec<String> = Vec::new();
                        for (k, entry) in map.iter() {
                            if entry.trigger_at_ms <= now {
                                due_keys.push(k.clone());
                            } else {
                                next_due_ms = Some(match next_due_ms {
                                    Some(prev) => prev.min(entry.trigger_at_ms),
                                    None => entry.trigger_at_ms,
                                });
                            }
                        }
                        if !due_keys.is_empty() {
                            for k in due_keys {
                                if let Some(entry) = map.remove(&k) {
                                    due.push(entry);
                                }
                            }
                            break;
                        }
                        let wait_dur = match next_due_ms {
                            Some(t) => {
                                let diff = (t - now).max(250).min(30_000) as u64;
                                Duration::from_millis(diff)
                            }
                            None => Duration::from_secs(30),
                        };
                        let res = match cvar.wait_timeout(map, wait_dur) {
                            Ok((g, _)) => g,
                            Err(e) => e.into_inner().0,
                        };
                        map = res;
                    }
                }
                for entry in due {
                    let res = send_native_desktop_notification(
                        &entry.title,
                        &entry.body,
                        entry.silent,
                    );
                    let (ok, error) = match res {
                        Ok(()) => (true, None),
                        Err(err) => (false, Some(err)),
                    };
                    let _ = app_handle.emit(
                        "voidcat-desktop-notif-fired",
                        DesktopNotifFiredPayload {
                            tag: entry.tag,
                            title: entry.title,
                            body: entry.body,
                            ok,
                            error,
                        },
                    );
                }
            }
        })
        .ok();
}

#[tauri::command]
fn check_desktop_notification_status() -> DesktopNotifStatus {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        return match notify_rust::get_capabilities() {
            Ok(_) => DesktopNotifStatus {
                supported: true,
                ok: true,
                backend: "xdg_dbus",
                error: None,
            },
            Err(e) => DesktopNotifStatus {
                supported: true,
                ok: false,
                backend: "xdg_dbus",
                error: Some(format!("DBUS_UNAVAILABLE: {e}")),
            },
        };
    }
    #[cfg(target_os = "macos")]
    {
        DesktopNotifStatus {
            supported: true,
            ok: true,
            backend: "macos",
            error: None,
        }
    }
    #[cfg(target_os = "windows")]
    {
        DesktopNotifStatus {
            supported: true,
            ok: true,
            backend: "windows",
            error: None,
        }
    }
    #[cfg(not(any(unix, target_os = "windows", target_os = "macos")))]
    {
        DesktopNotifStatus {
            supported: false,
            ok: false,
            backend: "unsupported",
            error: Some("UNSUPPORTED_DESKTOP_PLATFORM".to_string()),
        }
    }
}

#[tauri::command]
fn show_desktop_notification(
    title: String,
    body: String,
    silent: Option<bool>,
) -> Result<(), String> {
    send_native_desktop_notification(&title, &body, silent.unwrap_or(false))
}

#[tauri::command]
fn schedule_desktop_notification(
    app: AppHandle,
    scheduler: State<'_, DesktopNotifScheduler>,
    tag: String,
    trigger_at_ms: f64,
    title: String,
    body: String,
    silent: Option<bool>,
) -> Result<(), String> {
    if !trigger_at_ms.is_finite() {
        return Err("INVALID_TRIGGER_TIME".to_string());
    }
    ensure_scheduler_thread(&scheduler, &app);
    let (lock, cvar) = &*scheduler.inner;
    let mut map = lock.lock().map_err(|_| "SCHEDULER_LOCK_POISONED".to_string())?;
    map.insert(
        tag.clone(),
        ScheduledDesktopNotif {
            tag,
            trigger_at_ms: trigger_at_ms as i64,
            title,
            body,
            silent: silent.unwrap_or(false),
        },
    );
    cvar.notify_all();
    Ok(())
}

#[tauri::command]
fn cancel_desktop_notification(
    scheduler: State<'_, DesktopNotifScheduler>,
    tag: String,
) -> Result<(), String> {
    let (lock, cvar) = &*scheduler.inner;
    let mut map = lock.lock().map_err(|_| "SCHEDULER_LOCK_POISONED".to_string())?;
    map.remove(&tag);
    cvar.notify_all();
    Ok(())
}

#[tauri::command]
fn sync_voidcat_widget(state: String, _timer_started_at: Option<f64>) -> Result<(), String> {
    let _ = state;
    Ok(())
}

#[tauri::command]
fn stop_native_mic(mic_state: State<'_, NativeMicState>) -> Result<(), String> {
    if let Ok(mut guard) = mic_state.stop_flag.lock() {
        if let Some(flag) = guard.take() {
            flag.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}

/// Captures microphone audio natively via cpal (ALSA/PipeWire on Linux, WASAPI on Windows,
/// CoreAudio on macOS), completely bypassing broken AppImage GStreamer bundles and WebView quirks.
/// Streams anti-aliased 16 kHz mono Int16 LE PCM chunks over a raw binary Tauri Channel
/// (eliminating 25 Hz JSON float serialization overhead on WebKitGTK).
#[tauri::command]
fn start_native_mic(
    app: AppHandle,
    mic_state: State<'_, NativeMicState>,
    on_audio: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    // Stop any previous capture thread cleanly first
    if let Ok(mut guard) = mic_state.stop_flag.lock() {
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::Relaxed);
        }
    }

    let stop = Arc::new(AtomicBool::new(false));
    let stop_worker = Arc::clone(&stop);
    let stop_timeout = Arc::clone(&stop);
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();

    if let Ok(mut guard) = mic_state.stop_flag.lock() {
        *guard = Some(stop);
    }

    std::thread::spawn(move || {
        let host = cpal::default_host();
        let Some(device) = host.default_input_device() else {
            let _ = ready_tx.send(Err("NO_MICROPHONE_FOUND".to_string()));
            return;
        };
        let config = match device.default_input_config() {
            Ok(c) => c,
            Err(e) => {
                let _ = ready_tx.send(Err(format!("MIC_OPEN_FAILED: {e}")));
                return;
            }
        };
        let sample_rate = config.sample_rate().0;
        let channels = config.channels() as usize;
        let sample_format = config.sample_format();
        let stream_config: cpal::StreamConfig = config.into();

        let err_app = app.clone();
        let err_flag = Arc::clone(&stop_worker);
        let err_fn = move |err: cpal::StreamError| {
            if !err_flag.load(Ordering::Relaxed) {
                let _ = err_app.emit("voidcat-native-mic-error", err.to_string());
            }
        };

        let run_flag = Arc::clone(&stop_worker);

        let stream_result = match sample_format {
            cpal::SampleFormat::F32 => {
                let mut resampler = LinearResampler::new(sample_rate, 16_000);
                let mut mono = Vec::with_capacity(1024);
                let mut filt = Vec::with_capacity(1024);
                let audio_ch = on_audio.clone();
                device.build_input_stream(
                    &stream_config,
                    move |data: &[f32], _| {
                        if run_flag.load(Ordering::Relaxed) {
                            return;
                        }
                        push_interleaved_to_mono(data, channels, |s| s, &mut mono);
                        resampler.push_mono(&mono, &mut filt, &mut |chunk| {
                            let _ = audio_ch.send(InvokeResponseBody::Raw(chunk));
                        });
                    },
                    err_fn,
                    None,
                )
            }
            cpal::SampleFormat::I16 => {
                let mut resampler = LinearResampler::new(sample_rate, 16_000);
                let mut mono = Vec::with_capacity(1024);
                let mut filt = Vec::with_capacity(1024);
                let audio_ch = on_audio.clone();
                device.build_input_stream(
                    &stream_config,
                    move |data: &[i16], _| {
                        if run_flag.load(Ordering::Relaxed) {
                            return;
                        }
                        push_interleaved_to_mono(
                            data,
                            channels,
                            |s| (s as f32) / 32768.0,
                            &mut mono,
                        );
                        resampler.push_mono(&mono, &mut filt, &mut |chunk| {
                            let _ = audio_ch.send(InvokeResponseBody::Raw(chunk));
                        });
                    },
                    err_fn,
                    None,
                )
            }
            cpal::SampleFormat::U16 => {
                let mut resampler = LinearResampler::new(sample_rate, 16_000);
                let mut mono = Vec::with_capacity(1024);
                let mut filt = Vec::with_capacity(1024);
                let audio_ch = on_audio.clone();
                device.build_input_stream(
                    &stream_config,
                    move |data: &[u16], _| {
                        if run_flag.load(Ordering::Relaxed) {
                            return;
                        }
                        push_interleaved_to_mono(
                            data,
                            channels,
                            |s| ((s as f32) - 32768.0) / 32768.0,
                            &mut mono,
                        );
                        resampler.push_mono(&mono, &mut filt, &mut |chunk| {
                            let _ = audio_ch.send(InvokeResponseBody::Raw(chunk));
                        });
                    },
                    err_fn,
                    None,
                )
            }
            other => {
                let _ = ready_tx.send(Err(format!("MIC_FORMAT_UNSUPPORTED: {other:?}")));
                return;
            }
        };

        let stream = match stream_result {
            Ok(s) => s,
            Err(e) => {
                let _ = ready_tx.send(Err(format!("MIC_OPEN_FAILED: {e}")));
                return;
            }
        };
        if let Err(e) = stream.play() {
            let _ = ready_tx.send(Err(format!("MIC_START_FAILED: {e}")));
            return;
        }
        let _ = ready_tx.send(Ok(()));

        while !stop_worker.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(40));
        }
        drop(stream);
    });

    match ready_rx.recv_timeout(Duration::from_secs(4)) {
        Ok(res) => res,
        Err(_) => {
            stop_timeout.store(true, Ordering::Relaxed);
            Err("MIC_OPEN_TIMEOUT".to_string())
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(NativeMicState::default())
        .manage(DesktopNotifScheduler::default())
        .manage(TrayCloseGuard::default())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .on_window_event(|window, event| {
            #[cfg(not(mobile))]
            if let WindowEvent::CloseRequested { api, .. } = event {
                let guard = window.app_handle().state::<TrayCloseGuard>();
                if guard.tray_ready.load(Ordering::Relaxed)
                    && !guard.allow_exit.load(Ordering::Relaxed)
                {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .setup(|app| {
            #[cfg(not(mobile))]
            {
                let open_item = MenuItem::with_id(app, "open_voidcat", "Open VoidCat", true, None::<&str>);
                let quit_item = MenuItem::with_id(app, "quit_voidcat", "Quit VoidCat", true, None::<&str>);
                if let (Ok(open_i), Ok(quit_i)) = (open_item, quit_item) {
                    if let Ok(menu) = Menu::with_items(app, &[&open_i, &quit_i]) {
                        let mut builder = TrayIconBuilder::new()
                            .menu(&menu)
                            .tooltip("VoidCat")
                            .on_menu_event(|app_h, ev| {
                                if ev.id.as_ref() == "open_voidcat" {
                                    if let Some(w) = app_h.get_webview_window("main") {
                                        let _ = w.show();
                                        let _ = w.unminimize();
                                        let _ = w.set_focus();
                                    }
                                } else if ev.id.as_ref() == "quit_voidcat" {
                                    let g = app_h.state::<TrayCloseGuard>();
                                    g.allow_exit.store(true, Ordering::Relaxed);
                                    app_h.exit(0);
                                }
                            })
                            .on_tray_icon_event(|tray, event| {
                                if let TrayIconEvent::Click {
                                    button: MouseButton::Left,
                                    button_state: MouseButtonState::Up,
                                    ..
                                } = event
                                {
                                    let app_h = tray.app_handle();
                                    if let Some(w) = app_h.get_webview_window("main") {
                                        let _ = w.show();
                                        let _ = w.unminimize();
                                        let _ = w.set_focus();
                                    }
                                }
                            });
                        if let Some(icon) = app.default_window_icon().cloned() {
                            builder = builder.icon(icon);
                        }
                        if builder.build(app).is_ok() {
                            app.state::<TrayCloseGuard>()
                                .tray_ready
                                .store(true, Ordering::Relaxed);
                        }
                    }
                }
            }
            #[cfg(target_os = "linux")]
            {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.with_webview(|webview| {
                        use webkit2gtk::glib::object::Cast;
                        use webkit2gtk::{
                            PermissionRequestExt, SecurityManagerExt, SettingsExt,
                            UserMediaPermissionRequest, UserMediaPermissionRequestExt,
                            WebContextExt, WebViewExt,
                        };
                        let inner = webview.inner();
                        if let Some(ctx) = inner.context() {
                            if let Some(sm) = ctx.security_manager() {
                                sm.register_uri_scheme_as_secure("tauri");
                            }
                        }
                        if let Some(settings) = inner.settings() {
                            settings.set_enable_media_stream(true);
                            settings.set_enable_webrtc(true);
                            settings.set_enable_mediasource(true);
                        }
                        inner.connect_permission_request(|wv, request| {
                            if let Some(media_req) =
                                request.downcast_ref::<UserMediaPermissionRequest>()
                            {
                                let uri = wv.uri().map(|u| u.to_string()).unwrap_or_default();
                                let trusted_origin = uri.starts_with("tauri://localhost")
                                    || uri.starts_with("https://tauri.localhost")
                                    || uri.starts_with("http://tauri.localhost")
                                    || uri.starts_with("http://localhost:")
                                    || uri.starts_with("http://127.0.0.1:");
                                if trusted_origin
                                    && media_req.is_for_audio_device()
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
        .invoke_handler(tauri::generate_handler![
            sync_voidcat_widget,
            start_native_mic,
            stop_native_mic,
            check_desktop_notification_status,
            show_desktop_notification,
            schedule_desktop_notification,
            cancel_desktop_notification
        ])
        .run(tauri::generate_context!())
        .expect("error while running VoidCat");
}
