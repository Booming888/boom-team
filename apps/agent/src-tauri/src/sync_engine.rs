use std::sync::{Arc, RwLock};
use std::time::Duration;
use tokio::sync::oneshot;

use crate::commands::build_http_client;
use crate::db::{DbWriteCmd, VaultHandle};
use crate::tracker::LiveTrackerState;

pub fn spawn_sync_loop(vault: VaultHandle, live_state: Arc<RwLock<LiveTrackerState>>) {
    tokio::spawn(async move {
        let client = build_http_client();
        let mut fast_drain = false;
        let mut last_state_idle = false;
        let mut backoff_ms: u64 = 0;
        let mut first_run = true;
        loop {
            let token = vault.get_kv("device_token").unwrap_or_default();
            if token.is_empty() {
                first_run = true; // Stay primed for an immediate 2s sync as soon as pairing completes!
                tokio::time::sleep(Duration::from_millis(2_500)).await;
                continue;
            }

            let sleep_ms = if first_run {
                first_run = false;
                2_000 // Immediate sync on boot or right after pairing completes
            } else if backoff_ms > 0 {
                backoff_ms
            } else if fast_drain {
                500
            } else if last_state_idle {
                300_000 // 5 minutes when computer is idle/locked/overnight
            } else {
                60_000 // 60 seconds when active (aligns 1:1 with 60s activity buckets)
            };
            tokio::time::sleep(Duration::from_millis(sleep_ms)).await;
            fast_drain = false;

            let token = vault.get_kv("device_token").unwrap_or_default();
            if token.is_empty() {
                continue;
            }

            let stored_url = vault
                .get_kv("signaling_url")
                .unwrap_or_else(|| "https://pulselite-web.pages.dev".into());
            let base_url = if stored_url.contains(".workers.dev") || stored_url.is_empty() {
                "https://pulselite-web.pages.dev".to_string()
            } else {
                stored_url.trim_end_matches('/').to_string()
            };

            let since_iv: i64 = vault
                .get_kv("edge_interval_ts")
                .and_then(|s| s.parse().ok())
                .unwrap_or(0);
            let since_shot: i64 = vault
                .get_kv("edge_shot_ts")
                .and_then(|s| s.parse().ok())
                .unwrap_or(0);
            let known_cfg_updated_at: i64 = vault
                .get_kv("org_cfg_updated_at")
                .and_then(|s| s.parse().ok())
                .unwrap_or(0);

            let (state_str, app, dom, title, full_url, idle_sec, proj_id, is_idle) = {
                let st = live_state.read().unwrap();
                (
                    st.current_state.clone(),
                    st.current_app.clone(),
                    st.current_domain.clone(),
                    st.current_title.clone(),
                    st.current_url.clone(),
                    st.idle_sec,
                    st.selected_project_id.clone(),
                    st.locked_or_sleeping || st.current_state == "idle",
                )
            };
            last_state_idle = is_idle;
            let today_sec = vault.today_active_seconds();

            let Ok(batch) = vault.read_edge_sync_batch(since_iv, since_shot) else {
                continue;
            };

            let current_bucket = (chrono::Utc::now().timestamp() / 60) * 60;
            let max_completed_iv = batch
                .intervals
                .iter()
                .map(|r| r.0)
                .filter(|&ts| ts < current_bucket)
                .max();
            let max_shot_ts = batch.thumbnails.iter().map(|s| s.captured_at).max();

            let payload = serde_json::json!({
                "presence": {
                    "state": state_str,
                    "currentApp": app,
                    "currentDomain": dom,
                    "currentTitle": title,
                    "currentUrl": full_url,
                    "idleSec": idle_sec,
                    "agentVersion": env!("CARGO_PKG_VERSION"),
                    "projectId": proj_id,
                    "todayActiveSec": today_sec,
                },
                "intervals": batch.intervals,
                "thumbnails": batch.thumbnails,
                "manualRequests": batch.manual_requests,
                "knownConfigUpdatedAt": known_cfg_updated_at,
            });

            let resp = match client
                .post(format!("{base_url}/api/agent/sync"))
                .bearer_auth(&token)
                .json(&payload)
                .send()
                .await
            {
                Ok(r) => r,
                Err(_) => continue,
            };

            if !resp.status().is_success() {
                let code = resp.status().as_u16();
                if code == 401 {
                    if let Ok(err_json) = resp.json::<serde_json::Value>().await {
                        if err_json["code"].as_str() == Some("MEMBER_REMOVED") {
                            let (ack, _rx) = oneshot::channel();
                            let _ = vault
                                .tx
                                .send(DbWriteCmd::ClearPairing {
                                    reset_lock: false,
                                    ack,
                                })
                                .await;
                        }
                    }
                    continue;
                }
                if code == 429 || code >= 500 {
                    backoff_ms = if backoff_ms == 0 {
                        30_000
                    } else {
                        (backoff_ms * 2).min(180_000)
                    };
                }
                continue;
            }
            backoff_ms = 0;

            let Ok(body) = resp.json::<serde_json::Value>().await else {
                continue;
            };
            if !body["ok"].as_bool().unwrap_or(false) {
                continue;
            }

            if let Some(done_iv) = max_completed_iv {
                let _ = vault.set_kv("edge_interval_ts", &done_iv.to_string()).await;
                let (ack, _rx) = oneshot::channel();
                let _ = vault
                    .tx
                    .send(DbWriteCmd::MarkSyncedThrough {
                        timestamp: done_iv,
                        ack,
                    })
                    .await;
            }
            let ack_thumbs = body["ackThumbnails"].as_bool().unwrap_or(true);
            if let Some(rewind_shot_ts) = body["rewindShotTs"].as_i64() {
                let _ = vault
                    .set_kv("edge_shot_ts", &rewind_shot_ts.max(0).to_string())
                    .await;
                fast_drain = true;
            } else if ack_thumbs {
                if let Some(done_shot) = max_shot_ts {
                    let _ = vault.set_kv("edge_shot_ts", &done_shot.to_string()).await;
                }
            }
            if batch.has_more {
                fast_drain = true;
            }
            let now_ts = chrono::Utc::now().timestamp();
            let _ = vault.set_kv("last_sync_at", &now_ts.to_string()).await;

            if let Some(cfg) = body.get("orgConfig").filter(|v| !v.is_null()) {
                let (ack, rx) = oneshot::channel();
                if vault
                    .tx
                    .send(DbWriteCmd::ApplyOrgConfig {
                        payload: cfg.clone(),
                        ack,
                    })
                    .await
                    .is_err()
                {
                    continue;
                }
                if !matches!(rx.await, Ok(Ok(()))) {
                    continue;
                }
                if let Some(upd) = cfg["updatedAt"].as_i64() {
                    let _ = vault.set_kv("org_cfg_updated_at", &upd.to_string()).await;
                }
            }
        }
    });
}
