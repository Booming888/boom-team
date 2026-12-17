use std::time::Duration;
use crate::db::VaultHandle;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Register BOOM TEAM Agent in HKCU Run so tracking starts automatically on every Windows boot/login.
pub fn ensure_windows_autostart() {
    #[cfg(windows)]
    {
        let Ok(exe_path) = std::env::current_exe() else {
            return;
        };
        let exe_name = exe_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_lowercase();
        if exe_name != "pulselite-agent.exe" {
            // Stop legacy PulseLite process cleanly when migrating to BOOM-TEAM.exe
            let _ = std::process::Command::new("taskkill")
                .args(["/F", "/IM", "pulselite-agent.exe"])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
        let _ = std::process::Command::new("reg")
            .args([
                "delete",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "PulseLite",
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let cmd_val = format!("\"{}\"", exe_path.to_string_lossy());
        let _ = std::process::Command::new("reg")
            .args([
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "BOOMTEAMAgent",
                "/t",
                "REG_SZ",
                "/d",
                &cmd_val,
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw
        .trim()
        .trim_start_matches("agent-v")
        .trim_start_matches('v');
    let mut parts = cleaned.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch_str = parts.next().unwrap_or("0").split('-').next().unwrap_or("0");
    let patch = patch_str.parse::<u64>().ok()?;
    Some((major, minor, patch))
}

/// Silently checks GitHub Releases every 6 hours and installs newer Windows releases automatically.
pub fn spawn_auto_updater_loop(vault: VaultHandle) {
    tokio::spawn(async move {
        // Initial delay so startup & pairing complete smoothly first
        tokio::time::sleep(Duration::from_secs(45)).await;
        let current_ver = parse_semver(env!("CARGO_PKG_VERSION")).unwrap_or((1, 0, 9));

        loop {
            ensure_windows_autostart();
            // The updater replaces the process without an interactive password prompt.
            // Defer automatic updates while manager protection is active.
            if vault.effective_lock_hash().is_some() {
                tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
                continue;
            }
            #[cfg(windows)]
            {
                let client = crate::commands::build_http_client();
                if let Ok(resp) = client
                    .get("https://api.github.com/repos/Booming888/boom-team/releases/latest")
                    .header("User-Agent", "BOOMTEAM-Agent")
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(json) = resp.json::<serde_json::Value>().await {
                            let tag = json["tag_name"].as_str().unwrap_or("");
                            if let Some(remote_ver) = parse_semver(tag) {
                                if remote_ver > current_ver {
                                    if let Some(assets) = json["assets"].as_array() {
                                        let exe_url = assets.iter().find_map(|a| {
                                            let name = a["name"].as_str().unwrap_or("");
                                            if name.ends_with("x64-setup.exe") || name.ends_with(".exe") {
                                                a["browser_download_url"].as_str().map(|s| s.to_string())
                                            } else {
                                                None
                                            }
                                        });
                                        if let Some(dl_url) = exe_url {
                                            if let Ok(bin_resp) = client.get(&dl_url).send().await {
                                                if let Ok(bytes) = bin_resp.bytes().await {
                                                    if bytes.len() > 500_000 {
                                                        let tmp = std::env::temp_dir().join("boomteam_update.exe");
                                                        if std::fs::write(&tmp, &bytes).is_ok() {
                                                            let _ = std::process::Command::new(&tmp)
                                                                .args(["/S"])
                                                                .creation_flags(CREATE_NO_WINDOW)
                                                                .spawn();
                                                            tokio::time::sleep(Duration::from_secs(2)).await;
                                                            std::process::exit(0);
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
                }
            }

            tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
        }
    });
}
