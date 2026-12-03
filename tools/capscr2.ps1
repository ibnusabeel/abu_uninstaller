param([string]$Out = "C:\Users\ibnus\code\uninstaller\final.png")
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type -Namespace G -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
public struct RECT { public int L, T, R, B; }
'@
$p = Get-Process purge -ErrorAction SilentlyContinue | Sort-Object StartTime -Descending | Select-Object -First 1
$h = $p.MainWindowHandle
[void][G.U]::ShowWindow($h, 9)
# HWND_TOPMOST = -1; SWP_NOMOVE|SWP_NOSIZE|SWP_SHOWWINDOW = 0x0002 -bor 0x0001 -bor 0x0040
[void][G.U]::SetWindowPos($h, [IntPtr]::new(-1), 0,0,0,0, 0x0043)
[void][G.U]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 1200
$r = New-Object G.U+RECT; [void][G.U]::GetWindowRect($h, [ref]$r)
$w = $r.R - $r.L; $ht = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap($w, $ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
$g.Dispose()
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$dark=0; $green=0; $bright=0; $tot=0; $colors=@{}
for($y=0; $y -lt $bmp.Height; $y+=3){ for($x=0; $x -lt $bmp.Width; $x+=3){ $c=$bmp.GetPixel($x,$y); $tot++
  if($c.R -lt 25 -and $c.G -lt 30 -and $c.B -lt 45){$dark++}
  if($c.G -gt 140 -and $c.R -lt 120 -and $c.B -gt 80 -and $c.B -lt 210){$green++}
  if($c.R -gt 200 -and $c.G -gt 200 -and $c.B -gt 200){$bright++}
  $k = "" + [int]($c.R/32) + "-" + [int]($c.G/32) + "-" + [int]($c.B/32); $colors[$k]=1 }}
Write-Output ("rect={0},{1} size={2}x{3}" -f $r.L,$r.T,$w,$ht)
Write-Output ("dark={0:P1} green={1:P2} nearWhite={2:P2} buckets={3}" -f ($dark/$tot),($green/$tot),($bright/$tot),$colors.Count)
# back to normal z-order
[void][G.U]::SetWindowPos($h, [IntPtr]::new(-2), 0,0,0,0, 0x0043)
$bmp.Dispose()