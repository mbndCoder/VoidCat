use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use tauri::{AppHandle, Emitter, Manager, State};

struct NativeMicState {
    stop_flag: Mutex<Option<Arc<AtomicBool>>>,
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
    prev: f32,
    out: Vec<f32>,
}

impl LinearResampler {
    fn new(src_rate: u32, dst_rate: u32) -> Self {
        Self {
            ratio: (src_rate as f64) / (dst_rate.max(1) as f64),
            pos: 0.0,
            prev: 0.0,
            out: Vec::with_capacity(1024),
        }
    }

    fn push_mono(&mut self, samples: &[f32], emit: &mut impl FnMut(Vec<f32>)) {
        if samples.is_empty() {
            return;
        }
        let n = samples.len() as f64;
        while self.pos < n {
            let idx = self.pos.floor() as isize;
            let frac = (self.pos - idx as f64) as f32;
            let a = if idx <= 0 {
                self.prev
            } else {
                samples[(idx - 1) as usize]
            };
            let b = samples[(idx.max(0) as usize).min(samples.len() - 1)];
            self.out.push(a + (b - a) * frac);
            if self.out.len() >= 640 {
                let mut chunk = Vec::with_capacity(640);
                std::mem::swap(&mut chunk, &mut self.out);
                emit(chunk);
            }
            self.pos += self.ratio;
        }
        self.pos -= n;
        self.prev = *samples.last().unwrap_or(&0.0);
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
/// Streams resampled 16 kHz mono Float32 chunks on the `voidcat-native-mic-pcm` event.
#[tauri::command]
fn start_native_mic(app: AppHandle, mic_state: State<'_, NativeMicState>) -> Result<(), String> {
    // Stop any previous capture thread cleanly first
    if let Ok(mut guard) = mic_state.stop_flag.lock() {
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::Relaxed);
        }
    }

    let stop = Arc::new(AtomicBool::new(false));
    let stop_worker = Arc::clone(&stop);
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

        let resampler = Arc::new(Mutex::new(LinearResampler::new(sample_rate, 16_000)));
        let err_app = app.clone();
        let err_flag = Arc::clone(&stop_worker);
        let err_fn = move |err: cpal::StreamError| {
            if !err_flag.load(Ordering::Relaxed) {
                let _ = err_app.emit("voidcat-native-mic-error", err.to_string());
            }
        };

        let emit_app = app.clone();
        let run_flag = Arc::clone(&stop_worker);

        let stream_result = match sample_format {
            cpal::SampleFormat::F32 => {
                let rs = Arc::clone(&resampler);
                let mut mono = Vec::with_capacity(1024);
                device.build_input_stream(
                    &stream_config,
                    move |data: &[f32], _| {
                        if run_flag.load(Ordering::Relaxed) {
                            return;
                        }
                        push_interleaved_to_mono(data, channels, |s| s, &mut mono);
                        if let Ok(mut r) = rs.lock() {
                            r.push_mono(&mono, &mut |chunk| {
                                let _ = emit_app.emit("voidcat-native-mic-pcm", chunk);
                            });
                        }
                    },
                    err_fn,
                    None,
                )
            }
            cpal::SampleFormat::I16 => {
                let rs = Arc::clone(&resampler);
                let mut mono = Vec::with_capacity(1024);
                device.build_input_stream(
                    &stream_config,
                    move |data: &[i16], _| {
                        if run_flag.load(Ordering::Relaxed) {
                            return;
                        }
                        push_interleaved_to_mono(
                            data,
                            channels,
                            |s| (s as f32) / (i16::MAX as f32),
                            &mut mono,
                        );
                        if let Ok(mut r) = rs.lock() {
                            r.push_mono(&mono, &mut |chunk| {
                                let _ = emit_app.emit("voidcat-native-mic-pcm", chunk);
                            });
                        }
                    },
                    err_fn,
                    None,
                )
            }
            cpal::SampleFormat::U16 => {
                let rs = Arc::clone(&resampler);
                let mut mono = Vec::with_capacity(1024);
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
                        if let Ok(mut r) = rs.lock() {
                            r.push_mono(&mono, &mut |chunk| {
                                let _ = emit_app.emit("voidcat-native-mic-pcm", chunk);
                            });
                        }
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
        Err(_) => Err("MIC_OPEN_TIMEOUT".to_string()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(NativeMicState::default())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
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
        .invoke_handler(tauri::generate_handler![
            sync_voidcat_widget,
            start_native_mic,
            stop_native_mic
        ])
        .run(tauri::generate_context!())
        .expect("error while running VoidCat");
}
