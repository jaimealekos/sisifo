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

$ballColor = [System.Drawing.Color]::FromArgb(0x2f, 0x6f, 0x9b)
$ridgeColor = [System.Drawing.Color]::FromArgb(0xf2, 0xee, 0xe5)
$share = 0.96 # parte del lienzo que ocupa la bola; el resto es transparente

function New-SmoothGraphics([System.Drawing.Bitmap]$bmp) {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  return $g
}

$pngs = foreach ($s in $sizes) {
  $k = $s * $share / 100.0
  $o = ($s - 100 * $k) / 2
  # El dibujo se pinta en un lienzo opaco y la bola lo usa como relleno: así el borde queda
  # suavizado contra transparente (el recorte de System.Drawing no suaviza).
  $art = New-Object System.Drawing.Bitmap $s, $s
  $g = New-SmoothGraphics $art
  $g.Clear($ballColor)
  # La franja del monte nunca es más fina que 1,6 px.
  $pen = New-Object System.Drawing.Pen $ridgeColor, ([single][math]::Max(8 * $k, 1.6))
  $pen.LineJoin = 'Miter'
  $ridge = [System.Drawing.PointF[]]@(
    foreach ($p in @(-6, 88), @(40, 32), @(58, 56), @(70, 43), @(108, 88)) {
      New-Object System.Drawing.PointF ($o + $p[0] * $k), ($o + $p[1] * $k)
    })
  $g.DrawLines($pen, $ridge)
  $pen.Dispose()
  $g.Dispose()

  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = New-SmoothGraphics $bmp
  $brush = New-Object System.Drawing.TextureBrush $art
  $g.FillEllipse($brush, [single]$o, [single]$o, [single](100 * $k), [single](100 * $k))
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
