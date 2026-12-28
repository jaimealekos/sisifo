#Requires -Version 5.1
<#
  Compila Sísifo con Gmail, Memento, Codice y To-do en C:\sisifo\build\sisifo-suite y lo despliega en
  C:\sisifo\apps\sisifo.

  F: es una unidad de red: Windows no ejecuta binarios nativos (vite, esbuild, electron)
  desde ahí. Este script copia el repositorio entero (suite, apps y suite-ui) a C:, instala las dependencias de
  cada paquete (si el hash del lock cambió), compila los renderers de las apps, el rail y
  el proceso principal, pasa las pruebas, empaqueta Electron (win-unpacked) y lo despliega.
  Termina con código ≠ 0 si algún paso falla, diciendo cuál.

  Uso:  powershell -ExecutionPolicy Bypass -File scripts\build.ps1 [-SoloCompilar] [-Instalador]
        -SoloCompilar: compila y empaqueta, pero no toca C:\sisifo\apps\sisifo.
        -Instalador: además, crea el instalador de Windows en suite\out\installer.
#>

[CmdletBinding()]
param(
  [switch]$SoloCompilar,
  [switch]$Instalador
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
# Espejo del repositorio: suite\, gmail\, memento\, codice\, todo\ y suite-ui\ cuelgan de aquí.
$TargetRoot = 'C:\sisifo\build\sisifo-suite'
$SuiteDir = Join-Path $TargetRoot 'suite'
# Copia de uso diario; el despliegue anterior queda en `sisifo.prev`. Los datos de usuario
# viven en `datos\` dentro de la carpeta de uso (portátiles): el despliegue no los toca
# (robocopy /XD, tampoco lo que deja una restauración) y la copia en `sisifo.prev` los incluye como respaldo.
$InstallDir = 'C:\sisifo\apps\sisifo'
$PrevDir = 'C:\sisifo\apps\sisifo.prev'
# Espera al cierre ordenado («--quit») de Sísifo antes de abortar el despliegue.
$SisifoQuitTimeoutSeconds = 30
$SisifoQuitPollMs = 500

function Write-Step([string]$Message) {
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Stop-Failed([string]$Step, [string]$Detail) {
  throw "El paso «$Step» falló. $Detail"
}

# robocopy devuelve 0-7 como éxito (bits de copiado/extra); >=8 es error. Se limita a
# 2 reintentos con 2 s de espera (por defecto son 1 000 000 y 30 s). Si falla, se
# muestran las últimas líneas de su salida para saber por qué.
function Invoke-Robocopy([string[]]$RoboArgs, [string]$Step) {
  $output = & robocopy @RoboArgs @('/R:2', '/W:2')
  $code = $LASTEXITCODE
  if ($code -ge 8) {
    $tail = @($output | Select-Object -Last 15)
    Stop-Failed $Step "robocopy salió con código $code.`n$($tail -join "`n")"
  }
}

function Invoke-Npm([string]$Directory, [string[]]$NpmArgs, [string]$Step) {
  Push-Location $Directory
  try {
    & npm.cmd @NpmArgs
    if ($LASTEXITCODE -ne 0) { Stop-Failed $Step "código de salida $LASTEXITCODE." }
  } finally {
    Pop-Location
  }
}

function Assert-Path([string]$Path, [string]$Step, [string]$Detail) {
  if (-not (Test-Path $Path)) { Stop-Failed $Step $Detail }
}

function Copy-Renderer([string]$From, [string]$To, [string]$Step) {
  Assert-Path (Join-Path $From 'index.html') $Step "no se encontró $From\index.html."
  Invoke-Robocopy @($From, $To, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS') $Step
}

function Copy-Assets([string]$From, [string]$To, [string]$Step) {
  Assert-Path $From $Step "no se encontró $From."
  Invoke-Robocopy @($From, $To, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS') $Step
}

function Copy-File([string]$From, [string]$To, [string]$Step) {
  Assert-Path $From $Step "no se encontró $From."
  $parent = Split-Path -Parent $To
  New-Item -ItemType Directory -Force -Path $parent | Out-Null
  Copy-Item -Path $From -Destination $To -Force
}

function Get-PackageField([string]$File, [string]$Section, [string]$Field) {
  Assert-Path $File 'comprobación de versiones' "no se encontró $File."
  $json = Get-Content -Raw $File | ConvertFrom-Json
  $value = $json.$Section.$Field
  if ($null -eq $value) { Stop-Failed 'comprobación de versiones' "$File no declara $Section.$Field." }
  return [string]$value
}

function Assert-SameVersion([string]$Name, [string[]]$Files, [string]$Section, [string]$Field) {
  $found = @()
  foreach ($file in $Files) { $found += (Get-PackageField $file $Section $Field) }
  $distinct = @($found | Select-Object -Unique)
  if ($distinct.Count -gt 1) {
    $pairs = @()
    for ($i = 0; $i -lt $Files.Count; $i++) { $pairs += "$($Files[$i]) → $($found[$i])" }
    Stop-Failed "versión de $Name" "no coinciden: $($pairs -join '; ')."
  }
}

# Rutas de los Sisifo.exe en ejecución cuya ruta cae dentro de $Folder. Los de ruta
# ilegible solo se avisan: no se puede saber si viven en la carpeta que se va a reemplazar.
function Get-SisifoRunning([string]$Folder) {
  $target = [System.IO.Path]::GetFullPath($Folder)
  $running = @()
  foreach ($process in @(Get-Process -Name 'Sisifo' -ErrorAction SilentlyContinue)) {
    $path = $null
    try { $path = $process.Path } catch { $path = $null }
    if ($null -eq $path) {
      Write-Host "==> Aviso: no se pudo leer la ruta del proceso Sisifo (PID $($process.Id)); puede que esté abierto desde $target." -ForegroundColor Yellow
      continue
    }
    $full = [System.IO.Path]::GetFullPath($path)
    if ($full.StartsWith($target, [System.StringComparison]::OrdinalIgnoreCase)) {
      $running += $full
    }
  }
  return $running
}

# Si Sísifo.exe se ejecuta desde la carpeta de instalación, no se puede reemplazar (EBUSY).
# Se le pide el cierre ordenado con «--quit» y se espera hasta 30 s; solo si sigue abierto
# se para la compilación, para que lo cierre el usuario.
function Assert-SisifoClosed([string]$Folder) {
  $running = @(Get-SisifoRunning $Folder)
  if ($running.Count -eq 0) { return }

  $exe = Join-Path $Folder 'Sisifo.exe'
  if (Test-Path $exe) {
    Write-Host "==> Sísifo está abierto ($($running[0])); se le pide que se cierre con «--quit»" -ForegroundColor Yellow
    try {
      Start-Process -FilePath $exe -ArgumentList '--quit' | Out-Null
    } catch {
      Write-Host "==> Aviso: no se pudo lanzar «$exe --quit»: $($_.Exception.Message)" -ForegroundColor Yellow
    }
    $deadline = (Get-Date).AddSeconds($SisifoQuitTimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds $SisifoQuitPollMs
      if (@(Get-SisifoRunning $Folder).Count -eq 0) {
        Write-Host '==> Sísifo se cerró.' -ForegroundColor Green
        return
      }
    }
  }

  Stop-Failed 'despliegue' "Sísifo está abierto ($($running[0])). Ciérralo (bandeja → Salir) y vuelve a compilar; no se cierra por ti."
}

# --- 1. Comprobaciones -------------------------------------------------------

Write-Step 'Comprobando que las copias compartidas son idénticas'
Push-Location $RepoRoot
try {
  & node (Join-Path $PSScriptRoot 'check-copies.mjs') $RepoRoot
  if ($LASTEXITCODE -ne 0) {
    Stop-Failed 'comprobación de copias' 'alguna copia difiere de su canónica: genera de nuevo las copias desde el fichero canónico.'
  }
} finally {
  Pop-Location
}

Write-Step 'Comprobando las versiones de Electron y React de las apps y la suite'
Assert-SameVersion 'Electron' @(
  (Join-Path $RepoRoot 'suite\package.json'),
  (Join-Path $RepoRoot 'gmail\desktop\package.json'),
  (Join-Path $RepoRoot 'memento\desktop\package.json'),
  (Join-Path $RepoRoot 'codice\desktop\package.json'),
  (Join-Path $RepoRoot 'todo\desktop\package.json'),
  (Join-Path $RepoRoot 'contactos\desktop\package.json')
) 'devDependencies' 'electron'
Assert-SameVersion 'React' @(
  (Join-Path $RepoRoot 'gmail\app\package.json'),
  (Join-Path $RepoRoot 'memento\app\package.json'),
  (Join-Path $RepoRoot 'codice\app\package.json'),
  (Join-Path $RepoRoot 'todo\app\package.json'),
  (Join-Path $RepoRoot 'contactos\app\package.json'),
  (Join-Path $RepoRoot 'suite\rail\package.json')
) 'dependencies' 'react'

Write-Step 'Comprobando el icono de Sísifo'
Assert-Path (Join-Path $RepoRoot 'suite\resources\sisifo.ico') 'comprobación del icono' 'falta suite\resources\sisifo.ico. Genéralo con scripts\make-icon.ps1 (powershell -File scripts\make-icon.ps1).'

Write-Step 'Calculando qué copiar e instalar'
$planRaw = & node (Join-Path $PSScriptRoot 'build-plan.mjs') $RepoRoot $TargetRoot
if ($LASTEXITCODE -ne 0) { Stop-Failed 'planificación de la compilación' "build-plan.mjs salió con código $LASTEXITCODE." }
$plan = ($planRaw -join "`n") | ConvertFrom-Json

# --- 2. Copia del repositorio a C: ------------------------------------------

foreach ($job in $plan.copyJobs) {
  Write-Step "Copiando $($job.name) a $($job.target) (sin node_modules, .git, out ni dist)"
  Invoke-Robocopy (@($job.source, $job.target, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/XD') + @($job.excludes)) "copia de $($job.name)"
}

# --- 3. versions.json --------------------------------------------------------

Write-Step 'Escribiendo versions.json'
$versionsFile = Join-Path $SuiteDir 'out\versions.json'
& node (Join-Path $PSScriptRoot 'versions.mjs') $versionsFile $RepoRoot
if ($LASTEXITCODE -ne 0) { Stop-Failed 'escritura de versions.json' "versions.mjs salió con código $LASTEXITCODE." }

# --- 4. Dependencias (npm ci solo si cambió el lock) -------------------------

foreach ($package in $plan.packages) {
  $directory = Join-Path $TargetRoot ($package -replace '/', '\')
  $lock = Join-Path $directory 'package-lock.json'
  $nodeModules = Join-Path $directory 'node_modules'
  $stamp = Join-Path $nodeModules '.sisifo-lock.sha256'
  if (Test-Path $lock) {
    # Reutiliza node_modules si el lock no cambió: npm ci borra y reinstala todo cada vez.
    $hash = (Get-FileHash -Algorithm SHA256 -Path $lock).Hash
    $unchanged = (Test-Path $nodeModules) -and (Test-Path $stamp) -and ((Get-Content -Raw $stamp).Trim() -eq $hash)
    if ($unchanged) {
      Write-Step "Dependencias de $package al día"
      continue
    }
    Write-Step "Instalando dependencias de $package (npm ci)"
    Invoke-Npm $directory @('ci', '--no-audit', '--no-fund') "${package}: npm ci"
    Set-Content -Path $stamp -Value $hash -Encoding utf8
  } else {
    Write-Step "Instalando dependencias de $package (npm install, sin package-lock.json)"
    Invoke-Npm $directory @('install', '--no-audit', '--no-fund') "${package}: npm install"
  }
}

# --- 5. Renderers y preloads de las apps ------------------------------------

foreach ($app in @('gmail', 'memento', 'codice', 'todo', 'contactos')) {
  $desktop = Join-Path $TargetRoot "$app\desktop"
  $appDir = Join-Path $SuiteDir "out\apps\$app"
  Write-Step "Compilando el renderer y el preload de $app"
  Invoke-Npm $desktop @('run', 'build:renderer') "${app}: build:renderer"
  Invoke-Npm $desktop @('run', 'build:main') "${app}: build:main"
  Write-Step "Copiando la salida de $app a $appDir"
  Copy-Renderer (Join-Path $desktop 'out\renderer') (Join-Path $appDir 'renderer') "${app}: renderer"
  Copy-File (Join-Path $desktop 'out\main\preload.cjs') (Join-Path $appDir 'preload.cjs') "${app}: preload"
  Copy-Assets (Join-Path $desktop 'build') (Join-Path $appDir 'assets') "${app}: assets"
}

# --- 6. Rail -----------------------------------------------------------------

Write-Step 'Compilando el rail (vite build)'
Invoke-Npm (Join-Path $SuiteDir 'rail') @('run', 'build') 'rail: vite build'

# --- 7. Proceso principal de Sísifo -----------------------------------------

Write-Step 'Compilando el proceso principal de Sísifo (vite build)'
Invoke-Npm $SuiteDir @('run', 'build:main') 'suite: vite build'

# --- 8. Pruebas --------------------------------------------------------------

Write-Step 'Pasando las pruebas de la suite, el rail, Gmail, Memento, Codice, To-do y Contactos'
Invoke-Npm $SuiteDir @('test') 'pruebas de la suite'
Invoke-Npm (Join-Path $SuiteDir 'rail') @('test') 'pruebas del rail'
Invoke-Npm (Join-Path $TargetRoot 'gmail\desktop') @('test') 'pruebas de Gmail (desktop)'
Invoke-Npm (Join-Path $TargetRoot 'gmail\app') @('test') 'pruebas de Gmail (interfaz)'
Invoke-Npm (Join-Path $TargetRoot 'memento\desktop') @('test') 'pruebas de Memento'
Invoke-Npm (Join-Path $TargetRoot 'codice\desktop') @('test') 'pruebas de Codice'
Invoke-Npm (Join-Path $TargetRoot 'todo\desktop') @('test') 'pruebas de To-do'
Invoke-Npm (Join-Path $TargetRoot 'contactos\core') @('test') 'pruebas de Contactos (motor)'
Invoke-Npm (Join-Path $TargetRoot 'contactos\app') @('test') 'pruebas de Contactos (interfaz)'
Invoke-Npm (Join-Path $TargetRoot 'contactos\desktop') @('test') 'pruebas de Contactos (escritorio)'

# --- 9. Empaquetado ----------------------------------------------------------

Write-Step 'Empaquetando Electron (electron-builder --win --x64 --dir)'
$outDir = Join-Path $SuiteDir 'out\desktop'
Invoke-Npm $SuiteDir @('run', 'package', '--', "--config.directories.output=$outDir") 'suite: electron-builder'
$winUnpacked = Join-Path $outDir 'win-unpacked'
$exe = Join-Path $winUnpacked 'Sisifo.exe'
Assert-Path $exe 'empaquetado' "no se encontró $exe tras empaquetar."

if ($Instalador) {
  Write-Step 'Creando el instalador (electron-builder, NSIS)'
  $installerDir = Join-Path $SuiteDir 'out\installer'
  Invoke-Npm $SuiteDir @('run', 'package:installer', '--', '--prepackaged', $winUnpacked, "--config.directories.output=$installerDir") 'suite: instalador'
  $installerExe = @(Get-ChildItem $installerDir -Filter 'Sisifo-*-instalador.exe' -ErrorAction SilentlyContinue)
  if ($installerExe.Count -eq 0) { Stop-Failed 'instalador' "no se encontró el instalador en $installerDir." }
  Write-Host "Instalador: $($installerExe[0].FullName)"
}

if ($SoloCompilar) {
  Write-Host ''
  Write-Host 'Compilación terminada (sin desplegar).' -ForegroundColor Green
  Write-Host "Ejecutable: $exe"
  Write-Host 'versions.json:'
  Get-Content -Raw $versionsFile
  exit 0
}

# --- 10. Despliegue ----------------------------------------------------------

Write-Step 'Comprobando que Sísifo no esté abierto'
Assert-SisifoClosed $InstallDir
Assert-SisifoClosed $PrevDir

if (Test-Path $InstallDir) {
  Write-Step "Guardando el despliegue anterior en $PrevDir"
  Invoke-Robocopy @($InstallDir, $PrevDir, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS') 'copia del despliegue anterior'
} else {
  Write-Host '==> No hay despliegue anterior que guardar' -ForegroundColor DarkGray
}

Write-Step "Desplegando en $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Invoke-Robocopy @($winUnpacked, $InstallDir, '/MIR', '/XD', 'datos', 'datos.restaurando', 'datos.anterior-*', 'datos-demo', '/NFL', '/NDL', '/NJH', '/NJS') 'despliegue'

# --- 11. Resumen -------------------------------------------------------------

Write-Host ''
Write-Host 'Compilación terminada.' -ForegroundColor Green
Write-Host "Ejecutable: $(Join-Path $InstallDir 'Sisifo.exe')"
Write-Host 'versions.json:'
Get-Content -Raw $versionsFile
