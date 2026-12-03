Add-Type -AssemblyName System.Drawing
$spec = Get-Content -Raw -Encoding UTF8 'C:\Users\ibnus\code\uninstaller\promo\_spec.json' | ConvertFrom-Json
$results = @()
foreach ($s in $spec) {
  $size = [single]$s.size
  $style = if ($s.bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
  $fam = New-Object System.Drawing.FontFamily($s.family)
  $font = New-Object System.Drawing.Font($fam, $size, $style, [System.Drawing.GraphicsUnit]::Pixel)
  $tmp = New-Object System.Drawing.Bitmap 8, 8
  $mg = [System.Drawing.Graphics]::FromImage($tmp)
  $mg.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $sf = [System.Drawing.StringFormat]::GenericTypographic
  $m = $mg.MeasureString($s.text, $font, [System.Drawing.PointF]::new(0,0), $sf)
  $mg.Dispose(); $tmp.Dispose()
  $pad = [int][math]::Ceiling($size * 0.4)
  $w = [int][math]::Ceiling($m.Width) + $pad * 2
  $h = [int][math]::Ceiling($m.Height) + $pad * 2
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $col = [System.Drawing.ColorTranslator]::FromHtml($s.color)
  $brush = New-Object System.Drawing.SolidBrush($col)
  $g.DrawString($s.text, $font, $brush, [single]$pad, [single]$pad, $sf)
  $g.Dispose(); $brush.Dispose()
  $bmp.Save($s.out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose(); $font.Dispose(); $fam.Dispose()
  $results += ('{0}|{1}|{2}|{3}' -f $s.id, $w, $h, $pad)
}
$results -join "`n" | Out-File -Encoding utf8 'C:\Users\ibnus\code\uninstaller\promo\_spec.result.txt'
'RENDERED ' + $results.Count