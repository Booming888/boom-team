use serde::Serialize;
use sha2::{Digest, Sha256};
use std::time::Duration;

use crate::db::VaultHandle;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const LATEST_MANIFEST_CDN_URL: &str =
    "https://github.com/Booming888/boom-team/releases/latest/download/latest.json";
const LATEST_RELEASE_API_URL: &str =
    "https://api.github.com/repos/Booming888/boom-team/releases/latest";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckOutcome {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub action: String,
}

#[derive(Debug, Clone)]
struct ResolvedReleaseAsset {
    version_str: String,
    semver: (u64, u64, u64),
    download_url: String,
    expected_sha256: Option<String>,
}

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

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw
        .trim()
        .trim_start_matches("agent-v")
        .trim_start_matches('v');
    if cleaned.is_empty() {
        return None;
    }
    let mut parts = cleaned.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch_str = parts.next().unwrap_or("0").split('-').next().unwrap_or("0");
    let patch = patch_str.parse::<u64>().ok()?;
    Some((major, minor, patch))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn current_platform_key() -> &'static str {
    if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

fn matches_platform_asset_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if cfg!(windows) {
        lower.ends_with("x64-setup.exe")
            || lower.ends_with("setup-x64.exe")
            || (lower.ends_with(".exe") && !lower.contains("uninstall"))
    } else if cfg!(target_os = "macos") {
        lower.ends_with(".dmg")
    } else {
        lower.ends_with(".appimage")
    }
}

fn build_download_client() -> reqwest::Client {
    crate::commands::build_http_client_with_timeout(Duration::from_secs(180))
}

async fn resolve_latest_release(client: &reqwest::Client) -> Result<ResolvedReleaseAsset, String> {
    let platform = current_platform_key();

    // 1. Primary: GitHub Releases CDN `latest.json` (zero GitHub REST API IP rate-limit)
    if let Ok(resp) = client
        .get(LATEST_MANIFEST_CDN_URL)
        .header("User-Agent", "BOOMTEAM-Agent-Updater")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                let ver_raw = json["version"]
                    .as_str()
                    .or_else(|| json["tag"].as_str())
                    .unwrap_or("");
                if let Some(semver) = parse_semver(ver_raw) {
                    let entry = &json["platforms"][platform];
                    if let Some(url) = entry["url"].as_str().filter(|s| !s.is_empty()) {
                        let sha = entry["sha256"]
                            .as_str()
                            .map(|s| s.trim().to_ascii_lowercase())
                            .filter(|s| s.len() == 64);
                        return Ok(ResolvedReleaseAsset {
                            version_str: format!("{}.{}.{}", semver.0, semver.1, semver.2),
                            semver,
                            download_url: url.to_string(),
                            expected_sha256: sha,
                        });
                    }
                }
            }
        }
    }

    // 2. Fallback: GitHub Releases REST API `/releases/latest`
    let resp = client
        .get(LATEST_RELEASE_API_URL)
        .header("User-Agent", "BOOMTEAM-Agent-Updater")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("GitHub release check returned HTTP {}", resp.status()));
    }

    let json = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    let tag = json["tag_name"].as_str().unwrap_or("");
    let semver = parse_semver(tag).ok_or_else(|| format!("Unparseable release tag: {tag}"))?;
    let assets = json["assets"]
        .as_array()
        .ok_or_else(|| "Release assets array missing".to_string())?;

    let matched = assets
        .iter()
        .find(|a| {
            let name = a["name"].as_str().unwrap_or("");
            matches_platform_asset_name(name)
        })
        .ok_or_else(|| format!("No installer asset found for platform {platform}"))?;

    let dl_url = matched["browser_download_url"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Asset download URL missing".to_string())?
        .to_string();

    // GitHub API v2022-11-28 exposes `digest: "sha256:..."` on release assets when available
    let api_sha = matched["digest"]
        .as_str()
        .and_then(|d| d.strip_prefix("sha256:"))
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| s.len() == 64);

    Ok(ResolvedReleaseAsset {
        version_str: format!("{}.{}.{}", semver.0, semver.1, semver.2),
        semver,
        download_url: dl_url,
        expected_sha256: api_sha,
    })
}

fn verify_installer_payload(bytes: &[u8], expected_sha256: Option<&str>) -> Result<(), String> {
    if bytes.len() < 500_000 {
        return Err(format!(
            "Downloaded installer too small ({} bytes)",
            bytes.len()
        ));
    }
    if cfg!(windows) && (bytes[0] != b'M' || bytes[1] != b'Z') {
        return Err("Invalid Windows PE installer header".into());
    }
    if cfg!(target_os = "linux") && &bytes[0..4] != b"\x7fELF" {
        return Err("Invalid Linux AppImage ELF header".into());
    }
    if let Some(expected) = expected_sha256 {
        let actual = sha256_hex(bytes);
        if !actual.eq_ignore_ascii_case(expected) {
            return Err(format!(
                "Installer SHA-256 mismatch (expected {expected}, got {actual})"
            ));
        }
    }
    Ok(())
}

