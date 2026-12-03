# Rebuilds the disposable Purge Self Test fixture: install dir, AppData,
# LocalAppData and an HKCU uninstall key, so a purge can be proven end to end.
$ErrorActionPreference = 'Stop'
$inst = 'C:\Users\ibnus\purgetmp'
$appdata = Join-Path $env:APPDATA 'PurgeSelfTest'
$local = Join-Path $env:LOCALAPPDATA 'PurgeSelfTest'
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\PURGE-TEST'

New-Item -ItemType Directory -Force -Path (Join-Path $inst 'plugins') | Out-Null
'MZ' | Out-File -Encoding utf8 (Join-Path $inst 'purgetest.exe')
1..40 | ForEach-Object { ('x' * 2000) | Out-File -Encoding utf8 (Join-Path $inst ('data_' + $_ + '.dat')) }
'p' | Out-File -Encoding utf8 (Join-Path $inst 'plugins\p.dll')
New-Item -ItemType Directory -Force -Path $appdata | Out-Null
'cfg' | Out-File -Encoding utf8 (Join-Path $appdata 'config.ini')
New-Item -ItemType Directory -Force -Path $local | Out-Null
'c' | Out-File -Encoding utf8 (Join-Path $local 'cache.bin')
New-Item -Path $key -Force | Out-Null
Set-ItemProperty -Path $key -Name DisplayName -Value 'Purge Self Test'
Set-ItemProperty -Path $key -Name DisplayVersion -Value '1.0.0'
Set-ItemProperty -Path $key -Name Publisher -Value 'PurgeSelfTest'
Set-ItemProperty -Path $key -Name InstallLocation -Value $inst
Set-ItemProperty -Path $key -Name UninstallString -Value ('"' + $inst + '\purgetest.exe" /uninstall')
Set-ItemProperty -Path $key -Name EstimatedSize -Value 102400 -Type DWord
Write-Output 'fixture ready'