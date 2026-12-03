Add-Type -AssemblyName System.Drawing
# stats on CDP page screenshot
$b = [System.Drawing.Bitmap]::FromFile("C:\Users\ibnus\code\uninstaller\ui-shot.png")
"ui-shot: {0}x{1}" -f $b.Width, $b.Height
$dark=0;$green=0;$tot=0;$colors=@{}
for($y=0;$y -lt $b.Height;$y+=3){for($x=0;$x -lt $b.Width;$x+=3){$c=$b.GetPixel($x,$y);$tot++
 if($c.R -lt 25 -and $c.G -lt 30 -and $c.B -lt 45){$dark++}
 if($c.G -gt 120 -and $c.G -gt ($c.R+40) -and $c.B -gt 60){$green++}
 $k="" + [int]($c.R/32) + "-" + [int]($c.G/32) + "-" + [int]($c.B/32); $colors[$k]=1}}
$b.Dispose()
"page dark={0:P1} greenish={1:P2} buckets={2}" -f ($dark/$tot),($green/$tot),$colors.Count
# BitBlt straight from the window DC
Add-Type -Namespace B -Name W -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetWindowDC(IntPtr h);
[DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr dc);
[DllImport("gdi32.dll")] public static extern bool BitBlt(IntPtr dst,int x,int y,int w,int h,IntPtr src,int sx,int sy,int rop);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
public struct RECT { public int L, T, R, B; }
'@
$p = Get-Process purge | Sort-Object StartTime -Descending | Select-Object -First 1
$h = $p.MainWindowHandle
$r = New-Object B.W+RECT; [void][B.W]::GetWindowRect($h,[ref]$r)
$w = $r.R-$r.L; $ht = $r.B-$r.T
$bmp = New-Object System.Drawing.Bitmap($w,$ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc(); $src = [B.W]::GetWindowDC($h)
$ok = [B.W]::BitBlt($hdc,0,0,$w,$ht,$src,0,0,0x00CC0020)
[void][B.W]::ReleaseDC($h,$src); $g.ReleaseHdc($hdc); $g.Dispose()
$bmp.Save("C:\Users\ibnus\code\uninstaller\wnd-blt.png",[System.Drawing.Imaging.ImageFormat]::Png)
$d2=0;$t2=0
for($y=0;$y -lt $ht;$y+=4){for($x=0;$x -lt $w;$x+=4){$c=$bmp.GetPixel($x,$y);$t2++; if($c.R -lt 25 -and $c.G -lt 30 -and $c.B -lt 45){$d2++}}}
"bitblt ok={0} dark={1:P1} size={2}x{3}" -f $ok, ($d2/$t2), $w, $ht
$bmp.Dispose()