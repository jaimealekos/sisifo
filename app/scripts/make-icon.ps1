#Requires -Version 5.1
# Genera suite/resources/sisifo.ico a partir de la geometría del diseño
# (System.Drawing no lee SVG: las figuras se repiten aquí). Uso: powershell -File scripts\make-icon.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$sizes = 16, 20, 24, 32, 40, 48, 64, 128, 256
$out = Join-Path $PSScriptRoot '..\suite\resources\sisifo.ico'
# Entrada de icono: PNG para 256 px; DIB de 32 bits (BGRA, filas de abajo arriba,
# más máscara AND vacía) para el resto, que es lo que leen todas las API de Windows.
function ConvertTo-IconEntry([System.Drawing.Bitmap]$bmp) {
  $ms = New-Object System.IO.MemoryStream
  if ($bmp.Width -ge 256) {
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    return ,$ms.ToArray()
  }
  $n = $bmp.Width
  $w = New-Object System.IO.BinaryWriter $ms
  $w.Write([uint32]40); $w.Write([int32]$n); $w.Write([int32](2 * $n))
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]0)
  $w.Write([uint32]0); $w.Write([int32]0); $w.Write([int32]0); $w.Write([uint32]0); $w.Write([uint32]0)
  for ($y = $n - 1; $y -ge 0; $y--) {
    for ($x = 0; $x -lt $n; $x++) {
      $c = $bmp.GetPixel($x, $y)
      $w.Write([byte]$c.B); $w.Write([byte]$c.G); $w.Write([byte]$c.R); $w.Write([byte]$c.A)
    }
  }
  $maskRow = [int]([math]::Ceiling($n / 32.0) * 4)
  $w.Write((New-Object byte[] ($maskRow * $n)))
  $w.Flush()
  return ,$ms.ToArray()
}

$skyColor = [System.Drawing.Color]::FromArgb(0xd9, 0xce, 0xb4)
$groundColor = [System.Drawing.Color]::FromArgb(0x27, 0x23, 0x1d)
$ballColor = [System.Drawing.Color]::FromArgb(0xd6, 0x3a, 0x20)
$rimColor = [System.Drawing.Color]::FromArgb(0xf2, 0xee, 0xe5)
$share = 0.96 # parte del lienzo que ocupa el disco con su ribete; el resto es transparente
$rimShare = 0.03 # grosor del ribete, en partes del lienzo

function New-SmoothGraphics([System.Drawing.Bitmap]$bmp) {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  return $g
}

$pngs = foreach ($s in $sizes) {
  $outer = $s * $share
  # El ribete nunca es más fino que 1 px.
  $inner = $outer - 2 * [math]::Max($s * $rimShare, 1)
  $k = $inner / 100.0
  $o = ($s - $inner) / 2
  # El dibujo se pinta en un lienzo opaco y el disco lo usa como relleno: así el borde queda
  # suavizado contra transparente (el recorte de System.Drawing no suaviza).
  $art = New-Object System.Drawing.Bitmap $s, $s
  $g = New-SmoothGraphics $art
  $g.Clear($skyColor)
  $g.TranslateTransform([single]($o + 50 * $k), [single]($o + 58 * $k))
  $g.RotateTransform([single]-32.66)
  $g.ScaleTransform([single]$k, [single]$k)
  $ground = New-Object System.Drawing.SolidBrush $groundColor
  $g.FillRectangle($ground, [single]-100, [single]0, [single]200, [single]100)
  $ball = New-Object System.Drawing.SolidBrush $ballColor
  $g.FillEllipse($ball, [single]8.75, [single]-27, [single]27, [single]27)
  $ground.Dispose()
  $ball.Dispose()
  $g.Dispose()

  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = New-SmoothGraphics $bmp
  $rim = New-Object System.Drawing.SolidBrush $rimColor
  $g.FillEllipse($rim, [single](($s - $outer) / 2), [single](($s - $outer) / 2), [single]$outer, [single]$outer)
  $rim.Dispose()
  $brush = New-Object System.Drawing.TextureBrush $art
  $g.FillEllipse($brush, [single]$o, [single]$o, [single]$inner, [single]$inner)
  $brush.Dispose()
  $g.Dispose()
  $art.Dispose()
  , (ConvertTo-IconEntry $bmp)
  $bmp.Dispose()
}
$fs = [System.IO.File]::Create($out)
$w = New-Object System.IO.BinaryWriter $fs
try {
  $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  for ($i = 0; $i -lt $sizes.Count; $i++) {
    $d = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
    $w.Write([byte]$d); $w.Write([byte]$d); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([uint16]1); $w.Write([uint16]32)
    $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$offset)
    $offset += $pngs[$i].Length
  }
  foreach ($p in $pngs) { $w.Write($p) }
} finally {
  $w.Dispose()
}
Write-Host "Icono generado: $out"
