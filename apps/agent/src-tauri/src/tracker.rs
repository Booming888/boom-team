use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;
use url::Url;

use crate::db::{DbWriteCmd, VaultHandle};
use crate::idle::{classify_idle_or_meeting, hid_idle_seconds};

#[derive(Debug, Clone)]
pub struct LiveTrackerState {
    pub paused: bool,
    pub locked_or_sleeping: bool,
    pub current_state: String,
    pub current_app: Option<String>,
    pub current_domain: Option<String>,
    pub selected_project_id: Option<String>,
    pub selected_task_id: Option<String>,
}

impl Default for LiveTrackerState {
    fn default() -> Self {
        Self {
            paused: false,
            locked_or_sleeping: false,
            current_state: "active".into(),
            current_app: None,
            current_domain: None,
            selected_project_id: None,
            selected_task_id: None,
        }
    }
}

pub fn normalize_root_domain(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.starts_with("about:") || trimmed.starts_with("chrome://") {
        return None;
    }
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed = Url::parse(&with_scheme).ok()?;
    let host = parsed.host_str()?.trim_start_matches("www.").to_lowercase();
    if host.is_empty() || !host.contains('.') {
        return None;
    }
    Some(host)
}

fn is_browser_process(proc_name: &str) -> bool {
    let p = proc_name.to_lowercase();
    [
        "chrome",
        "msedge",
        "brave",
        "arc",
        "safari",
        "firefox",
        "qqbrowser",
        "360se",
        "360chrome",
        "sogou",
        "opera",
        "vivaldi",
        "wechatappex",
    ]
    .iter()
    .any(|b| p.contains(b))
}

fn infer_domain_from_title(title: &str) -> Option<String> {
    let lower = title.to_lowercase();
    let known = [
        ("youtube", "youtube.com"),
        ("bilibili", "bilibili.com"),
        ("github", "github.com"),
        ("google docs", "docs.google.com"),
        ("google sheets", "sheets.google.com"),
        ("gmail", "mail.google.com"),
        ("chatgpt", "chatgpt.com"),
        ("notion", "notion.so"),
        ("figma", "figma.com"),
        ("netflix", "netflix.com"),
        ("taobao", "taobao.com"),
        ("jd.com", "jd.com"),
        ("douyin", "douyin.com"),
        ("tiktok", "tiktok.com"),
        ("weibo", "weibo.com"),
        ("zhihu", "zhihu.com"),
        ("xiaohongshu", "xiaohongshu.com"),
        ("feishu", "feishu.cn"),
        ("dingtalk", "dingtalk.com"),
    ];
    for (kw, dom) in known {
        if lower.contains(kw) {
            return Some(dom.to_string());
        }
    }
    None
}

