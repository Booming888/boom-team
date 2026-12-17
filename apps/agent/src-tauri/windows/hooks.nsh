; Tauri invokes this hook before removing installed files and registry values.
; The x64 per-user agent writes HKCU\Software\BOOMTEAM\AdminPasswordHash.

!macro NSIS_HOOK_PREUNINSTALL
  SetRegView 64
  StrCpy $0 ""
  ReadRegStr $0 HKCU "Software\BOOMTEAM" "AdminPasswordHash"
  StrCmp $0 "" 0 boom_have_password_hash
  ; Existing installs stored the same org-policy hash under this legacy value.
  ReadRegStr $0 HKCU "Software\BOOMTECH\BOOMTEAM" "LockHash"
  StrCmp $0 "" boom_uninstall_allowed
  boom_have_password_hash:

  ; A protected uninstall must be interactive; never treat silent/update mode as authorization.
  IfSilent boom_uninstall_blocked
  ; nsExec::ExecToStack pushes the output first, then the process exit code.
  nsExec::ExecToStack 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$ErrorActionPreference=''Stop''; $h = [string](Get-ItemProperty -Path HKCU:\Software\BOOMTEAM -Name AdminPasswordHash -ErrorAction SilentlyContinue).AdminPasswordHash; if (-not $h) { $h = [string](Get-ItemProperty -Path HKCU:\Software\BOOMTECH\BOOMTEAM -Name LockHash -ErrorAction SilentlyContinue).LockHash }; if (-not $h) { exit 1 }; Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $f = New-Object System.Windows.Forms.Form; $f.Text = ''BOOM TEAM Manager Lock''; $f.Size = New-Object System.Drawing.Size(380,180); $f.StartPosition = ''CenterScreen''; $f.TopMost = $true; $f.FormBorderStyle = ''FixedDialog''; $f.MaximizeBox = $false; $f.MinimizeBox = $false; $l = New-Object System.Windows.Forms.Label; $l.Text = ''Enter Manager Password to uninstall BOOM TEAM:''; $l.Location = New-Object System.Drawing.Point(16,16); $l.Size = New-Object System.Drawing.Size(330,22); $f.Controls.Add($l); $tb = New-Object System.Windows.Forms.TextBox; $tb.UseSystemPasswordChar = $true; $tb.Location = New-Object System.Drawing.Point(16,46); $tb.Size = New-Object System.Drawing.Size(330,24); $f.Controls.Add($tb); $ok = New-Object System.Windows.Forms.Button; $ok.Text = ''Unlock & Uninstall''; $ok.DialogResult = [System.Windows.Forms.DialogResult]::OK; $ok.Location = New-Object System.Drawing.Point(196,90); $ok.Size = New-Object System.Drawing.Size(150,30); $f.AcceptButton = $ok; $f.Controls.Add($ok); $cancel = New-Object System.Windows.Forms.Button; $cancel.Text = ''Cancel''; $cancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel; $cancel.Location = New-Object System.Drawing.Point(16,90); $cancel.Size = New-Object System.Drawing.Size(100,30); $f.CancelButton = $cancel; $f.Controls.Add($cancel); if ($f.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { exit 1 }; $sha = [System.Security.Cryptography.SHA256]::Create(); $bytes = [System.Text.Encoding]::UTF8.GetBytes(''boomteam-agent-lock-v1:'' + $tb.Text.Trim()); $calc = ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace ''-'','''').ToLowerInvariant(); if ($calc -eq $h.Trim().ToLowerInvariant()) { exit 0 } else { exit 1 }"'
  Pop $2 ; stdout
  Pop $1 ; exit code
  StrCmp $1 "0" boom_uninstall_allowed
  boom_uninstall_blocked:
    MessageBox MB_ICONSTOP|MB_OK "Uninstall blocked: Manager password is required to remove BOOM TEAM."
    Abort

  boom_uninstall_allowed:
!macroend
