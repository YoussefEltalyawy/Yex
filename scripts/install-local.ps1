# Reinstalls the freshly built YEX into the existing install location and relaunches it.
$ErrorActionPreference = "Stop"
$setup = Get-ChildItem "$PSScriptRoot\..\target\release\bundle\nsis\*-setup.exe" | Sort-Object LastWriteTime | Select-Object -Last 1
$key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\YEX"
$dir = if (Test-Path $key) { (Get-ItemProperty $key).InstallLocation.Trim('"') } else { "$env:LOCALAPPDATA\YEX" }
Get-Process yex-mcp -ErrorAction SilentlyContinue | ForEach-Object { $_.Kill() }
Get-Process yex -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null; Start-Sleep 2; if (!$_.HasExited) { $_.Kill() } }
$p = Start-Process -FilePath $setup.FullName -ArgumentList "/S", "/D=$dir" -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "installer failed ($($p.ExitCode))" }
Start-Process -FilePath (Join-Path $dir "yex.exe")
Write-Host "YEX updated in $dir and relaunched"
