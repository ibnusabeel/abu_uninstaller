$ErrorActionPreference = 'Stop'
$root = 'C:\Users\ibnus\code\uninstaller\_fixture'
$inst = Join-Path $root 'purgetmp'
if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path (Join-Path $inst 'plugins') | Out-Null
Set-Content -Path (Join-Path $inst 'purgetest.exe') -Value 'MZ' -Encoding utf8
1..40 | ForEach-Object { Set-Content -Path (Join-Path $inst ('data_' + $_ + '.dat')) -Value ('x' * 2000) -Encoding utf8 }
Set-Content -Path (Join-Path $inst 'plugins\p.dll') -Value 'p' -Encoding utf8
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\PURGE-TEST'
if (Test-Path $key) { Remove-Item $key -Recurse -Force }
New-Item -Path $key -Force | Out-Null
Set-ItemProperty -Path $key -Name DisplayName -Value 'Purge Self Test'
Set-ItemProperty -Path $key -Name DisplayVersion -Value '1.0.0'
Set-ItemProperty -Path $key -Name Publisher -Value 'PurgeSelfTest'
Set-ItemProperty -Path $key -Name InstallLocation -Value $inst
Set-ItemProperty -Path $key -Name UninstallString -Value ('"' + $inst + '\purgetest.exe" /uninstall')
Set-ItemProperty -Path $key -Name EstimatedSize -Value 102400 -Type DWord
Write-Output ('fixture ready: ' + $inst)
