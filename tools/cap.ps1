param([string]$Out = "C:\Users\ibnus\code\uninstaller\app.png")
Add-Type -AssemblyName System.Drawing
$p = Get-Process purge -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $p) { Write-Output "no purge process"; exit 1 }
$h = $p.MainWindowHandle
if ($h -eq 0) { Write-Output "no main window"; exit 1 }
Add-Type -Namespace G -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
public struct RECT { public int L, T, R, B; }
'@
[void][G.U]::ShowWindow($h, 9)
[void][G.U]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 700
$r = New-Object G.U+RECT; [void][G.U]::GetWindowRect($h, [ref]$r)
$w = $r.R - $r.L; $ht = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap($w, $ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [G.U]::PrintWindow($h, $hdc, 2)
$g.ReleaseHdc($hdc); $g.Dispose()
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$dark=0; $green=0; $tot=0
for($y=0; $y -lt $bmp.Height; $y+=4){ for($x=0; $x -lt $bmp.Width; $x+=4){ $c=$bmp.GetPixel($x,$y); $tot++; if($c.R -lt 25 -and $c.G -lt 30 -and $c.B -lt 45){$dark++}; if($c.G -gt 140 -and $c.R -lt 120 -and $c.B -gt 80 -and $c.B -lt 210){$green++} } }
$bmp.Dispose()
Write-Output ("PrintWindow=" + $ok + " hwnd=" + $h + " rect=" + $r.L + "," + $r.T + "," + $r.R + "," + $r.B + " saved " + $w + "x" + $ht)
Write-Output ("dark={0:P1} green={1:P2}" -f ($dark/$tot), ($green/$tot))