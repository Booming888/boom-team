; Tauri invokes NSIS_HOOK_PREUNINSTALL before removing installed files and registry values.
; BOOM TEAM mirrors the org manager lock SHA-256 hash to:
;   1) HKCU\Software\BOOMTEAM\AdminPasswordHash
;   2) HKCU\Software\BOOMTECH\BOOMTEAM\LockHash
;   3) %USERPROFILE%\.pulselite\admin_lock.hash
;   4) %ProgramData%\BOOMTEAM\admin_lock.hash (shared across standard & elevated accounts)

!macro NSIS_HOOK_PREUNINSTALL
  SetRegView 64
  StrCpy $0 ""
  ReadRegStr $0 HKCU "Software\BOOMTEAM" "AdminPasswordHash"
  StrCmp $0 "" 0 boom_have_password_hash
  ReadRegStr $0 HKCU "Software\BOOMTECH\BOOMTEAM" "LockHash"
  StrCmp $0 "" 0 boom_have_password_hash
  IfFileExists "$PROFILE\.pulselite\admin_lock.hash" boom_have_password_hash
  ReadEnvStr $R0 "ProgramData"
  StrCmp $R0 "" boom_uninstall_allowed
  IfFileExists "$R0\BOOMTEAM\admin_lock.hash" boom_have_password_hash
  Goto boom_uninstall_allowed

  boom_have_password_hash:
  ; Protected uninstall must be interactive; block silent CLI / winget / /S bypasses.
  IfSilent boom_uninstall_blocked

  ; Write the verification dialog script line-by-line to $PLUGINSDIR so every NSIS
  ; string stays well under the 1024-byte NSIS_MAX_STRLEN limit with zero quote-escaping bugs.
  InitPluginsDir
  ClearErrors
  FileOpen $R1 "$PLUGINSDIR\boom_unlock.ps1" w
  IfErrors boom_uninstall_blocked
  FileWrite $R1 `$$ErrorActionPreference = 'Stop'$\r$\n`
  FileWrite $R1 `$$h = ''$\r$\n`
  FileWrite $R1 `try { $$h = [string](Get-ItemProperty -Path 'HKCU:\Software\BOOMTEAM' -Name 'AdminPasswordHash' -ErrorAction SilentlyContinue).AdminPasswordHash } catch {}$\r$\n`
  FileWrite $R1 `if (-not $$h) { try { $$h = [string](Get-ItemProperty -Path 'HKCU:\Software\BOOMTECH\BOOMTEAM' -Name 'LockHash' -ErrorAction SilentlyContinue).LockHash } catch {} }$\r$\n`
  FileWrite $R1 `$$files = @("$$env:ProgramData\BOOMTEAM\admin_lock.hash", "$$env:USERPROFILE\.pulselite\admin_lock.hash")$\r$\n`
  FileWrite $R1 `foreach ($$p in $$files) { if (-not $$h -and (Test-Path -LiteralPath $$p)) { try { $$h = (Get-Content -LiteralPath $$p -Raw -ErrorAction SilentlyContinue) } catch {} } }$\r$\n`
  FileWrite $R1 `$$h = if ($$h) { $$h.Trim().ToLowerInvariant() } else { '' }$\r$\n`
  FileWrite $R1 `if (-not $$h) { exit 1 }$\r$\n`
  FileWrite $R1 `Add-Type -AssemblyName System.Windows.Forms$\r$\n`
  FileWrite $R1 `Add-Type -AssemblyName System.Drawing$\r$\n`
  FileWrite $R1 `[System.Windows.Forms.Application]::EnableVisualStyles()$\r$\n`
  FileWrite $R1 `$$f = New-Object System.Windows.Forms.Form$\r$\n`
  FileWrite $R1 `$$f.Text = 'BOOM TEAM Manager Lock'$\r$\n`
  FileWrite $R1 `$$f.Size = New-Object System.Drawing.Size(400, 195)$\r$\n`
  FileWrite $R1 `$$f.StartPosition = 'CenterScreen'$\r$\n`
  FileWrite $R1 `$$f.TopMost = $$true$\r$\n`
  FileWrite $R1 `$$f.FormBorderStyle = 'FixedDialog'$\r$\n`
  FileWrite $R1 `$$f.MaximizeBox = $$false$\r$\n`
  FileWrite $R1 `$$f.MinimizeBox = $$false$\r$\n`
  FileWrite $R1 `$$l = New-Object System.Windows.Forms.Label$\r$\n`
  FileWrite $R1 `$$l.Text = 'Enter Manager Password to uninstall BOOM TEAM:'$\r$\n`
  FileWrite $R1 `$$l.Location = New-Object System.Drawing.Point(16, 18)$\r$\n`
  FileWrite $R1 `$$l.Size = New-Object System.Drawing.Size(350, 22)$\r$\n`
  FileWrite $R1 `$$f.Controls.Add($$l)$\r$\n`
  FileWrite $R1 `$$tb = New-Object System.Windows.Forms.TextBox$\r$\n`
  FileWrite $R1 `$$tb.UseSystemPasswordChar = $$true$\r$\n`
  FileWrite $R1 `$$tb.Location = New-Object System.Drawing.Point(16, 48)$\r$\n`
  FileWrite $R1 `$$tb.Size = New-Object System.Drawing.Size(350, 24)$\r$\n`
  FileWrite $R1 `$$f.Controls.Add($$tb)$\r$\n`
  FileWrite $R1 `$$ok = New-Object System.Windows.Forms.Button$\r$\n`
  FileWrite $R1 `$$ok.Text = 'Unlock & Uninstall'$\r$\n`
  FileWrite $R1 `$$ok.DialogResult = [System.Windows.Forms.DialogResult]::OK$\r$\n`
  FileWrite $R1 `$$ok.Location = New-Object System.Drawing.Point(216, 98)$\r$\n`
  FileWrite $R1 `$$ok.Size = New-Object System.Drawing.Size(150, 32)$\r$\n`
  FileWrite $R1 `$$f.AcceptButton = $$ok$\r$\n`
  FileWrite $R1 `$$f.Controls.Add($$ok)$\r$\n`
  FileWrite $R1 `$$cancel = New-Object System.Windows.Forms.Button$\r$\n`
  FileWrite $R1 `$$cancel.Text = 'Cancel'$\r$\n`
  FileWrite $R1 `$$cancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel$\r$\n`
  FileWrite $R1 `$$cancel.Location = New-Object System.Drawing.Point(16, 98)$\r$\n`
  FileWrite $R1 `$$cancel.Size = New-Object System.Drawing.Size(100, 32)$\r$\n`
  FileWrite $R1 `$$f.CancelButton = $$cancel$\r$\n`
  FileWrite $R1 `$$f.Controls.Add($$cancel)$\r$\n`
  FileWrite $R1 `$$f.Add_Shown({ $$f.Activate(); $$tb.Focus() })$\r$\n`
  FileWrite $R1 `if ($$f.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { exit 1 }$\r$\n`
  FileWrite $R1 `$$sha = [System.Security.Cryptography.SHA256]::Create()$\r$\n`
  FileWrite $R1 `$$bytes = [System.Text.Encoding]::UTF8.GetBytes('boomteam-agent-lock-v1:' + $$tb.Text.Trim())$\r$\n`
  FileWrite $R1 `$$calc = ([System.BitConverter]::ToString($$sha.ComputeHash($$bytes)) -replace '-', '').ToLowerInvariant()$\r$\n`
  FileWrite $R1 `if ($$calc -eq $$h) { exit 0 } else { exit 1 }$\r$\n`
  FileClose $R1

  ; nsExec::ExecToStack pushes stdout first, then exit code on TOP of the LIFO stack.
  nsExec::ExecToStack 'powershell.exe -STA -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$PLUGINSDIR\boom_unlock.ps1"'
  Pop $1 ; exit code (top of stack)
  Pop $2 ; stdout
  Delete "$PLUGINSDIR\boom_unlock.ps1"
  StrCmp $1 "0" boom_uninstall_allowed

  boom_uninstall_blocked:
    ; If Tauri closed the background tracker prior to uninstall, relaunch it before aborting.
    IfFileExists "$INSTDIR\boom-team-agent.exe" 0 +2
      Exec '"$INSTDIR\boom-team-agent.exe"'
    IfFileExists "$INSTDIR\BOOM-TEAM.exe" 0 +2
      Exec '"$INSTDIR\BOOM-TEAM.exe"'
    MessageBox MB_ICONSTOP|MB_OK "Uninstall blocked: Manager password is required to remove BOOM TEAM." /SD IDOK
    Abort

  boom_uninstall_allowed:
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; When a user runs the installer interactively (including reinstalling to fix or re-pair a PC),
  ; mark HKCU so BOOM TEAM opens & focuses the setup/tray window immediately on launch.
  ; Silent background auto-updates (/S) skip this so they stay non-intrusive.
  SetRegView 64
  IfSilent boom_postinstall_done
  WriteRegStr HKCU "Software\BOOMTEAM" "ReopenPairingOnNextLaunch" "1"
  boom_postinstall_done:
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Only runs after an authorized uninstall completes; clean up mirrored lock stores.
  SetRegView 64
  DeleteRegValue HKCU "Software\BOOMTEAM" "AdminPasswordHash"
  DeleteRegValue HKCU "Software\BOOMTECH\BOOMTEAM" "LockHash"
  Delete "$PROFILE\.pulselite\admin_lock.hash"
  ReadEnvStr $R0 "ProgramData"
  StrCmp $R0 "" +2
    Delete "$R0\BOOMTEAM\admin_lock.hash"

  ; On interactive user uninstall (NOT silent background auto-update), flag .pulselite
  ; so reinstalling BOOM TEAM clears the stale pairing token and pops open the Pairing Setup UI.
  IfSilent boom_postuninstall_done
  CreateDirectory "$PROFILE\.pulselite"
  ClearErrors
  FileOpen $R2 "$PROFILE\.pulselite\uninstalled.flag" w
  IfErrors boom_postuninstall_done
  FileWrite $R2 "1"
  FileClose $R2
  boom_postuninstall_done:
!macroend
