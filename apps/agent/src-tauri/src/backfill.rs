use rusqlite::{params, Connection, OpenFlags};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::db::{DbWriteCmd, VaultHandle};
use crate::tracker::{normalize_root_domain, sanitize_full_url};

const WEBKIT_EPOCH_DIFF_SEC: i64 = 11_644_473_600;
const BACKFILL_DAYS: i64 = 30;

type BackfillRow = (i64, String, Option<String>, Option<String>, Option<String>);

fn browser_history_sources() -> Vec<(&'static str, PathBuf)> {
    let mut out = Vec::new();
    #[cfg(windows)]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let base = PathBuf::from(local);
            for prof in ["Default", "Profile 1", "Profile 2", "Profile 3"] {
                out.push(("chrome.exe", base.join("Google\\Chrome\\User Data").join(prof).join("History")));
                out.push(("msedge.exe", base.join("Microsoft\\Edge\\User Data").join(prof).join("History")));
                out.push(("brave.exe", base.join("BraveSoftware\\Brave-Browser\\User Data").join(prof).join("History")));
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = dirs::home_dir() {
            let sup = home.join("Library/Application Support");
            for prof in ["Default", "Profile 1"] {
                out.push(("Google Chrome", sup.join("Google/Chrome").join(prof).join("History")));
                out.push(("Brave Browser", sup.join("BraveSoftware/Brave-Browser").join(prof).join("History")));
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(home) = dirs::home_dir() {
            let cfg = home.join(".config");
            out.push(("chrome", cfg.join("google-chrome/Default/History")));
            out.push(("chromium", cfg.join("chromium/Default/History")));
        }
    }
    out
}

fn collect_browser_history_rows(cutoff_unix: i64) -> Vec<BackfillRow> {
    let mut rows = Vec::new();
    let webkit_cutoff = (cutoff_unix + WEBKIT_EPOCH_DIFF_SEC) * 1_000_000;

    for (proc_name, hist_path) in browser_history_sources() {
        if !hist_path.exists() {
            continue;
        }
        let tmp = std::env::temp_dir().join(format!("bt_hist_{}.db", Uuid::new_v4()));
        if fs::copy(&hist_path, &tmp).is_err() {
            continue;
        }
        if let Ok(conn) = Connection::open_with_flags(&tmp, OpenFlags::SQLITE_OPEN_READ_ONLY) {
            if let Ok(mut stmt) = conn.prepare(
                "SELECT u.url, u.title, v.visit_time FROM visits v JOIN urls u ON v.url = u.id WHERE v.visit_time >= ?1 ORDER BY v.visit_time ASC LIMIT 5000",
            ) {
                if let Ok(mapped) = stmt.query_map(params![webkit_cutoff], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, Option<String>>(1).unwrap_or(None),
                        r.get::<_, i64>(2)?,
                    ))
                }) {
                    for (raw_url, title, wk_time) in mapped.flatten() {
                        let unix_ts = (wk_time / 1_000_000) - WEBKIT_EPOCH_DIFF_SEC;
                        if unix_ts >= cutoff_unix {
                            let bucket = (unix_ts / 60) * 60;
                            let dom = normalize_root_domain(&raw_url);
                            let full = sanitize_full_url(&raw_url);
                            let clean_title = title.map(|t| t.trim().chars().take(180).collect::<String>()).filter(|t| !t.is_empty());
                            rows.push((bucket, proc_name.to_string(), dom, clean_title, full));
                        }
                    }
                }
            }
        }
        let _ = fs::remove_file(&tmp);
    }
    rows
}

#[cfg(windows)]
fn collect_recent_docs_rows(cutoff_unix: i64) -> Vec<BackfillRow> {
    let mut rows = Vec::new();
    let Ok(appdata) = std::env::var("APPDATA") else {
        return rows;
    };
    let recent_dir = Path::new(&appdata).join("Microsoft\\Windows\\Recent");
    let Ok(entries) = fs::read_dir(recent_dir) else {
        return rows;
    };
    for entry in entries.flatten().take(600) {
        let path = entry.path();
        let raw_name = path.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_string();
        let fname = raw_name.to_lowercase();
        let doc_label = raw_name.strip_suffix(".lnk").unwrap_or(&raw_name).to_string();
        let app = if fname.contains(".xls") || fname.contains(".csv") {
            "EXCEL.EXE"
        } else if fname.contains(".doc") {
            "WINWORD.EXE"
        } else if fname.contains(".ppt") {
            "POWERPNT.EXE"
        } else if fname.contains(".pdf") {
            "Acrobat.exe"
        } else {
            continue;
        };
        if let Ok(meta) = entry.metadata() {
            if let Ok(mtime) = meta.modified() {
                if let Ok(dur) = mtime.duration_since(std::time::UNIX_EPOCH) {
                    let ts = dur.as_secs() as i64;
                    if ts >= cutoff_unix {
                        rows.push(((ts / 60) * 60, app.to_string(), None, Some(doc_label), None));
                    }
                }
            }
        }
    }
    rows
}

#[cfg(not(windows))]
fn collect_recent_docs_rows(_cutoff_unix: i64) -> Vec<BackfillRow> {
    Vec::new()
}

#[cfg(windows)]
fn collect_dns_cache_rows() -> Vec<BackfillRow> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut rows = Vec::new();
    let now_bucket = (chrono::Utc::now().timestamp() / 60) * 60;
    let mut seen: HashSet<String> = HashSet::new();

    if let Ok(out) = std::process::Command::new("ipconfig")
        .args(["/displaydns"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        for line in txt.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with("Record Name") || trimmed.starts_with("記錄名稱") || trimmed.starts_with("记录名称") {
                if let Some((_, rhs)) = trimmed.split_once(':') {
                    if let Some(dom) = normalize_root_domain(rhs.trim()) {
                        if !dom.ends_with(".local") && !dom.ends_with(".arpa") && seen.insert(dom.clone()) {
                            let bucket = now_bucket - (seen.len() as i64) * 60;
                            rows.push((bucket, "DNS Cache".to_string(), Some(dom), Some("Windows DNS Cache".to_string()), None));
                        }
                    }
                }
            }
        }
    }
    rows
}

