param([string]$Out = 'C:\Users\ibnus\code\uninstaller\step3.png')
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lp, IntPtr l); public delegate bool EnumProc(IntPtr h, IntPtr l); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int m); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r); [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e); public struct RECT { public int L, T, R, B; }'
Get-Process smartscreen -ErrorAction SilentlyContinue | Stop-Process -Force
$hits = New-Object System.Collections.ArrayList
[W.U]::EnumWindows({ param($h,$l) $sb = New-Object System.Text.StringBuilder 300; [void][W.U]::GetWindowTextW($h,$sb,300); if ($sb.ToString() -eq 'PURGE') { [void]$hits.Add($h) }; return $true }, [IntPtr]::Zero) | Out-Null
if ($hits.Count -eq 0) { Write-Output 'no window'; exit 1 }
$h = $hits[0]
[void][W.U]::ShowWindow($h, 9); [void][W.U]::SetForegroundWindow($h); Start-Sleep -Milliseconds 600
$r = New-Object W.U+RECT; [void][W.U]::GetWindowRect($h, [ref]$r)
function Click($x, $y, $w = 600) { [void][W.U]::SetCursorPos(($r.L + $x), ($r.T + $y)); Start-Sleep -Milliseconds 160; [W.U]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 80; [W.U]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds $w }
# search for the disposable app
Click 180 79 300
[System.Windows.Forms.SendKeys]::SendWait('^a')
[System.Windows.Forms.SendKeys]::SendWait('Purge Self')
Start-Sleep -Milliseconds 900
Click 150 145 900
# run the scan
Click 1248 84 3500
$w = $r.R - $r.L; $ht = $r.B - $r.T
$b = New-Object System.Drawing.Bitmap($w, $ht); $g = [System.Drawing.Graphics]::FromImage($b); $hd = $g.GetHdc(); [void][W.U]::PrintWindow($h, $hd, 2); $g.ReleaseHdc($hd); $g.Dispose()
$b.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
Write-Output 'flow done'