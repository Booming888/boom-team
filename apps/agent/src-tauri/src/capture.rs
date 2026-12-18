use image::imageops::FilterType;
use image::DynamicImage;
use rand::Rng;
use std::fs;
use std::sync::{Arc, RwLock};
use std::time::Duration;
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::db::{DbWriteCmd, VaultHandle};
use crate::tracker::LiveTrackerState;

fn encode_webp_resized(img: &DynamicImage, max_width: u32, blur_sigma: f32) -> Result<Vec<u8>, String> {
    let mut scaled = if img.width() > max_width {
        let new_h = ((img.height() as f32) * (max_width as f32 / img.width() as f32)).max(1.0) as u32;
        img.resize_exact(max_width, new_h, FilterType::Triangle)
    } else {
        img.clone()
    };

    if blur_sigma > 0.0 {
        scaled = DynamicImage::ImageRgba8(image::imageops::blur(&scaled, blur_sigma));
    }

    let rgba = scaled.to_rgba8();
    let encoder = webp::Encoder::from_rgba(rgba.as_raw(), rgba.width(), rgba.height());
    let mem = encoder.encode(65.0);
    Ok(mem.to_vec())
}

fn capture_and_save_blocking(
    vault: &VaultHandle,
    active_app: Option<String>,
    active_domain: Option<String>,
    blur_enabled: bool,
) -> Result<(String, i64, String, String, Option<String>, Option<String>, bool), String> {
    let mut monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    if monitors.is_empty() {
        return Err("No active monitor found".to_string());
    }
    // Order primary monitor first, then fall back to any secondary display if primary capture fails (e.g. docked lid-closed laptop)
    monitors.sort_by_key(|m| if m.is_primary().unwrap_or(false) { 0 } else { 1 });
    let mut raw_rgba_opt = None;
    let mut last_err = String::new();
    for mon in monitors {
        match mon.capture_image() {
            Ok(img) => {
                raw_rgba_opt = Some(img);
                break;
            }
            Err(e) => {
                last_err = e.to_string();
            }
        }
    }
    let raw_rgba = raw_rgba_opt.ok_or_else(|| {
        if last_err.is_empty() {
            "No active monitor could be captured".to_string()
        } else {
            last_err
        }
    })?;
    let dyn_img = DynamicImage::ImageRgba8(raw_rgba);

    let blur_full = if blur_enabled { 6.0 } else { 0.0 };
    let blur_thumb = if blur_enabled { 3.0 } else { 0.0 };

    let full_bytes = encode_webp_resized(&dyn_img, 1280, blur_full)?;
    let thumb_bytes = encode_webp_resized(&dyn_img, 320, blur_thumb)?;
    drop(dyn_img);

    let now = chrono::Local::now();
    let date_folder = vault.captures_dir.join(now.format("%Y-%m-%d").to_string());
    fs::create_dir_all(&date_folder).map_err(|e| e.to_string())?;

    let id = Uuid::new_v4().to_string();
    let full_path = date_folder.join(format!("{id}_full.webp"));
    let thumb_path = date_folder.join(format!("{id}_thumb.webp"));

    fs::write(&full_path, &full_bytes).map_err(|e| e.to_string())?;
    fs::write(&thumb_path, &thumb_bytes).map_err(|e| e.to_string())?;

    Ok((
        id,
        now.timestamp(),
        thumb_path.to_string_lossy().to_string(),
        full_path.to_string_lossy().to_string(),
        active_app,
        active_domain,
        blur_enabled,
    ))
}

pub fn spawn_capture_loop(vault: VaultHandle, live_state: Arc<RwLock<LiveTrackerState>>) {
    tokio::spawn(async move {
        let notify = live_state.read().unwrap().capture_notify.clone();
        let mut first_run = true;
        loop {
            let policy = vault.get_policy();
            let interval_sec = policy.screenshot_interval_sec;
            if interval_sec <= 0 {
                tokio::time::sleep(Duration::from_secs(30)).await;
                continue;
            }

            let wait_secs = if first_run {
                first_run = false;
                20
            } else {
                let max_wait = (interval_sec as u64).max(60);
                let mut rng = rand::thread_rng();
                rng.gen_range(120..=max_wait.max(120))
            };
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(wait_secs)) => {}
                _ = notify.notified() => {}
            }

            let (skip, app, dom) = {
                let st = live_state.read().unwrap();
                (
                    st.paused || st.locked_or_sleeping || st.current_state == "idle",
                    st.current_app.clone(),
                    st.current_domain.clone(),
                )
            };
            if skip {
                continue;
            }

            let v_clone = vault.clone();
            let blur = policy.blur_enabled;
            if let Ok(Ok((id, captured_at, thumb_path, full_path, active_app, active_domain, is_blurred))) =
                tokio::task::spawn_blocking(move || {
                    capture_and_save_blocking(&v_clone, app, dom, blur)
                })
                .await
            {
                if let Ok(mut st) = live_state.write() {
                    st.last_screenshot_at = captured_at;
                }
                let (ack, _rx) = oneshot::channel();
                let _ = vault
                    .tx
                    .send(DbWriteCmd::InsertScreenshot {
                        id,
                        captured_at,
                        thumb_path,
                        full_path,
                        active_app,
                        active_domain,
                        is_blurred,
                        ack,
                    })
                    .await;
            }
        }
    });
}
