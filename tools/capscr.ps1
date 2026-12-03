param([string]$Out = "C:\Users\ibnus\code\uninstaller\screen.png")
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
$p = Get-Process purge -ErrorAction SilentlyContinue | Select-Object -First 1
Add-Type -Namespace G -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
public struct RECT { public int L, T, R, B; }
'@
[void][G.U]::ShowWindow($p.MainWindowHandle, 9)
[void][G.U]::SetForegroundWindow($p.MainWindowHandle)
Start-Sleep -Milliseconds 900
$r = New-Object G.U+RECT; [void][G.U]::GetWindowRect($p.MainWindowHandle, [ref]$r)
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
  if($c.R -gt 180 -and $c.G -gt 180 -and $c.B -gt 180){$bright++}
  $k = "" + [int]($c.R/32) + "-" + [int]($c.G/32) + "-" + [int]($c.B/32); $colors[$k]=1 }}
$bmp.Dispose()
Write-Output ("region={0},{1} size={2}x{3} sampled={4}" -f $r.L,$r.T,$w,$ht,$tot)
Write-Output ("dark={0:P1} green={1:P2} bright={2:P2} distinctBuckets={3}" -f ($dark/$tot),($green/$tot),($bright/$tot),$colors.Count)