#[cfg(windows)]
fn launch_windows_silent_upgrade(installer_bytes: &[u8], version: &str, vault: &VaultHandle) -> Result<(), String> {
    let temp_dir = std::env::temp_dir();
    let installer_path = temp_dir.join(format!("boomteam_update_{version}.exe"));
    std::fs::write(&installer_path, installer_bytes).map_err(|e| e.to_string())?;

    let current_exe = std::env::current_exe()
        .ok()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let active_lock_hash = vault.effective_lock_hash().unwrap_or_default();

    let ps_path = temp_dir.join("boomteam_apply_update.ps1");
    let escaped_installer = installer_path.to_string_lossy().replace('\'', "''");
    let escaped_current_exe = current_exe.replace('\'', "''");
    let escaped_hash = active_lock_hash.replace('\'', "''");

    // Detached supervisor waits for current agent to exit, runs silent NSIS upgrade,
    // restores manager lock mirrors immediately, and relaunches the updated BOOM-TEAM.exe!
    let ps_script = format!(
        r#"$ErrorActionPreference = 'SilentlyContinue'
Start-Sleep -Milliseconds 1500
$inst = '{escaped_installer}'
$prevExe = '{escaped_current_exe}'
$lockHash = '{escaped_hash}'
try {{
  $p = Start-Process -FilePath $inst -ArgumentList '/S' -PassThru -WindowStyle Hidden
  if ($p) {{ $p | Wait-Process -Timeout 120 }}
}} catch {{}}
if ($lockHash -ne '') {{
  New-Item -Path 'HKCU:\Software\BOOMTEAM' -Force | Out-Null
  Set-ItemProperty -Path 'HKCU:\Software\BOOMTEAM' -Name 'AdminPasswordHash' -Value $lockHash
  New-Item -Path 'HKCU:\Software\BOOMTECH\BOOMTEAM' -Force | Out-Null
  Set-ItemProperty -Path 'HKCU:\Software\BOOMTECH\BOOMTEAM' -Name 'LockHash' -Value $lockHash
  $uDir = Join-Path $env:USERPROFILE '.pulselite'
  New-Item -ItemType Directory -Path $uDir -Force | Out-Null
  Set-Content -LiteralPath (Join-Path $uDir 'admin_lock.hash') -Value $lockHash -NoNewline
  if ($env:ProgramData) {{
    $pDir = Join-Path $env:ProgramData 'BOOMTEAM'
    New-Item -ItemType Directory -Path $pDir -Force | Out-Null
    Set-Content -LiteralPath (Join-Path $pDir 'admin_lock.hash') -Value $lockHash -NoNewline
  }}
}}
$candidates = @(
  $prevExe,
  (Join-Path $env:LOCALAPPDATA 'Programs\BOOM-TEAM\BOOM-TEAM.exe'),
  (Join-Path $env:LOCALAPPDATA 'BOOM-TEAM\BOOM-TEAM.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\BOOM-TEAM\boom-team-agent.exe')
)
foreach ($exe in $candidates) {{
  if ($exe -and (Test-Path -LiteralPath $exe)) {{
    Start-Process -FilePath $exe
    break
  }}
}}
Remove-Item -LiteralPath $inst -Force
"#
    );

    std::fs::write(&ps_path, ps_script).map_err(|e| e.to_string())?;

    // Temporarily clear the external NSIS uninstaller lock mirror for the silent in-place upgrade
    // transaction (`vault.db` keeps `agent_lock_password_hash` safely stored in SQLite, and both
    // the supervisor above and `main.rs` on boot re-mirror it immediately).
    if !active_lock_hash.is_empty() {
        let _ = crate::db::sync_windows_lock_hash(None);
    }

    std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-File",
        ])
        .arg(&ps_path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| {
            if !active_lock_hash.is_empty() {
                let _ = crate::db::sync_windows_lock_hash(Some(&active_lock_hash));
            }
            e.to_string()
        })?;

    std::process::exit(0);
}

