use base64::Engine;
use serde::Serialize;
use std::fs;
use std::sync::{Arc, RwLock};
use tauri::{Manager, State};
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::db::{DbWriteCmd, ManualRequestRow, SyncDeltasPayload, VaultHandle};
use crate::tracker::LiveTrackerState;

#[derive(Clone)]
pub struct AppState {
    pub vault: VaultHandle,
    pub live: Arc<RwLock<LiveTrackerState>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectItem {
    id: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskItem {
    id: String,
    project_id: String,
    title: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSnapshot {
    paired: bool,
    org_name: String,
    employee_name: String,
    state: String,
    today_active_sec: i64,
    current_app: Option<String>,
    current_domain: Option<String>,
    selected_project_id: Option<String>,
    selected_task_id: Option<String>,
    projects: Vec<ProjectItem>,
    tasks: Vec<TaskItem>,
    last_sync_at: i64,
    vault_bytes: u64,
    dashboard_url: String,
    locked: bool,
    agent_version: String,
    update_available: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncCredentials {
    org_id: String,
    token: String,
    signaling_url: String,
    state: String,
    current_app: Option<String>,
    current_domain: Option<String>,
    project_id: Option<String>,
    today_active_sec: i64,
}

#[tauri::command]
pub fn get_agent_snapshot(state: State<'_, AppState>) -> Result<AgentSnapshot, String> {
    let vault = &state.vault;
    let st = state.live.read().unwrap();
    let token = vault.get_kv("device_token").unwrap_or_default();
    let paired = !token.is_empty();

    let mut projects = Vec::new();
    let mut tasks = Vec::new();
    if let Ok(conn) = rusqlite::Connection::open(&vault.db_path) {
        if let Ok(mut ps) = conn.prepare("SELECT id, name FROM projects ORDER BY name ASC") {
            if let Ok(rows) = ps.query_map([], |r| Ok(ProjectItem { id: r.get(0)?, name: r.get(1)? })) {
                projects = rows.flatten().collect();
            }
        }
        if let Ok(mut ts) = conn.prepare("SELECT id, project_id, title FROM tasks ORDER BY title ASC") {
            if let Ok(rows) = ts.query_map([], |r| Ok(TaskItem { id: r.get(0)?, project_id: r.get(1)?, title: r.get(2)? })) {
                tasks = rows.flatten().collect();
            }
        }
    }

    Ok(AgentSnapshot {
        paired,
        org_name: vault.get_kv("org_name").unwrap_or_else(|| "BOOM TEAM".into()),
        employee_name: vault.get_kv("employee_name").unwrap_or_else(|| "Workstation".into()),
        state: st.current_state.clone(),
        today_active_sec: vault.today_active_seconds(),
        current_app: st.current_app.clone(),
        current_domain: st.current_domain.clone(),
        selected_project_id: st.selected_project_id.clone(),
        selected_task_id: st.selected_task_id.clone(),
        projects,
        tasks,
        last_sync_at: vault.get_kv("last_sync_at").and_then(|s| s.parse().ok()).unwrap_or(0),
        vault_bytes: vault.vault_disk_usage_bytes(),
        dashboard_url: vault.get_kv("dashboard_url").unwrap_or_else(|| "https://pulselite-web.pages.dev/dashboard".into()),
        locked: vault.effective_lock_hash().is_some(),
        agent_version: env!("CARGO_PKG_VERSION").into(),
        update_available: vault.get_kv("available_update_version").filter(|s| !s.trim().is_empty()),
    })
}

#[tauri::command]
pub fn get_sync_credentials(state: State<'_, AppState>) -> Result<SyncCredentials, String> {
    let vault = &state.vault;
    let st = state.live.read().unwrap();
    Ok(SyncCredentials {
        org_id: vault.get_kv("org_id").unwrap_or_default(),
        token: vault.get_kv("device_token").unwrap_or_default(),
        signaling_url: vault.get_kv("signaling_url").unwrap_or_default(),
        state: st.current_state.clone(),
        current_app: st.current_app.clone(),
        current_domain: st.current_domain.clone(),
        project_id: st.selected_project_id.clone(),
        today_active_sec: vault.today_active_seconds(),
    })
}

#[tauri::command]
pub fn verify_admin_password(state: State<'_, AppState>, password: String) -> Result<bool, String> {
    if state.vault.effective_lock_hash().is_none() {
        return Ok(true);
    }
    if state.vault.verify_admin_password(&password) {
        Ok(true)
    } else {
        Err("Incorrect manager password".into())
    }
}

#[tauri::command]
pub fn toggle_pause(state: State<'_, AppState>, password: Option<String>) -> Result<bool, String> {
    let currently_paused = {
        let st = state.live.read().unwrap();
        st.paused
    };
    if !currently_paused && state.vault.effective_lock_hash().is_some() {
        let candidate = password.as_deref().unwrap_or("");
        if !state.vault.verify_admin_password(candidate) {
            return Err("LOCKED_PASSWORD_REQUIRED".into());
        }
    }
    let mut st = state.live.write().unwrap();
    st.paused = !st.paused;
    st.current_state = if st.paused { "paused".into() } else { "active".into() };
    Ok(st.paused)
}

#[tauri::command]
pub fn quit_with_password(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    password: Option<String>,
) -> Result<(), String> {
    if state.vault.effective_lock_hash().is_some() {
        let candidate = password.as_deref().unwrap_or("");
        if !state.vault.verify_admin_password(candidate) {
            return Err("Incorrect manager password".into());
        }
    }
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn select_project_task(state: State<'_, AppState>, project_id: Option<String>, task_id: Option<String>) {
    let mut st = state.live.write().unwrap();
    st.selected_project_id = project_id;
    st.selected_task_id = task_id;
}

#[tauri::command]
pub async fn submit_manual_time(
    state: State<'_, AppState>,
    start_hm: String,
    end_hm: String,
    project_id: Option<String>,
    reason: String,
) -> Result<(), String> {
    let today = chrono::Local::now().date_naive();
    let parse_hm = |hm: &str| -> i64 {
        let mut parts = hm.split(':');
        let h: u32 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(9);
        let m: u32 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
        today
            .and_hms_opt(h, m, 0)
            .and_then(|dt| dt.and_local_timezone(chrono::Local).earliest())
            .map(|dt| dt.timestamp())
            .unwrap_or(0)
    };
    let req = ManualRequestRow {
        id: format!("man_{}", &Uuid::new_v4().to_string()[..8]),
        employee_id: state.vault.get_kv("employee_id").unwrap_or_else(|| "local_emp".into()),
        start_at: parse_hm(&start_hm),
        end_at: parse_hm(&end_hm),
        project_id,
        reason,
        status: "pending".into(),
        reviewed_by: None,
        updated_at: chrono::Utc::now().timestamp(),
    };
    let (ack, rx) = oneshot::channel();
    state
        .vault
        .tx
        .send(DbWriteCmd::InsertManualRequest { req, ack })
        .await
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

#[cfg(windows)]
pub fn register_windows_autostart() {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    if let Ok(exe_path) = std::env::current_exe() {
        let exe_str = exe_path.to_string_lossy().to_string();
        let _ = std::process::Command::new("reg")
            .args([
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "BOOMTEAMService",
                "/t",
                "REG_SZ",
                "/d",
                &format!("\"{exe_str}\""),
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
}

#[cfg(not(windows))]
pub fn register_windows_autostart() {}

async fn persist_pair_response(
    vault: &VaultHandle,
    base: &str,
    token: &str,
    member: &serde_json::Value,
    config: &serde_json::Value,
) -> Result<(), String> {
    vault.set_kv("signaling_url", base).await?;
    vault.set_kv("device_token", token).await?;
    vault.set_kv("org_id", config["orgId"].as_str().unwrap_or_default()).await?;
    vault.set_kv("org_name", config["name"].as_str().unwrap_or("BOOM TEAM")).await?;
    vault.set_kv("employee_id", member["id"].as_str().unwrap_or_default()).await?;
    vault.set_kv("employee_name", member["displayName"].as_str().unwrap_or("Employee")).await?;
    register_windows_autostart();

    let (ack, rx) = oneshot::channel();
    vault
        .tx
        .send(DbWriteCmd::ApplyOrgConfig {
            payload: config.clone(),
            ack,
        })
        .await
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())??;
    if let Some(upd) = config["updatedAt"].as_i64() {
        vault.set_kv("org_cfg_updated_at", &upd.to_string()).await?;
    }

    // Rewind edge sync cursors for the last 14 days whenever a workstation pairs or re-pairs
    // so all recent tracked activity & screenshots upload immediately to the paired employee!
    let rewind_since = (chrono::Utc::now().timestamp() - 14 * 86400).max(0);
    let (rw_ack, rw_rx) = oneshot::channel();
    vault
        .tx
        .send(DbWriteCmd::RewindSyncWatermarks {
            since_ts: rewind_since,
            ack: rw_ack,
        })
        .await
        .map_err(|e| e.to_string())?;
    rw_rx.await.map_err(|e| e.to_string())??;
    Ok(())
}

#[tauri::command]
pub async fn unpair_workstation(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    password: Option<String>,
) -> Result<(), String> {
    if state.vault.effective_lock_hash().is_some() {
        let candidate = password.as_deref().unwrap_or("");
        if candidate.trim().is_empty() {
            return Err("LOCKED_PASSWORD_REQUIRED".into());
        }
        if !state.vault.verify_admin_password(candidate) {
            return Err("Incorrect manager password".into());
        }
    }
    let (ack, rx) = oneshot::channel();
    state
        .vault
        .tx
        .send(DbWriteCmd::ClearPairing {
            reset_lock: true,
            ack,
        })
        .await
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())??;

    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_visible(true);
    }
    if let Some(w) = app.get_webview_window("tray") {
        let _ = w.show();
        let _ = w.set_focus();
    }
    Ok(())
}

#[cfg(windows)]
fn detect_windows_proxy_url() -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let en_out = std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings",
            "/v",
            "ProxyEnable",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let en_txt = String::from_utf8_lossy(&en_out.stdout);
    if !en_txt.contains("0x1") {
        return None;
    }
    let srv_out = std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings",
            "/v",
            "ProxyServer",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let srv_txt = String::from_utf8_lossy(&srv_out.stdout);
    for line in srv_txt.lines() {
        if line.contains("ProxyServer") {
            let raw = line.split_whitespace().last()?.trim();
            if raw.is_empty() {
                return None;
            }
            // Handle "http=127.0.0.1:7890;https=127.0.0.1:7890" or "127.0.0.1:7890"
            let picked = if raw.contains('=') {
                raw.split(';')
                    .find_map(|p| p.strip_prefix("https=").or_else(|| p.strip_prefix("http=")))
                    .unwrap_or(raw)
            } else {
                raw
            };
            if picked.starts_with("http://") || picked.starts_with("https://") {
                return Some(picked.to_string());
            }
            return Some(format!("http://{picked}"));
        }
    }
    None
}

pub fn build_http_client_with_timeout(timeout: std::time::Duration) -> reqwest::Client {
    let mut builder = reqwest::Client::builder().timeout(timeout);
    #[cfg(windows)]
    {
        if let Some(proxy_url) = detect_windows_proxy_url() {
            if let Ok(p) = reqwest::Proxy::all(&proxy_url) {
                builder = builder.proxy(p);
            }
        }
    }
    builder.build().unwrap_or_else(|_| reqwest::Client::new())
}

pub fn build_http_client() -> reqwest::Client {
    build_http_client_with_timeout(std::time::Duration::from_secs(15))
}

pub async fn pair_with_code_internal(
    vault: VaultHandle,
    signaling_url: String,
    invite_code: String,
    email: String,
) -> Result<(), String> {
    let company_code = invite_code.trim().to_uppercase();
    let identifier = email.trim().to_string();
    let client = build_http_client();

    let mut candidates = Vec::new();
    let requested = signaling_url.trim_end_matches('/').to_string();
    if !requested.is_empty() && !requested.contains(".workers.dev") {
        candidates.push(requested.clone());
    }
    if !candidates.iter().any(|c| c == "https://pulselite-web.pages.dev") {
        candidates.push("https://pulselite-web.pages.dev".to_string());
    }
    if !requested.is_empty() && !candidates.iter().any(|c| c == &requested) {
        candidates.push(requested);
    }

    let device_id = Uuid::new_v4().to_string();
    let mut last_err = String::from("Unable to reach BOOM TEAM pairing server.");

    for base in candidates {
        let resp = match client
            .post(format!("{base}/api/org/pair-device"))
            .json(&serde_json::json!({
                "companyId": company_code,
                "inviteCode": company_code,
                "employeeCode": identifier,
                "email": identifier,
                "deviceId": device_id,
            }))
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("{e}");
                continue;
            }
        };

        let body: serde_json::Value = match resp.json().await {
            Ok(v) => v,
            Err(e) => {
                last_err = format!("{e}");
                continue;
            }
        };

        if !body["ok"].as_bool().unwrap_or(false) {
            return Err(body["error"].as_str().unwrap_or("Pairing failed").to_string());
        }

        let token = body["token"].as_str().unwrap_or_default();
        return persist_pair_response(&vault, &base, token, &body["member"], &body["config"]).await;
    }

    Err(last_err)
}

#[tauri::command]
pub fn hide_setup_window(app: tauri::AppHandle, state: State<'_, AppState>) {
    if let Some(w) = app.get_webview_window("tray") {
        let _ = w.hide();
    }
    let mode = state.vault.get_policy().mode;
    // Keep tray visible when a manager lock is active so Quit stays password-gated
    let lock_active = state.vault.effective_lock_hash().is_some();
    if mode != "visible" && !lock_active {
        if let Some(tray) = app.tray_by_id("main") {
            let _ = tray.set_visible(false);
        }
    }
}

#[tauri::command]
pub async fn complete_pairing(
    state: State<'_, AppState>,
    signaling_url: String,
    token: String,
    member: serde_json::Value,
    config: serde_json::Value,
) -> Result<(), String> {
    let base = signaling_url.trim_end_matches('/');
    persist_pair_response(&state.vault, base, &token, &member, &config).await
}

#[tauri::command]
pub async fn pair_with_code(
    state: State<'_, AppState>,
    signaling_url: String,
    invite_code: String,
    email: String,
) -> Result<(), String> {
    pair_with_code_internal(state.vault.clone(), signaling_url, invite_code, email).await
}

#[tauri::command]
pub fn get_sync_deltas(
    state: State<'_, AppState>,
    since_timestamp: i64,
    include_thumbnails: bool,
) -> Result<SyncDeltasPayload, String> {
    state.vault.read_sync_deltas(since_timestamp, include_thumbnails)
}

#[tauri::command]
pub async fn mark_synced_through(state: State<'_, AppState>, timestamp: i64) -> Result<(), String> {
    let (ack, rx) = oneshot::channel();
    state
        .vault
        .tx
        .send(DbWriteCmd::MarkSyncedThrough { timestamp, ack })
        .await
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_full_screenshot(state: State<'_, AppState>, screenshot_id: String) -> Result<String, String> {
    let conn = rusqlite::Connection::open(&state.vault.db_path).map_err(|e| e.to_string())?;
    let full_path: String = conn
        .query_row(
            "SELECT full_path FROM screenshots WHERE id = ?1",
            rusqlite::params![screenshot_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let bytes = fs::read(full_path).map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
pub async fn apply_org_config(state: State<'_, AppState>, config_payload: serde_json::Value) -> Result<(), String> {
    let (ack, rx) = oneshot::channel();
    state
        .vault
        .tx
        .send(DbWriteCmd::ApplyOrgConfig {
            payload: config_payload,
            ack,
        })
        .await
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn check_agent_update(
    state: State<'_, AppState>,
) -> Result<crate::updater::UpdateCheckOutcome, String> {
    crate::updater::check_and_apply_update(&state.vault).await
}

#[tauri::command]
pub fn open_web_dashboard(state: State<'_, AppState>) {
    let url = state
        .vault
        .get_kv("dashboard_url")
        .unwrap_or_else(|| "https://pulselite-web.pages.dev/dashboard".into());
    #[cfg(windows)]
    let _ = std::process::Command::new("cmd").args(["/C", "start", "", &url]).spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(&url).spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(&url).spawn();
}
