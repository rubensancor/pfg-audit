# Installs PFG Audit on this Windows, without admin rights (ADR 0006). The docente pastes in PowerShell:
#   irm https://raw.githubusercontent.com/rubensancor/pfg-audit/main/instalar.ps1 | iex
# Pasting it again reinstalls: the data, in %LOCALAPPDATA%\PFG Audit, is never touched.
#
# Fixed names of each version's files in GitHub Releases (used by this script, instalar.sh, the release workflow
# and the update button; npm run ejecutables builds them):
#   pfg-audit-mac-arm64, pfg-audit-mac-x64, pfg-audit-windows-x64.exe
#
# PFG_AUDIT_DESCARGA: path of a local executable to install instead of downloading one (CI).
#
# ASCII only: Windows PowerShell 5.1 may read it as ANSI. In a script block, and with throw instead of exit,
# so it neither changes nor closes the docente's PowerShell window.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # Invoke-WebRequest is many times slower drawing its progress bar.
  $carpeta = Join-Path $env:LOCALAPPDATA 'Programs\PFG Audit'
  $exe = Join-Path $carpeta 'pfg-audit.exe'

  # A copy already open would lock the file and keep the port with the old version.
  Get-Process pfg-audit -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | ForEach-Object { $_.Kill(); $_.WaitForExit() }
  New-Item -ItemType Directory -Force $carpeta | Out-Null

  if ($env:PFG_AUDIT_DESCARGA) {
    Copy-Item $env:PFG_AUDIT_DESCARGA $exe -Force
  } else {
    Write-Host 'Descargando PFG Audit...'
    # Older Windows PowerShell does not offer TLS 1.2, which GitHub requires.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing 'https://github.com/rubensancor/pfg-audit/releases/latest/download/pfg-audit-windows-x64.exe' -OutFile $exe
  }

  $shell = New-Object -ComObject WScript.Shell
  foreach ($lugar in 'Programs', 'Desktop') {
    $acceso = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath($lugar)) 'PFG Audit.lnk'))
    $acceso.TargetPath = $exe
    $acceso.WorkingDirectory = $carpeta
    $acceso.Save()
  }

  Start-Process $exe
  Write-Host 'PFG Audit ya esta instalado y se abre en tu navegador. Esta en el menu Inicio y en el Escritorio.'
}
