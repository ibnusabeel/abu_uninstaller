param([string]$Out = 'C:\Users\ibnus\code\uninstaller\app.png', [string]$Title = 'PURGE')
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lp, IntPtr l); public delegate bool EnumProc(IntPtr h, IntPtr l); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int m); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder s, int m); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); public struct RECT { public int L, T, R, B; }'
$hits = New-Object System.Collections.ArrayList
[W.U]::EnumWindows({ param($h,$l) $sb = New-Object System.Text.StringBuilder 300; [void][W.U]::GetWindowTextW($h,$sb,300); if ($sb.ToString() -like ('*' + $Title + '*')) { [void]$hits.Add($h) }; return $true }, [IntPtr]::Zero) | Out-Null
if ($hits.Count -eq 0) { Write-Output 'no window'; exit 1 }
$h = $hits[0]
[void][W.U]::ShowWindow($h, 9)
[void][W.U]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 600
$r = New-Object W.U+RECT
[void][W.U]::GetWindowRect($h, [ref]$r)
$w = $r.R - $r.L; $ht = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap($w, $ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [W.U]::PrintWindow($h, $hdc, 2)
$g.ReleaseHdc($hdc)
$g.Dispose()
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
Write-Output ('PrintWindow=' + $ok + ' rect=' + $r.L + ',' + $r.T + ',' + $r.R + ',' + $r.B + ' saved ' + $w + 'x' + $ht)