#[cfg(target_os = "linux")]
fn launch_linux_appimage_upgrade(installer_bytes: &[u8]) -> Result<bool, String> {
    use std::os::unix::fs::PermissionsExt;
    let Ok(appimage_str) = std::env::var("APPIMAGE") else {
        return Ok(false);
    };
    let target = std::path::PathBuf::from(appimage_str.trim());
    if !target.exists() {
        return Ok(false);
    }
    let staged = target.with_extension("AppImage.new");
    std::fs::write(&staged, installer_bytes).map_err(|e| e.to_string())?;
    let mut perms = std::fs::metadata(&staged)
        .map_err(|e| e.to_string())?
        .permissions();
    perms.set_mode(0o755);
    std::fs::set_permissions(&staged, perms).map_err(|e| e.to_string())?;
    std::fs::rename(&staged, &target).map_err(|e| e.to_string())?;
    let _ = std::process::Command::new(&target).spawn();
    std::process::exit(0);
}

pub async fn check_and_apply_update(vault: &VaultHandle) -> Result<UpdateCheckOutcome, String> {
    let current_str = env!("CARGO_PKG_VERSION").to_string();
    let current_ver = parse_semver(&current_str).unwrap_or((1, 2, 0));

    let client = build_download_client();
    let resolved = resolve_latest_release(&client).await?;

    if resolved.semver <= current_ver {
        let _ = vault.set_kv("available_update_version", "").await;
        return Ok(UpdateCheckOutcome {
            current_version: current_str,
            latest_version: resolved.version_str,
            update_available: false,
            action: "up_to_date".into(),
        });
    }

    let _ = vault
        .set_kv("available_update_version", &resolved.version_str)
        .await;

    let bin_resp = client
        .get(&resolved.download_url)
        .header("User-Agent", "BOOMTEAM-Agent-Updater")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !bin_resp.status().is_success() {
        return Err(format!(
            "Installer download failed with HTTP {}",
            bin_resp.status()
        ));
    }

    let bytes = bin_resp.bytes().await.map_err(|e| e.to_string())?;
    verify_installer_payload(&bytes, resolved.expected_sha256.as_deref())?;

    #[cfg(windows)]
    {
        launch_windows_silent_upgrade(&bytes, &resolved.version_str, vault)?;
    }

    #[cfg(target_os = "linux")]
    {
        if launch_linux_appimage_upgrade(&bytes)? {
            return Ok(UpdateCheckOutcome {
                current_version: current_str,
                latest_version: resolved.version_str,
                update_available: true,
                action: "restarting".into(),
            });
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(dl_dir) = dirs::download_dir().or_else(dirs::home_dir) {
            let dmg_path = dl_dir.join(format!("BOOM-TEAM_{}_universal.dmg", resolved.version_str));
            if !dmg_path.exists() {
                let _ = std::fs::write(&dmg_path, &bytes);
            }
        }
    }

    Ok(UpdateCheckOutcome {
        current_version: current_str,
        latest_version: resolved.version_str,
        update_available: true,
        action: "downloaded".into(),
    })
}

/// Automatically polls GitHub Releases CDN every 30 minutes (after a 20s startup settle)
/// and installs verified updates silently in the background — even when manager lock is active.
pub fn spawn_auto_updater_loop(vault: VaultHandle) {
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            ensure_windows_autostart();
            if let Err(err) = check_and_apply_update(&vault).await {
                eprintln!("[BOOM TEAM Updater] check skipped: {err}");
            }
            tokio::time::sleep(Duration::from_secs(30 * 60)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{matches_platform_asset_name, parse_semver, sha256_hex};

    #[test]
    fn parses_agent_release_tags_and_plain_semver() {
        assert_eq!(parse_semver("agent-v1.2.0"), Some((1, 2, 0)));
        assert_eq!(parse_semver("v1.1.6"), Some((1, 1, 6)));
        assert_eq!(parse_semver("2.0.3-rc1"), Some((2, 0, 3)));
        assert!(parse_semver("agent-v1.2.0") > parse_semver("1.1.6"));
        assert_eq!(parse_semver(""), None);
    }

    #[test]
    fn sha256_matches_known_vector() {
        assert_eq!(
            sha256_hex(b"boom-team"),
            "7d863992ca07741a2bb7be6927d9e59c7224d23c1a2e4d8987ccfb0f012d4298"
        );
    }

    #[test]
    fn matches_expected_platform_installer_extension() {
        if cfg!(windows) {
            assert!(matches_platform_asset_name("BOOM-TEAM_1.2.0_x64-setup.exe"));
            assert!(!matches_platform_asset_name("uninstall.exe"));
        } else if cfg!(target_os = "macos") {
            assert!(matches_platform_asset_name("BOOM-TEAM_1.2.0_universal.dmg"));
        } else {
            assert!(matches_platform_asset_name("BOOM-TEAM_1.2.0_amd64.AppImage"));
        }
    }
}
