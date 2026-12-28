#Requires -Version 5.1
# Genera los iconos de To-do a partir de la geometría del diseño
# (System.Drawing no lee SVG: las figuras se repiten aquí):
#   desktop/build/icon.ico        icono de la app (fondo violeta + casilla + marca)
#   desktop/build/tray-dark.ico   marca blanca, para barra de tareas oscura
#   desktop/build/tray-light.ico  marca gris oscura, para barra de tareas clara
# Uso: powershell -File scripts\make-icon.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\desktop\build'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# Colores del diseño: fondo violeta, casilla blanca y marca recortada en el violeta.
$violet = [System.Drawing.Color]::FromArgb(0x6e, 0x5e, 0xe3)
$white = [System.Drawing.Color]::White
$trayLight = [System.Drawing.Color]::FromArgb(0x1d, 0x1d, 0x1d)
$markWidth = 32.0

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

function New-RoundedRect([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $r
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

# Marca de la casilla (polyline 84,130 114,160 172,102 del SVG), trazo redondeado.
function New-MarkPath([single]$k) {
  return [System.Drawing.PointF[]]@(
    (New-Object System.Drawing.PointF (84 * $k), (130 * $k)),
    (New-Object System.Drawing.PointF (114 * $k), (160 * $k)),
    (New-Object System.Drawing.PointF (172 * $k), (102 * $k)))
}

function New-MarkPen([System.Drawing.Color]$color, [single]$k) {
  $pen = New-Object System.Drawing.Pen -ArgumentList @($color, [single]($markWidth * $k))
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  return $pen
}

function Save-Ico([string]$path, [int[]]$sizes, [scriptblock]$draw) {
  $entries = foreach ($s in $sizes) {
    $k = $s / 256.0
    $bmp = New-Object System.Drawing.Bitmap $s, $s
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    & $draw $bmp $g $k
    $g.Dispose()
    , (ConvertTo-IconEntry $bmp)
    $bmp.Dispose()
  }
  $fs = [System.IO.File]::Create($path)
  $w = New-Object System.IO.BinaryWriter $fs
  try {
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($i = 0; $i -lt $sizes.Count; $i++) {
      $d = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
      $w.Write([byte]$d); $w.Write([byte]$d); $w.Write([byte]0); $w.Write([byte]0)
      $w.Write([uint16]1); $w.Write([uint16]32)
      $w.Write([uint32]$entries[$i].Length); $w.Write([uint32]$offset)
      $offset += $entries[$i].Length
    }
    foreach ($p in $entries) { $w.Write($p) }
  } finally {
    $w.Dispose()
  }
  Write-Host "Icono generado: $path"
}

$appSizes = 16, 20, 24, 32, 40, 48, 64, 128, 256
$traySizes = 16, 20, 24, 32, 40, 48

# Icono de la app: fondo violeta, casilla blanca redondeada y marca en el violeta.
Save-Ico (Join-Path $outDir 'icon.ico') $appSizes {
  param($bmp, $g, $k)
  $g.Clear($violet)
  $rect = New-RoundedRect ([single](40 * $k)) ([single](40 * $k)) ([single](176 * $k)) ([single](176 * $k)) ([single](36 * $k))
  $brush = New-Object System.Drawing.SolidBrush $white
  $g.FillPath($brush, $rect)
  $brush.Dispose(); $rect.Dispose()
  $pen = New-MarkPen $violet $k
  $g.DrawLines($pen, (New-MarkPath $k))
  $pen.Dispose()
}

# Bandeja: solo la marca, monocroma y sobre fondo transparente.
Save-Ico (Join-Path $outDir 'tray-dark.ico') $traySizes {
  param($bmp, $g, $k)
  $g.Clear([System.Drawing.Color]::Transparent)
  $pen = New-MarkPen $white $k
  $g.DrawLines($pen, (New-MarkPath $k))
  $pen.Dispose()
}

Save-Ico (Join-Path $outDir 'tray-light.ico') $traySizes {
  param($bmp, $g, $k)
  $g.Clear([System.Drawing.Color]::Transparent)
  $pen = New-MarkPen $trayLight $k
  $g.DrawLines($pen, (New-MarkPath $k))
  $pen.Dispose()
}