#[cfg(not(windows))]
fn collect_dns_cache_rows() -> Vec<BackfillRow> {
    Vec::new()
}

#[cfg(windows)]
fn collect_srum_rows(cutoff_unix: i64) -> Vec<BackfillRow> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut rows = Vec::new();
    let tmp_csv = std::env::temp_dir().join(format!("bt_srum_{}.csv", Uuid::new_v4()));
    let csv_str = tmp_csv.to_string_lossy().to_string();

    let status = std::process::Command::new("powercfg")
        .args(["/srumutil", "/output", &csv_str, "/csv"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    if status.is_ok() && tmp_csv.exists() {
        if let Ok(bytes) = fs::read(&tmp_csv) {
            let text = String::from_utf8_lossy(&bytes);
            let clean = text.trim_start_matches('\u{feff}');
            let mut lines = clean.lines();
            if let Some(header_line) = lines.next() {
                let headers: Vec<String> = header_line
                    .split(',')
                    .map(|h| h.trim().trim_matches('"').to_lowercase())
                    .collect();
                let app_idx = headers.iter().position(|h| h.contains("app") || h.contains("name"));
                let ts_idx = headers.iter().position(|h| h.contains("timestamp") || h.contains("time"));
                let fg_idx = headers.iter().position(|h| h.contains("face") || h.contains("foreground"));

                if let (Some(ai), Some(ti)) = (app_idx, ts_idx) {
                    for line in lines.take(4000) {
                        let cols: Vec<&str> = line.split(',').map(|c| c.trim().trim_matches('"')).collect();
                        if cols.len() <= ai.max(ti) {
                            continue;
                        }
                        let app_raw = cols[ai];
                        let app_name = Path::new(app_raw)
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or(app_raw);
                        if app_name.is_empty()
                            || ["svchost.exe", "dwm.exe", "csrss.exe", "logonui.exe"]
                                .iter()
                                .any(|bg| app_name.eq_ignore_ascii_case(bg))
                        {
                            continue;
                        }
                        if let Ok(dt) = chrono::NaiveDateTime::parse_from_str(cols[ti], "%Y-%m-%d:%H:%M:%S")
                            .or_else(|_| chrono::NaiveDateTime::parse_from_str(cols[ti], "%Y/%m/%d %H:%M:%S"))
                        {
                            let ts = dt.and_utc().timestamp();
                            if ts >= cutoff_unix {
                                let mins = fg_idx
                                    .and_then(|fi| cols.get(fi))
                                    .and_then(|v| v.parse::<i64>().ok())
                                    .map(|sec| (sec / 60).clamp(1, 30))
                                    .unwrap_or(1);
                                for m in 0..mins {
                                    rows.push((((ts / 60) * 60) + m * 60, app_name.to_string(), None, Some(format!("SRUM Historical ({app_name})")), None));
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    let _ = fs::remove_file(&tmp_csv);
    rows
}

#[cfg(not(windows))]
fn collect_srum_rows(_cutoff_unix: i64) -> Vec<BackfillRow> {
    Vec::new()
}

pub fn spawn_historical_backfill(vault: VaultHandle) {
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        if vault.get_kv("history_backfilled_v2").as_deref() == Some("1") {
            return;
        }

        let cutoff_unix = chrono::Utc::now().timestamp() - BACKFILL_DAYS * 86400;
        let raw_items = tokio::task::spawn_blocking(move || {
            let mut combined = Vec::new();
            combined.extend(collect_browser_history_rows(cutoff_unix));
            combined.extend(collect_recent_docs_rows(cutoff_unix));
            combined.extend(collect_srum_rows(cutoff_unix));
            combined.extend(collect_dns_cache_rows());
            combined
        })
        .await
        .unwrap_or_default();

        let today_midnight = chrono::Local::now()
            .date_naive()
            .and_hms_opt(0, 0, 0)
            .and_then(|dt| dt.and_local_timezone(chrono::Local).earliest())
            .map(|dt| dt.timestamp())
            .unwrap_or_else(|| chrono::Utc::now().timestamp());

        let mut by_bucket: HashMap<i64, (String, Option<String>, Option<String>, Option<String>)> = HashMap::new();
        for (bucket, proc_name, dom, title, full) in raw_items {
            // Keep Today 100% accurate from real live foreground + HID tracking only
            if bucket >= today_midnight {
                continue;
            }
            match by_bucket.get(&bucket) {
                Some((_, Some(_), _, Some(_))) if full.is_none() => {}
                _ => {
                    by_bucket.insert(bucket, (proc_name, dom, title, full));
                }
            }
        }

        let mut prepared = Vec::with_capacity(by_bucket.len());
        for (bucket, (proc_name, dom, title, full)) in by_bucket {
            let (score, auto_proj) = vault.classify_activity(Some(&proc_name), dom.as_deref());
            prepared.push((
                bucket,
                60i64,
                "active".to_string(),
                Some(proc_name),
                dom,
                title,
                full,
                score,
                auto_proj,
            ));
        }

        if !prepared.is_empty() {
            let (ack, rx) = oneshot::channel();
            let _ = vault
                .tx
                .send(DbWriteCmd::BulkInsertHistorical { rows: prepared, ack })
                .await;
            let _ = rx.await;
        }

        let _ = vault.set_kv("history_backfilled_v2", "1").await;
    });
}
