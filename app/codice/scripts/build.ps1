#Requires -Version 5.1
<#
  Compila la PWA de Codice en C:\sisifo\build\codice.

  Codice de escritorio ya no se compila ni se despliega aparte: vive dentro de Sísifo
  (scripts\build.ps1 en la raíz del repo sisifo). Este script solo compila la PWA del
  iPhone/iPad. F: es una unidad de red: Windows no ejecuta binarios nativos (vite,
  esbuild) desde ahí. Copia codice a C:, instala las dependencias de core, app y pwa,
  compila la PWA y la deja en codice\dist\pwa para subirla con scripts/deploy-pwa.sh.

  Uso:  powershell -ExecutionPolicy Bypass -File scripts\build.ps1
#>

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$TargetRoot = 'C:\sisifo\build\codice'
$PwaDist = Join-Path $RepoRoot 'dist\pwa'
$Packages = @('core', 'app', 'pwa')

function Write-Step([string]$Message) {
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Stop-Failed([string]$Step, [string]$Detail) {
  throw "El paso «$Step» falló. $Detail"
}

# robocopy devuelve 0-7 como éxito (bits de copiado/extra); >=8 es error.
function Invoke-Robocopy([string[]]$RoboArgs, [string]$Step) {
  $code = 0
  & robocopy @RoboArgs | Out-Null
  $code = $LASTEXITCODE
  if ($code -ge 8) { Stop-Failed $Step "robocopy salió con código $code." }
}

function Invoke-Npm([string]$Package, [string[]]$NpmArgs) {
  $dir = Join-Path $TargetRoot $Package
  Push-Location $dir
  try {
    & npm.cmd @NpmArgs
    if ($LASTEXITCODE -ne 0) {
      Stop-Failed "${Package}: npm $($NpmArgs -join ' ')" "código de salida $LASTEXITCODE."
    }
  } finally {
    Pop-Location
  }
}

Write-Step "Copiando codice a $TargetRoot (sin node_modules, .git, out ni dist)"
Invoke-Robocopy @(
  $RepoRoot, $TargetRoot, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS',
  '/XD', 'node_modules', '.git', 'out', 'dist'
) 'copia de codice'

# El paquete compartido vive en `suite-ui/`, hermano de codice/ en el repo sisifo: se copia a
# C:\sisifo\build para que el alias `@suite/ui` resuelva igual que en F:.
$SuiteUiRoot = Join-Path (Split-Path -Parent $RepoRoot) 'suite-ui'
$SuiteUiTarget = 'C:\sisifo\build\suite-ui'
Write-Step "Copiando suite-ui a $SuiteUiTarget (sin node_modules ni .git)"
Invoke-Robocopy @(
  $SuiteUiRoot, $SuiteUiTarget, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS',
  '/XD', 'node_modules', '.git'
) 'copia de suite-ui'

foreach ($package in $Packages) {
  $lock = Join-Path $TargetRoot "$package\package-lock.json"
  $nodeModules = Join-Path $TargetRoot "$package\node_modules"
  $stamp = Join-Path $nodeModules '.codice-lock.sha256'
  if (Test-Path $lock) {
    # Reutiliza node_modules si el lock no cambió: npm ci borra y reinstala todo
    # cada vez, y con el lock intacto no hace falta.
    $hash = (Get-FileHash -Algorithm SHA256 -Path $lock).Hash
    $unchanged = (Test-Path $nodeModules) -and (Test-Path $stamp) -and ((Get-Content -Raw $stamp).Trim() -eq $hash)
    if ($unchanged) {
      Write-Step "Dependencias de $package al día"
      continue
    }
    Write-Step "Instalando dependencias de $package (npm ci)"
    Invoke-Npm $package @('ci', '--no-audit', '--no-fund')
    Set-Content -Path $stamp -Value $hash -Encoding utf8
  } else {
    Write-Step "Instalando dependencias de $package (npm install, sin package-lock.json)"
    Invoke-Npm $package @('install', '--no-audit', '--no-fund')
  }
}

Write-Step 'Compilando la PWA (vite build)'
Invoke-Npm 'pwa' @('run', 'build')

Write-Step "Copiando la PWA compilada a $PwaDist"
$pwaOut = Join-Path $TargetRoot 'out\pwa'
if (-not (Test-Path (Join-Path $pwaOut 'index.html'))) {
  Stop-Failed 'copia de la PWA' "no se encontró $pwaOut\index.html."
}
New-Item -ItemType Directory -Force -Path $PwaDist | Out-Null
Invoke-Robocopy @($pwaOut, $PwaDist, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS') 'copia de la PWA'

Write-Host ''
Write-Host 'Compilación terminada.' -ForegroundColor Green
Write-Host "PWA:      $PwaDist"
