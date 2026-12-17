!macro NSIS_HOOK_PREUNINSTALL
  ; Check if the business manager set an anti-uninstall lock hash in HKCU\Software\BOOMTECH\BOOMTEAM\LockHash
  ReadRegStr $0 HKCU "Software\BOOMTECH\BOOMTEAM" "LockHash"
  StrCmp $0 "" boom_uninstall_allowed

  ; Prompt via hidden PowerShell WinForms password dialog and verify SHA-256("boomteam-agent-lock-v1:" + input)
  nsExec::ExecToStack 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$h = (Get-ItemProperty -Path HKCU:\Software\BOOMTECH\BOOMTEAM -Name LockHash -ErrorAction SilentlyContinue).LockHash; if (-not $h) { exit 0 }; Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $f = New-Object System.Windows.Forms.Form; $f.Text = ''BOOM TEAM Manager Lock''; $f.Size = New-Object System.Drawing.Size(360,170); $f.StartPosition = ''CenterScreen''; $f.TopMost = $true; $l = New-Object System.Windows.Forms.Label; $l.Text = ''Enter Manager Password to uninstall BOOM TEAM:''; $l.Location = New-Object System.Drawing.Point(16,16); $l.Size = New-Object System.Drawing.Size(310,22); $f.Controls.Add($l); $tb = New-Object System.Windows.Forms.TextBox; $tb.UseSystemPasswordChar = $true; $tb.Location = New-Object System.Drawing.Point(16,44); $tb.Size = New-Object System.Drawing.Size(310,24); $f.Controls.Add($tb); $ok = New-Object System.Windows.Forms.Button; $ok.Text = ''Unlock & Uninstall''; $ok.DialogResult = [System.Windows.Forms.DialogResult]::OK; $ok.Location = New-Object System.Drawing.Point(176,82); $ok.Size = New-Object System.Drawing.Size(150,30); $f.AcceptButton = $ok; $f.Controls.Add($ok); if ($f.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { exit 1 }; $sha = [System.Security.Cryptography.SHA256]::Create(); $bytes = [System.Text.Encoding]::UTF8.GetBytes(''boomteam-agent-lock-v1:'' + $tb.Text.Trim()); $calc = ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace ''-'','''').ToLowerInvariant(); if ($calc -eq $h.ToLowerInvariant()) { exit 0 } else { exit 1 }"'
  Pop $1
  StrCmp $1 "0" boom_uninstall_allowed
    MessageBox MB_ICONSTOP|MB_OK "Uninstall blocked: Manager password is required to remove BOOM TEAM."
    Abort

  boom_uninstall_allowed:
!macroend