#[cfg(windows)]
fn foreground_window_and_domain() -> (Option<String>, Option<String>) {
    use windows::Win32::Foundation::{CloseHandle, HWND};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationValuePattern, TreeScope_Descendants, UIA_EditControlTypeId,
        UIA_ValuePatternId,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId};
    use windows::core::VARIANT;

    unsafe {
        let hwnd: HWND = GetForegroundWindow();
        if hwnd.0.is_null() {
            return (None, None);
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return (None, None);
        }

        let mut title_buf = vec![0u16; 256];
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        let win_title = if title_len > 0 {
            String::from_utf16_lossy(&title_buf[..title_len as usize])
        } else {
            String::new()
        };

        let mut proc_name: Option<String> = None;
        if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut buf = vec![0u16; 512];
            let mut size = buf.len() as u32;
            if QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut size).is_ok() {
                let path = String::from_utf16_lossy(&buf[..size as usize]);
                proc_name = std::path::Path::new(&path)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|s| s.to_string());
            }
            let _ = CloseHandle(handle);
        }

        let mut domain: Option<String> = None;
        if proc_name.as_deref().map(is_browser_process).unwrap_or(false) {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            if let Ok(uia) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER) {
                if let Ok(elem) = uia.ElementFromHandle(hwnd) {
                    if let Ok(cond) = uia.CreatePropertyCondition(
                        windows::Win32::UI::Accessibility::UIA_ControlTypePropertyId,
                        &VARIANT::from(UIA_EditControlTypeId.0),
                    ) {
                        if let Ok(edits) = elem.FindAll(TreeScope_Descendants, &cond) {
                            let cnt = edits.Length().unwrap_or(0).min(8);
                            for idx in 0..cnt {
                                if let Ok(edit) = edits.GetElement(idx) {
                                    if let Ok(pat) = edit.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) {
                                        if let Ok(val) = pat.CurrentValue() {
                                            if let Some(d) = normalize_root_domain(&val.to_string()) {
                                                domain = Some(d);
                                                break;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if domain.is_none() && proc_name.as_deref().map(is_browser_process).unwrap_or(false) && !win_title.is_empty() {
            domain = infer_domain_from_title(&win_title);
        }

        (proc_name, domain)
    }
}

#[cfg(target_os = "macos")]
fn foreground_window_and_domain() -> (Option<String>, Option<String>) {
    let app_out = std::process::Command::new("osascript")
        .args(["-e", "tell application \"System Events\" to get name of first application process whose frontmost is true"])
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let mut domain: Option<String> = None;
    if let Some(ref proc_name) = app_out {
        if is_browser_process(proc_name) {
            let script = if proc_name.to_lowercase().contains("safari") {
                "tell application \"Safari\" to return URL of front document"
            } else {
                "tell application \"Google Chrome\" to return URL of active tab of front window"
            };
            if let Ok(out) = std::process::Command::new("osascript").args(["-e", script]).output() {
                domain = normalize_root_domain(&String::from_utf8_lossy(&out.stdout));
            }
        }
    }
    (app_out, domain)
}

#[cfg(target_os = "linux")]
fn foreground_window_and_domain() -> (Option<String>, Option<String>) {
    if let Ok(out) = std::process::Command::new("xdotool").args(["getactivewindow", "getwindowname"]).output() {
        let title = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !title.is_empty() {
            let dom = normalize_root_domain(&title);
            return (Some(title.chars().take(48).collect()), dom);
        }
    }
    (None, None)
}

pub fn spawn_tracker_loop(vault: VaultHandle, live_state: Arc<RwLock<LiveTrackerState>>) {
    tokio::spawn(async move {
        let mut last_tick = Instant::now();
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            let elapsed_sec = last_tick.elapsed().as_secs().clamp(1, 60) as i64;
            last_tick = Instant::now();

            let (paused, locked, manual_proj, manual_task) = {
                let st = live_state.read().unwrap();
                (
                    st.paused,
                    st.locked_or_sleeping,
                    st.selected_project_id.clone(),
                    st.selected_task_id.clone(),
                )
            };

            if paused || locked {
                let mut st = live_state.write().unwrap();
                st.current_state = if locked { "offline".into() } else { "paused".into() };
                continue;
            }

            let (proc_name, domain) = tokio::task::spawn_blocking(foreground_window_and_domain)
                .await
                .unwrap_or((None, None));
            let policy = vault.get_policy();
            let idle_sec = hid_idle_seconds();
            let state = classify_idle_or_meeting(
                idle_sec,
                policy.idle_threshold_sec.max(60) as u64,
                proc_name.as_deref(),
                domain.as_deref(),
            )
            .to_string();

            let (score, auto_proj) = vault.classify_activity(proc_name.as_deref(), domain.as_deref());
            let proj_id = manual_proj.or(auto_proj);

            {
                let mut st = live_state.write().unwrap();
                st.current_state = state.clone();
                st.current_app = proc_name.clone();
                st.current_domain = domain.clone();
            }

            // Deterministic 60-second epoch floor bucket
            let now_unix = chrono::Utc::now().timestamp();
            let bucket_ts = (now_unix / 60) * 60;
            let (ack, _rx) = oneshot::channel();
            let _ = vault
                .tx
                .send(DbWriteCmd::UpsertInterval {
                    started_at: bucket_ts,
                    duration_sec: elapsed_sec,
                    state,
                    process_name: proc_name,
                    domain,
                    productivity_score: score,
                    project_id: proj_id,
                    task_id: manual_task,
                    ack,
                })
                .await;
        }
    });
}
