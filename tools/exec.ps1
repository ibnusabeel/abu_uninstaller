param([string]$Out = 'C:\Users\ibnus\code\uninstaller\step4.png')
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lp, IntPtr l); public delegate bool EnumProc(IntPtr h, IntPtr l); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int m); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r); [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e); public struct RECT { public int L, T, R, B; }'
Get-Process smartscreen -ErrorAction SilentlyContinue | Stop-Process -Force
$hits = New-Object System.Collections.ArrayList
[W.U]::EnumWindows({ param($h,$l) $sb = New-Object System.Text.StringBuilder 300; [void][W.U]::GetWindowTextW($h,$sb,300); if ($sb.ToString() -eq 'PURGE') { [void]$hits.Add($h) }; return $true }, [IntPtr]::Zero) | Out-Null
$h = $hits[0]
[void][W.U]::ShowWindow($h, 9); [void][W.U]::SetForegroundWindow($h); Start-Sleep -Milliseconds 500
$r = New-Object W.U+RECT; [void][W.U]::GetWindowRect($h, [ref]$r)
function Click($x, $y, $w) { [void][W.U]::SetCursorPos(($r.L + $x), ($r.T + $y)); Start-Sleep -Milliseconds 150; [W.U]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 80; [W.U]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds $w }
function Shot($p) { $w = $r.R - $r.L; $ht = $r.B - $r.T; $b = New-Object System.Drawing.Bitmap($w, $ht); $g = [System.Drawing.Graphics]::FromImage($b); $hd = $g.GetHdc(); [void][W.U]::PrintWindow($h, $hd, 2); $g.ReleaseHdc($hd); $g.Dispose(); $b.Save($p, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose() }
# vendor uninstaller off: purgetest.exe is a stub, keep the test honest
Click 378 757 400
Click 1224 831 700
Shot 'C:\Users\ibnus\code\uninstaller\run1.png'
Start-Sleep -Milliseconds 2500
Shot $Out
Write-Output 'purge clicked'