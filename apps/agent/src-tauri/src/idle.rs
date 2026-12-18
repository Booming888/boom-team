const CONFERENCING_KEYWORDS: &[&str] = &[
    "zoom.us",
    "zoom.exe",
    "meet.google.com",
    "teams.microsoft.com",
    "teams.exe",
    "slack.com",
    "slack.exe",
    "webex.com",
    "discord.com",
    "feishu.cn",
    "larksuite.com",
    "meeting.tencent.com",
    "wemeetapp",
    "dingtalk",
];

pub fn hid_idle_seconds() -> u64 {
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::GetTickCount;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
        unsafe {
            let mut lii = LASTINPUTINFO {
                cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if GetLastInputInfo(&mut lii).as_bool() {
                let tick = GetTickCount();
                return (tick.saturating_sub(lii.dwTime) / 1000) as u64;
            }
        }
        return 0;
    }

    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn CGEventSourceSecondsSinceLastEventType(source_state_id: i32, event_type: u32) -> f64;
        }
        unsafe {
            // kCGEventSourceStateHIDSystemState = 1, kCGAnyInputEventType = !0u32
            let secs = CGEventSourceSecondsSinceLastEventType(1, u32::MAX);
            return if secs.is_finite() && secs >= 0.0 { secs as u64 } else { 0 };
        }
    }

    #[cfg(target_os = "linux")]
    {
        use x11rb::connection::Connection;
        if let Ok((conn, screen_num)) = x11rb::connect(None) {
            if let Ok(screen) = conn.setup().roots.get(screen_num).ok_or(()) {
                if let Ok(cookie) = x11rb::protocol::screensaver::query_info(&conn, screen.root) {
                    if let Ok(reply) = cookie.reply() {
                        return (reply.ms_since_user_input / 1000) as u64;
                    }
                }
            }
        }
        return 0;
    }
}

pub fn has_active_audio_or_mic_session() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::Media::Audio::{
            eCapture, eRender, eConsole, AudioSessionStateActive,
            IAudioSessionControl, IAudioSessionEnumerator, IAudioSessionManager2,
            IMMDeviceEnumerator, MMDeviceEnumerator,
        };
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
        };
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let Ok(enum_dev): Result<IMMDeviceEnumerator, _> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return false;
            };
            for flow in [eRender, eCapture] {
                if let Ok(device) = enum_dev.GetDefaultAudioEndpoint(flow, eConsole) {
                    if let Ok(mgr) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) {
                        if let Ok(list) = mgr.GetSessionEnumerator() {
                            let count = list.GetCount().unwrap_or(0);
                            for idx in 0..count {
                                if let Ok(ctrl) = list.GetSession(idx) {
                                    if let Ok(state) = ctrl.GetState() {
                                        if state == AudioSessionStateActive {
                                            return true;
                                        }
                                    }
                                }
                            }
                            let _: IAudioSessionEnumerator = list;
                            let _: Option<IAudioSessionControl> = None;
                        }
                    }
                }
            }
        }
        return false;
    }

    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = std::process::Command::new("pactl").args(["list", "short", "source-outputs"]).output() {
            if !String::from_utf8_lossy(&out.stdout).trim().is_empty() {
                return true;
            }
        }
        return false;
    }

    #[cfg(target_os = "macos")]
    {
        // On macOS, CoreAudio device running check fallback
        return false;
    }
}

pub fn is_conferencing_context(process_name: Option<&str>, domain: Option<&str>) -> bool {
    let p = process_name.unwrap_or_default().to_lowercase();
    let d = domain.unwrap_or_default().to_lowercase();
    CONFERENCING_KEYWORDS
        .iter()
        .any(|kw| p.contains(kw) || d.contains(kw))
}

pub fn classify_idle_or_meeting(
    hid_idle_sec: u64,
    idle_threshold_sec: u64,
    process_name: Option<&str>,
    domain: Option<&str>,
) -> &'static str {
    if hid_idle_sec < idle_threshold_sec {
        return "active";
    }
    if is_conferencing_context(process_name, domain) || has_active_audio_or_mic_session() {
        return "meeting";
    }
    "idle"
}
