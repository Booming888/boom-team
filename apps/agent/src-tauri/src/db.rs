use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tokio::sync::{mpsc, oneshot};

pub const AGENT_LOCK_HASH_PREFIX: &str = "boomteam-agent-lock-v1:";

pub fn hash_lock_password(plain: &str) -> String {
    let trimmed = plain.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let mut hasher = Sha256::new();
    hasher.update(format!("{AGENT_LOCK_HASH_PREFIX}{trimmed}").as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::hash_lock_password;

    #[test]
    fn lock_hash_matches_dashboard_vector_and_trims_input() {
        assert_eq!(
            hash_lock_password("  secret phrase  "),
            "4cd8fdf78493fc240d8cee5425abbf5efdbeb4166186f61b2ebcc698c39dd79a"
        );
        assert!(hash_lock_password("  ").is_empty());
    }
}

/// Persist the lock hash in HKCU registry + local/ProgramData files used by the NSIS uninstaller.
pub fn sync_windows_lock_hash(hash: Option<&str>) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let clean = hash.map(str::trim).filter(|s| !s.is_empty());
        for (key, value) in [
            (r"HKCU\Software\BOOMTEAM", "AdminPasswordHash"),
            (r"HKCU\Software\BOOMTECH\BOOMTEAM", "LockHash"),
        ] {
            let mut command = std::process::Command::new("reg.exe");
            command.creation_flags(CREATE_NO_WINDOW);
            if let Some(h) = clean {
                command.args(["add", key, "/v", value, "/t", "REG_SZ", "/d", h, "/f"]);
            } else {
                command.args(["delete", key, "/v", value, "/f"]);
            }
            let output = command.output().map_err(|e| e.to_string())?;
            if !output.status.success() {
                let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
                let already_absent = clean.is_none()
                    && (error.contains("unable to find")
                        || error.contains("cannot find")
                        || error.contains("not found"));
                if !already_absent {
                    return Err(error);
                }
            }
        }

        // Mirror to file-based stores so deleting HKCU keys or running uninstaller elevated
        // under a different admin account still enforces the manager password lock.
        let mut lock_files: Vec<PathBuf> = Vec::new();
        if let Some(home) = dirs::home_dir() {
            lock_files.push(home.join(".pulselite").join("admin_lock.hash"));
        }
        if let Ok(program_data) = std::env::var("ProgramData") {
            let trimmed = program_data.trim();
            if !trimmed.is_empty() {
                lock_files.push(PathBuf::from(trimmed).join("BOOMTEAM").join("admin_lock.hash"));
            }
        }
        for file_path in lock_files {
            if let Some(h) = clean {
                if let Some(parent) = file_path.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                if let Err(err) = fs::write(&file_path, h) {
                    eprintln!("Could not mirror admin lock hash to {}: {err}", file_path.display());
                }
            } else if file_path.exists() {
                let _ = fs::remove_file(&file_path);
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = hash;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyConfig {
    pub mode: String,
    pub idle_threshold_sec: i64,
    pub screenshot_interval_sec: i64,
    pub blur_enabled: bool,
    pub retention_days: i64,
    #[serde(default)]
    pub agent_lock_password_hash: Option<String>,
    #[serde(default)]
    pub has_agent_lock_password: bool,
}

impl Default for PolicyConfig {
    fn default() -> Self {
        Self {
            mode: "silent".into(),
            idle_threshold_sec: 300,
            screenshot_interval_sec: 900,
            blur_enabled: false,
            retention_days: 90,
            agent_lock_password_hash: None,
            has_agent_lock_password: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotMeta {
    pub id: String,
    pub employee_id: String,
    pub captured_at: i64,
    pub active_app: Option<String>,
    pub active_domain: Option<String>,
    pub is_blurred: bool,
    pub thumb_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualRequestRow {
    pub id: String,
    pub employee_id: String,
    pub start_at: i64,
    pub end_at: i64,
    pub project_id: Option<String>,
    pub reason: String,
    pub status: String,
    pub reviewed_by: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncDeltasPayload {
    pub employee_id: String,
    pub has_more: bool,
    pub intervals: Vec<(i64, i64, String, Option<String>, Option<String>, i64, Option<String>, Option<String>, Option<String>, Option<String>, i64)>,
    pub thumbnails: Vec<ScreenshotMeta>,
    pub manual_requests: Vec<ManualRequestRow>,
}

pub enum DbWriteCmd {
    SetKv { key: String, value: String, ack: oneshot::Sender<Result<(), String>> },
    UpsertInterval {
        started_at: i64,
        duration_sec: i64,
        state: String,
        process_name: Option<String>,
        domain: Option<String>,
        window_title: Option<String>,
        full_url: Option<String>,
        idle_sec: i64,
        productivity_score: i64,
        project_id: Option<String>,
        task_id: Option<String>,
        ack: oneshot::Sender<Result<(), String>>,
    },
    BulkInsertHistorical {
        rows: Vec<(i64, i64, String, Option<String>, Option<String>, Option<String>, Option<String>, i64, Option<String>)>,
        ack: oneshot::Sender<Result<usize, String>>,
    },
    InsertScreenshot {
        id: String,
        captured_at: i64,
        thumb_path: String,
        full_path: String,
        active_app: Option<String>,
        active_domain: Option<String>,
        is_blurred: bool,
        ack: oneshot::Sender<Result<(), String>>,
    },
    InsertManualRequest {
        req: ManualRequestRow,
        ack: oneshot::Sender<Result<(), String>>,
    },
    ApplyOrgConfig {
        payload: serde_json::Value,
        ack: oneshot::Sender<Result<(), String>>,
    },
    MarkSyncedThrough {
        timestamp: i64,
        ack: oneshot::Sender<Result<(), String>>,
    },
    PruneExpired {
        retention_days: i64,
        ack: oneshot::Sender<Result<usize, String>>,
    },
    ClearPairing {
        reset_lock: bool,
        ack: oneshot::Sender<Result<(), String>>,
    },
    RewindSyncWatermarks {
        since_ts: i64,
        ack: oneshot::Sender<Result<(), String>>,
    },
}

#[derive(Clone)]
pub struct VaultHandle {
    pub db_path: PathBuf,
    pub captures_dir: PathBuf,
    pub tx: mpsc::Sender<DbWriteCmd>,
}

pub fn default_vault_root() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".pulselite")
}

fn open_wal(db_path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = 5000;
        ",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS kv_config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS app_rules (
            pattern TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            category TEXT NOT NULL,
            productivity_score INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            billable INTEGER NOT NULL DEFAULT 1,
            hourly_rate REAL NOT NULL DEFAULT 0,
            auto_match_pattern TEXT,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'open'
        );
        CREATE TABLE IF NOT EXISTS activity_intervals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at INTEGER NOT NULL UNIQUE,
            duration_sec INTEGER NOT NULL DEFAULT 60,
            state TEXT NOT NULL,
            process_name TEXT,
            domain TEXT,
            window_title TEXT,
            full_url TEXT,
            idle_sec INTEGER NOT NULL DEFAULT 0,
            productivity_score INTEGER NOT NULL DEFAULT 0,
            project_id TEXT,
            task_id TEXT,
            synced_drive INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_intervals_started_at ON activity_intervals(started_at);
        CREATE TABLE IF NOT EXISTS screenshots (
            id TEXT PRIMARY KEY,
            captured_at INTEGER NOT NULL,
            thumb_path TEXT NOT NULL,
            full_path TEXT NOT NULL,
            active_app TEXT,
            active_domain TEXT,
            is_blurred INTEGER NOT NULL DEFAULT 1,
            synced_drive INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_screenshots_captured_at ON screenshots(captured_at);
        CREATE TABLE IF NOT EXISTS manual_time_requests (
            id TEXT PRIMARY KEY,
            start_at INTEGER NOT NULL,
            end_at INTEGER NOT NULL,
            project_id TEXT,
            reason TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            reviewed_by TEXT,
            updated_at INTEGER NOT NULL
        );
        ",
    )
    .map_err(|e| e.to_string())?;
    let _ = conn.execute("ALTER TABLE activity_intervals ADD COLUMN window_title TEXT", []);
    let _ = conn.execute("ALTER TABLE activity_intervals ADD COLUMN full_url TEXT", []);
    let _ = conn.execute("ALTER TABLE activity_intervals ADD COLUMN idle_sec INTEGER NOT NULL DEFAULT 0", []);
    Ok(())
}

pub fn spawn_vault() -> Result<VaultHandle, String> {
    let root = default_vault_root();
    let captures_dir = root.join("captures");
    fs::create_dir_all(&captures_dir).map_err(|e| e.to_string())?;
    let db_path = root.join("vault.db");

    {
        let conn = open_wal(&db_path)?;
        init_schema(&conn)?;
    }

    let (tx, mut rx) = mpsc::channel::<DbWriteCmd>(512);
    let writer_db_path = db_path.clone();

    tokio::spawn(async move {
        let mut conn = match open_wal(&writer_db_path) {
            Ok(c) => c,
            Err(_) => return,
        };
        while let Some(cmd) = rx.recv().await {
            match cmd {
                DbWriteCmd::SetKv { key, value, ack } => {
                    let res = conn
                        .execute(
                            "INSERT INTO kv_config(key, value) VALUES (?1, ?2)
                             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                            params![key, value],
                        )
                        .map(|_| ())
                        .map_err(|e| e.to_string());
                    let _ = ack.send(res);
                }
                DbWriteCmd::UpsertInterval {
                    started_at,
                    duration_sec,
                    state,
                    process_name,
                    domain,
                    window_title,
                    full_url,
                    idle_sec,
                    productivity_score,
                    project_id,
                    task_id,
                    ack,
                } => {
                    let res = conn
                        .execute(
                            "INSERT INTO activity_intervals(
                                started_at, duration_sec, state, process_name, domain, window_title, full_url, idle_sec,
                                productivity_score, project_id, task_id
                             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                             ON CONFLICT(started_at) DO UPDATE SET
                                duration_sec = MIN(60, activity_intervals.duration_sec + excluded.duration_sec),
                                state = excluded.state,
                                process_name = COALESCE(excluded.process_name, activity_intervals.process_name),
                                domain = COALESCE(excluded.domain, activity_intervals.domain),
                                window_title = COALESCE(excluded.window_title, activity_intervals.window_title),
                                full_url = COALESCE(excluded.full_url, activity_intervals.full_url),
                                idle_sec = excluded.idle_sec,
                                productivity_score = excluded.productivity_score,
                                project_id = COALESCE(excluded.project_id, activity_intervals.project_id),
                                task_id = COALESCE(excluded.task_id, activity_intervals.task_id)",
                            params![
                                started_at,
                                duration_sec.clamp(1, 60),
                                state,
                                process_name,
                                domain,
                                window_title,
                                full_url,
                                idle_sec,
                                productivity_score,
                                project_id,
                                task_id,
                            ],
                        )
                        .map(|_| ())
                        .map_err(|e| e.to_string());
                    let _ = ack.send(res);
                }
                DbWriteCmd::BulkInsertHistorical { rows, ack } => {
                    let res = (|| -> Result<usize, String> {
                        let tx = conn.transaction().map_err(|e| e.to_string())?;
                        let mut inserted = 0usize;
                        for (started_at, duration_sec, state, proc_name, domain, window_title, full_url, score, proj_id) in rows {
                            let n = tx
                                .execute(
                                    "INSERT OR IGNORE INTO activity_intervals(
                                        started_at, duration_sec, state, process_name, domain, window_title, full_url, idle_sec, productivity_score, project_id, task_id
                                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, NULL)",
                                    params![started_at, duration_sec.clamp(1, 60), state, proc_name, domain, window_title, full_url, score, proj_id],
                                )
                                .unwrap_or(0);
                            inserted += n;
                        }
                        tx.commit().map_err(|e| e.to_string())?;
                        Ok(inserted)
                    })();
                    let _ = ack.send(res);
                }
                DbWriteCmd::InsertScreenshot {
                    id,
                    captured_at,
                    thumb_path,
                    full_path,
                    active_app,
                    active_domain,
                    is_blurred,
                    ack,
                } => {
                    let res = conn
                        .execute(
                            "INSERT OR REPLACE INTO screenshots(
                                id, captured_at, thumb_path, full_path, active_app, active_domain, is_blurred
                             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                            params![
                                id,
                                captured_at,
                                thumb_path,
                                full_path,
                                active_app,
                                active_domain,
                                if is_blurred { 1 } else { 0 }
                            ],
                        )
                        .map(|_| ())
                        .map_err(|e| e.to_string());
                    let _ = ack.send(res);
                }
                DbWriteCmd::InsertManualRequest { req, ack } => {
                    let res = conn
                        .execute(
                            "INSERT OR REPLACE INTO manual_time_requests(
                                id, start_at, end_at, project_id, reason, status, reviewed_by, updated_at
                             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                            params![
                                req.id,
                                req.start_at,
                                req.end_at,
                                req.project_id,
                                req.reason,
                                req.status,
                                req.reviewed_by,
                                req.updated_at,
                            ],
                        )
                        .map(|_| ())
                        .map_err(|e| e.to_string());
                    let _ = ack.send(res);
                }
                DbWriteCmd::ApplyOrgConfig { payload, ack } => {
                    let res = apply_config_tx(&mut conn, &payload);
                    let _ = ack.send(res);
                }
                DbWriteCmd::MarkSyncedThrough { timestamp, ack } => {
                    let res = conn
                        .execute(
                            "UPDATE activity_intervals SET synced_drive = 1 WHERE started_at <= ?1",
                            params![timestamp],
                        )
                        .and_then(|_| {
                            conn.execute(
                                "INSERT INTO kv_config(key, value) VALUES ('last_sync_at', ?1)
                                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                params![chrono::Utc::now().timestamp().to_string()],
                            )
                        })
                        .map(|_| ())
                        .map_err(|e| e.to_string());
                    let _ = ack.send(res);
                }
                DbWriteCmd::PruneExpired { retention_days, ack } => {
                    let cutoff = chrono::Utc::now().timestamp() - retention_days.max(1) * 86400;
                    let res = prune_old_records(&conn, cutoff);
                    let _ = ack.send(res);
                }
                DbWriteCmd::ClearPairing { reset_lock, ack } => {
                    let res = clear_pairing_tx(&mut conn, reset_lock);
                    if reset_lock && res.is_ok() {
                        let _ = sync_windows_lock_hash(None);
                    }
                    let _ = ack.send(res);
                }
                DbWriteCmd::RewindSyncWatermarks { since_ts, ack } => {
                    let res = rewind_sync_watermarks_tx(&mut conn, since_ts);
                    let _ = ack.send(res);
                }
            }
        }
    });

    Ok(VaultHandle {
        db_path,
        captures_dir,
        tx,
    })
}

fn clear_pairing_tx(conn: &mut Connection, reset_lock: bool) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "DELETE FROM kv_config WHERE key IN (
            'device_token',
            'org_id',
            'org_name',
            'employee_id',
            'employee_name',
            'org_cfg_updated_at',
            'edge_interval_ts',
            'edge_shot_ts',
            'last_sync_at'
        )",
        [],
    )
    .map_err(|e| e.to_string())?;
    if reset_lock {
        tx.execute(
            "DELETE FROM kv_config WHERE key IN ('policy_lock_hash', 'policy_json')",
            [],
        )
        .map_err(|e| e.to_string())?;
    }
    // Mark recent local intervals unsynced so re-pairing immediately uploads them to the dashboard
    tx.execute("UPDATE activity_intervals SET synced_drive = 0", [])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

fn rewind_sync_watermarks_tx(conn: &mut Connection, since_ts: i64) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let val = since_ts.max(0).to_string();
    for key in ["edge_interval_ts", "edge_shot_ts"] {
        tx.execute(
            "INSERT INTO kv_config(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, val],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "UPDATE activity_intervals SET synced_drive = 0 WHERE started_at >= ?1",
        params![since_ts.max(0)],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

/// Inspects & consumes one-time markers written by the NSIS uninstaller/installer:
/// returns `(was_uninstalled, reopen_window_requested)`.
pub fn consume_reinstall_markers() -> (bool, bool) {
    let root = default_vault_root();
    let uninstall_flag = root.join("uninstalled.flag");
    let mut was_uninstalled = false;
    if uninstall_flag.exists() {
        was_uninstalled = true;
        let _ = fs::remove_file(&uninstall_flag);
    }

    let mut reopen_requested = false;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if let Ok(out) = std::process::Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\BOOMTEAM",
                "/v",
                "ReopenPairingOnNextLaunch",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                let txt = String::from_utf8_lossy(&out.stdout);
                if txt.contains("ReopenPairingOnNextLaunch") {
                    reopen_requested = true;
                    let _ = std::process::Command::new("reg")
                        .args([
                            "delete",
                            r"HKCU\Software\BOOMTEAM",
                            "/v",
                            "ReopenPairingOnNextLaunch",
                            "/f",
                        ])
                        .creation_flags(CREATE_NO_WINDOW)
                        .output();
                }
            }
        }
    }

    (was_uninstalled, reopen_requested)
}

fn apply_config_tx(conn: &mut Connection, payload: &serde_json::Value) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut update_windows_lock_mirror = false;
    let mut lock_hash_to_mirror = None;
    if let Some(policy) = payload.get("policy") {
        update_windows_lock_mirror = true;
        tx.execute(
            "INSERT INTO kv_config(key, value) VALUES ('policy_json', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![policy.to_string()],
        )
        .map_err(|e| e.to_string())?;
        let policy_hash = policy
            .get("agentLockPasswordHash")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if let Some(ref h) = policy_hash {
            tx.execute(
                "INSERT INTO kv_config(key, value) VALUES ('policy_lock_hash', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![h],
            )
            .map_err(|e| e.to_string())?;
        } else {
            let _ = tx.execute("DELETE FROM kv_config WHERE key = 'policy_lock_hash'", []);
        }
        lock_hash_to_mirror = policy_hash;
    }
    if let Some(projects) = payload.get("projects").and_then(|v| v.as_array()) {
        tx.execute("DELETE FROM projects", []).map_err(|e| e.to_string())?;
        for p in projects {
            tx.execute(
                "INSERT INTO projects(id, name, billable, hourly_rate, auto_match_pattern, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    p["id"].as_str().unwrap_or_default(),
                    p["name"].as_str().unwrap_or_default(),
                    if p["billable"].as_bool().unwrap_or(true) { 1 } else { 0 },
                    p["hourlyRate"].as_f64().unwrap_or(0.0),
                    p["autoMatchPattern"].as_str(),
                    p["updatedAt"].as_i64().unwrap_or(0),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(tasks) = payload.get("tasks").and_then(|v| v.as_array()) {
        tx.execute("DELETE FROM tasks", []).map_err(|e| e.to_string())?;
        for t in tasks {
            tx.execute(
                "INSERT INTO tasks(id, project_id, title, status) VALUES (?1, ?2, ?3, ?4)",
                params![
                    t["id"].as_str().unwrap_or_default(),
                    t["projectId"].as_str().unwrap_or_default(),
                    t["title"].as_str().unwrap_or_default(),
                    t["status"].as_str().unwrap_or("open"),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(rules) = payload.get("appRules").and_then(|v| v.as_array()) {
        tx.execute("DELETE FROM app_rules", []).map_err(|e| e.to_string())?;
        for r in rules {
            tx.execute(
                "INSERT INTO app_rules(pattern, display_name, category, productivity_score)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    r["pattern"].as_str().unwrap_or_default(),
                    r["displayName"].as_str().unwrap_or_default(),
                    r["category"].as_str().unwrap_or("Other"),
                    r["productivityScore"].as_i64().unwrap_or(0),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(decisions) = payload.get("manualDecisions").and_then(|v| v.as_array()) {
        for d in decisions {
            let status = d["status"].as_str().unwrap_or("pending");
            let id = d["id"].as_str().unwrap_or_default();
            let rev = d["reviewedBy"].as_str();
            tx.execute(
                "UPDATE manual_time_requests SET status = ?1, reviewed_by = ?2 WHERE id = ?3",
                params![status, rev, id],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    if update_windows_lock_mirror {
        sync_windows_lock_hash(lock_hash_to_mirror.as_deref())?;
    }
    Ok(())
}

fn prune_old_records(conn: &Connection, cutoff_ts: i64) -> Result<usize, String> {
    let mut stmt = conn
        .prepare("SELECT thumb_path, full_path FROM screenshots WHERE captured_at < ?1")
        .map_err(|e| e.to_string())?;
    let paths = stmt
        .query_map(params![cutoff_ts], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;
    for pair in paths.flatten() {
        let _ = fs::remove_file(pair.0);
        let _ = fs::remove_file(pair.1);
    }
    let deleted_shots = conn
        .execute("DELETE FROM screenshots WHERE captured_at < ?1", params![cutoff_ts])
        .map_err(|e| e.to_string())?;
    let deleted_ivs = conn
        .execute("DELETE FROM activity_intervals WHERE started_at < ?1", params![cutoff_ts])
        .map_err(|e| e.to_string())?;
    Ok(deleted_shots + deleted_ivs)
}

impl VaultHandle {
    pub async fn set_kv(&self, key: &str, value: &str) -> Result<(), String> {
        let (ack, rx) = oneshot::channel();
        self.tx
            .send(DbWriteCmd::SetKv {
                key: key.to_string(),
                value: value.to_string(),
                ack,
            })
            .await
            .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())?
    }

    pub fn get_kv(&self, key: &str) -> Option<String> {
        let conn = open_wal(&self.db_path).ok()?;
        conn.query_row("SELECT value FROM kv_config WHERE key = ?1", params![key], |r| r.get(0))
            .ok()
    }

    pub fn get_policy(&self) -> PolicyConfig {
        self.get_kv("policy_json")
            .and_then(|s| serde_json::from_str::<PolicyConfig>(&s).ok())
            .unwrap_or_default()
    }

    pub fn effective_lock_hash(&self) -> Option<String> {
        if let Some(h) = self
            .get_policy()
            .agent_lock_password_hash
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            return Some(h);
        }
        if let Some(h) = self
            .get_kv("policy_lock_hash")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            return Some(h);
        }
        None
    }

    pub fn verify_admin_password(&self, password: &str) -> bool {
        let Some(expected) = self.effective_lock_hash() else {
            return true; // no lock configured
        };
        let candidate = password.trim();
        !candidate.is_empty() && hash_lock_password(candidate) == expected
    }

    pub fn classify_activity(&self, process_name: Option<&str>, domain: Option<&str>) -> (i64, Option<String>) {
        let conn = match open_wal(&self.db_path) {
            Ok(c) => c,
            Err(_) => return (0, None),
        };
        let mut score: i64 = 0;
        if let Some(d) = domain {
            let dl = d.to_lowercase();
            if let Ok(mut stmt) = conn.prepare("SELECT pattern, productivity_score FROM app_rules") {
                if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))) {
                    for (pat, s) in rows.flatten() {
                        let pl = pat.to_lowercase();
                        if dl == pl || dl.ends_with(&format!(".{pl}")) {
                            score = s;
                            break;
                        }
                    }
                }
            }
        } else if let Some(p) = process_name {
            let pl = p.to_lowercase();
            if let Ok(s) = conn.query_row(
                "SELECT productivity_score FROM app_rules WHERE LOWER(pattern) = ?1",
                params![pl],
                |r| r.get::<_, i64>(0),
            ) {
                score = s;
            }
        }

        let mut matched_project: Option<String> = None;
        if let Ok(mut stmt) = conn.prepare("SELECT id, auto_match_pattern FROM projects WHERE auto_match_pattern IS NOT NULL") {
            if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
                for (pid, pat) in rows.flatten() {
                    for token in pat.split('|') {
                        let clean = token.trim().trim_start_matches("*.").to_lowercase();
                        if clean.is_empty() {
                            continue;
                        }
                        if domain.map(|d| d.to_lowercase().contains(&clean)).unwrap_or(false)
                            || process_name.map(|p| p.to_lowercase().contains(&clean)).unwrap_or(false)
                        {
                            matched_project = Some(pid);
                            break;
                        }
                    }
                    if matched_project.is_some() {
                        break;
                    }
                }
            }
        }
        (score, matched_project)
    }

    pub fn today_active_seconds(&self) -> i64 {
        let conn = match open_wal(&self.db_path) {
            Ok(c) => c,
            Err(_) => return 0,
        };
        let midnight = chrono::Local::now()
            .date_naive()
            .and_hms_opt(0, 0, 0)
            .map(|dt| dt.and_local_timezone(chrono::Local).earliest())
            .flatten()
            .map(|dt| dt.timestamp())
            .unwrap_or(0);
        conn.query_row(
            "SELECT COALESCE(SUM(duration_sec), 0) FROM activity_intervals WHERE started_at >= ?1 AND state != 'idle'",
            params![midnight],
            |r| r.get(0),
        )
        .unwrap_or(0)
    }

    pub fn read_sync_deltas(&self, since_ts: i64, include_thumbs: bool) -> Result<SyncDeltasPayload, String> {
        let conn = open_wal(&self.db_path)?;
        let emp_id = self.get_kv("employee_id").unwrap_or_else(|| "local_emp".into());

        let mut stmt = conn
            .prepare(
                "SELECT started_at, duration_sec, state, process_name, domain, productivity_score, project_id, task_id, window_title, full_url, idle_sec
                 FROM activity_intervals WHERE started_at > ?1 ORDER BY started_at ASC LIMIT 501",
            )
            .map_err(|e| e.to_string())?;
        let mut intervals: Vec<_> = stmt
            .query_map(params![since_ts], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, Option<String>>(9)?,
                    r.get::<_, i64>(10).unwrap_or(0),
                ))
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        let has_more = intervals.len() > 500;
        if has_more {
            intervals.truncate(500);
        }

        let mut thumbnails = Vec::new();
        if include_thumbs {
            use base64::Engine;
            let mut sstmt = conn
                .prepare(
                    "SELECT id, captured_at, thumb_path, active_app, active_domain, is_blurred
                     FROM screenshots WHERE captured_at > ?1 ORDER BY captured_at ASC LIMIT 60",
                )
                .map_err(|e| e.to_string())?;
            let rows = sstmt
                .query_map(params![since_ts], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, Option<String>>(4)?,
                        r.get::<_, i64>(5)? != 0,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for (id, captured_at, tpath, app, dom, is_blurred) in rows.flatten() {
                let thumb_b64 = fs::read(&tpath)
                    .ok()
                    .map(|b| base64::engine::general_purpose::STANDARD.encode(b));
                thumbnails.push(ScreenshotMeta {
                    id,
                    employee_id: emp_id.clone(),
                    captured_at,
                    active_app: app,
                    active_domain: dom,
                    is_blurred,
                    thumb_base64: thumb_b64,
                });
            }
        }

        let mut mstmt = conn
            .prepare(
                "SELECT id, start_at, end_at, project_id, reason, status, reviewed_by, updated_at
                 FROM manual_time_requests WHERE updated_at > ?1 ORDER BY updated_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let manual_requests = mstmt
            .query_map(params![since_ts], |r| {
                Ok(ManualRequestRow {
                    id: r.get(0)?,
                    employee_id: emp_id.clone(),
                    start_at: r.get(1)?,
                    end_at: r.get(2)?,
                    project_id: r.get(3)?,
                    reason: r.get(4)?,
                    status: r.get(5)?,
                    reviewed_by: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        Ok(SyncDeltasPayload {
            employee_id: emp_id,
            has_more,
            intervals,
            thumbnails,
            manual_requests,
        })
    }

    pub fn read_edge_sync_batch(
        &self,
        since_interval_ts: i64,
        since_shot_ts: i64,
    ) -> Result<SyncDeltasPayload, String> {
        let conn = open_wal(&self.db_path)?;
        let emp_id = self.get_kv("employee_id").unwrap_or_else(|| "local_emp".into());

        let mut stmt = conn
            .prepare(
                "SELECT started_at, duration_sec, state, process_name, domain, productivity_score, project_id, task_id, window_title, full_url, idle_sec
                 FROM activity_intervals WHERE started_at >= ?1 ORDER BY started_at ASC LIMIT 201",
            )
            .map_err(|e| e.to_string())?;
        let mut intervals: Vec<_> = stmt
            .query_map(params![since_interval_ts], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, Option<String>>(9)?,
                    r.get::<_, i64>(10).unwrap_or(0),
                ))
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        let mut has_more = intervals.len() > 200;
        if has_more {
            intervals.truncate(200);
        }

        use base64::Engine;
        let mut thumbnails = Vec::new();
        let mut sstmt = conn
            .prepare(
                "SELECT id, captured_at, thumb_path, active_app, active_domain, is_blurred
                 FROM screenshots WHERE captured_at > ?1 ORDER BY captured_at ASC LIMIT 9",
            )
            .map_err(|e| e.to_string())?;
        let rows = sstmt
            .query_map(params![since_shot_ts], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, i64>(5)? != 0,
                ))
            })
            .map_err(|e| e.to_string())?;
        let mut raw_shot_rows = Vec::new();
        for row in rows.flatten() {
            raw_shot_rows.push(row);
        }
        if raw_shot_rows.len() > 8 {
            has_more = true;
            raw_shot_rows.truncate(8);
        }
        for (id, captured_at, tpath, app, dom, is_blurred) in raw_shot_rows {
            if let Ok(bytes) = fs::read(&tpath) {
                thumbnails.push(ScreenshotMeta {
                    id,
                    employee_id: emp_id.clone(),
                    captured_at,
                    active_app: app,
                    active_domain: dom,
                    is_blurred,
                    thumb_base64: Some(base64::engine::general_purpose::STANDARD.encode(bytes)),
                });
            }
        }

        let mut mstmt = conn
            .prepare(
                "SELECT id, start_at, end_at, project_id, reason, status, reviewed_by, updated_at
                 FROM manual_time_requests WHERE updated_at > ?1 ORDER BY updated_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let manual_requests = mstmt
            .query_map(params![since_interval_ts], |r| {
                Ok(ManualRequestRow {
                    id: r.get(0)?,
                    employee_id: emp_id.clone(),
                    start_at: r.get(1)?,
                    end_at: r.get(2)?,
                    project_id: r.get(3)?,
                    reason: r.get(4)?,
                    status: r.get(5)?,
                    reviewed_by: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        Ok(SyncDeltasPayload {
            employee_id: emp_id,
            has_more,
            intervals,
            thumbnails,
            manual_requests,
        })
    }

    pub fn vault_disk_usage_bytes(&self) -> u64 {
        fn dir_size(p: &Path) -> u64 {
            let Ok(entries) = fs::read_dir(p) else { return 0 };
            entries
                .flatten()
                .map(|e| {
                    let path = e.path();
                    if path.is_dir() {
                        dir_size(&path)
                    } else {
                        e.metadata().map(|m| m.len()).unwrap_or(0)
                    }
                })
                .sum()
        }
        let db_sz = fs::metadata(&self.db_path).map(|m| m.len()).unwrap_or(0);
        db_sz + dir_size(&self.captures_dir)
    }
}
