# Genera versiones web de las imágenes de marca.
# Originales: assets-originales/  ->  Salida: public/img/
# Uso: powershell -ExecutionPolicy Bypass -File scripts/optimize-images.ps1

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$src  = Join-Path $root "assets-originales"
$dst  = Join-Path $root "public\img"

function Resize-Image($inPath, $outPath, $maxWidth, $format, $quality) {
  $img = [System.Drawing.Image]::FromFile($inPath)
  try {
    $w = [Math]::Min($maxWidth, $img.Width)
    $h = [int]($img.Height * $w / $img.Width)
    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    if ($format -eq "jpeg") { $g.Clear([System.Drawing.Color]::White) }
    $g.DrawImage($img, 0, 0, $w, $h)
    $g.Dispose()
    if ($format -eq "jpeg") {
      $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
      $params = New-Object System.Drawing.Imaging.EncoderParameters(1)
      $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$quality)
      $bmp.Save($outPath, $codec, $params)
    } else {
      $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    }
    $bmp.Dispose()
  } finally { $img.Dispose() }
}

# Fotos del salón: 1920 px de ancho, JPEG calidad 80
1..3 | ForEach-Object {
  Resize-Image (Join-Path $src "salon-$_.jpg") (Join-Path $dst "salon-$_.jpg") 1920 "jpeg" 80
}
# Logo completo: 1024 px
Resize-Image (Join-Path $src "logo.jpg") (Join-Path $dst "logo.jpg") 1024 "jpeg" 88
# Mariposas: 1024 px PNG
Resize-Image (Join-Path $src "logo-mariposa-perla.png")  (Join-Path $dst "logo-mariposa-perla.png")  1024 "png" 0
Resize-Image (Join-Path $src "logo-mariposa-dorada.png") (Join-Path $dst "logo-mariposa-dorada.png") 1024 "png" 0

Get-ChildItem $dst -File | Where-Object { $_.Name -ne ".gitkeep" } | ForEach-Object {
  "{0}  {1:N0} KB" -f $_.Name, ($_.Length / 1KB)
}
