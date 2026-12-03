Get-Process purge -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 500
& powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\Users\ibnus\code\uninstaller\tools\fixture.ps1'
Start-Process -FilePath 'C:\Users\ibnus\tmpbin\purge.exe' -WorkingDirectory 'C:\Users\ibnus\tmpbin'
Start-Sleep -Seconds 8
& powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\Users\ibnus\code\uninstaller\tools\flow1.ps1' -Out 'C:\Users\ibnus\code\uninstaller\rel1.png'