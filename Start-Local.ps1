param([switch]$Demo)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Instalează Docker Desktop / Install Docker Desktop first.' }
if (-not (Test-Path '.env')) {
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $databaseBytes = New-Object byte[] 32
  $administratorBytes = New-Object byte[] 30
  $rng.GetBytes($databaseBytes)
  $rng.GetBytes($administratorBytes)
  $rng.Dispose()
  $databaseSecret = [Convert]::ToBase64String($databaseBytes)
  $administratorSecret = 'Aa1!' + [Convert]::ToBase64String($administratorBytes)
  $settings = "DATABASE_PASSWORD=$databaseSecret`nADMIN_USERNAME=administrator`nADMIN_EMAIL=admin@localhost.invalid`nADMIN_PASSWORD=$administratorSecret"
  [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), $settings, (New-Object System.Text.UTF8Encoding $false))
}
# Local-only demo fixtures. A user can opt out with DEMO_DATA=false in .env.
if (-not $env:DEMO_DATA -and -not (Select-String -Path '.env' -Pattern '^\s*DEMO_DATA\s*=' -Quiet)) {
  [System.IO.File]::AppendAllText((Join-Path $PSScriptRoot '.env'), "`nDEMO_DATA=true", (New-Object System.Text.UTF8Encoding $false))
}
if (-not $env:DEMO_PASSWORD -and -not (Select-String -Path '.env' -Pattern '^\s*DEMO_PASSWORD\s*=' -Quiet)) {
  $demoRng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $demoBytes = New-Object byte[] 24
  $demoRng.GetBytes($demoBytes)
  $demoRng.Dispose()
  $demoPassword = 'Aa1!' + [Convert]::ToBase64String($demoBytes)
  [System.IO.File]::AppendAllText((Join-Path $PSScriptRoot '.env'), "`nDEMO_PASSWORD=$demoPassword`n", (New-Object System.Text.UTF8Encoding $false))
}
# Build all local application images from this checkout before starting them.
# Keep Docker's cache and all existing data/model volumes.
$revision = 'unknown'
if (Get-Command git -ErrorAction SilentlyContinue) {
  $gitHead = git rev-parse --verify HEAD 2>$null
  if ($LASTEXITCODE -eq 0 -and $gitHead -match '^[0-9a-f]{40,64}$') {
    $revision = $gitHead.Trim()
    $gitChanges = git status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -ne 0) { throw 'Nu pot verifica starea checkout-ului / Cannot inspect checkout.' }
    if ($gitChanges) {
      $revision += '-dirty'
      Write-Warning 'Exista modificari locale. Build-ul nu este identic cu commit-ul GitHub / Local changes are present.'
    }
  }
}
Write-Host "Construire versiune locala / Building revision: $revision"
docker compose --parallel 1 --profile setup build --build-arg "BUILD_REVISION=$revision" web init
if ($LASTEXITCODE -ne 0) { throw 'Build-ul web a esuat. Versiunea noua nu a fost pornita / Web build failed. The new version was not started.' }
docker compose --parallel 1 build ocr
if ($LASTEXITCODE -ne 0) { throw 'Build-ul OCR a esuat. Versiunea noua nu a fost pornita / OCR build failed. The new version was not started.' }
docker compose up -d db scanner
if ($LASTEXITCODE -ne 0) { throw 'Pornirea serviciilor a eșuat / Service startup failed.' }
# Override demo mode only for the initialization command. Keep .env and
# the calling PowerShell environment unchanged.
$previousDemoData = $env:DEMO_DATA
try {
  if ($Demo) { $env:DEMO_DATA = 'true' }
  docker compose --profile setup run --rm init
  if ($LASTEXITCODE -ne 0) { throw 'Inițializarea a eșuat / Initialisation failed. Preserve the build error.' }
} finally {
  $env:DEMO_DATA = $previousDemoData
}
docker compose up -d --no-build web
if ($LASTEXITCODE -ne 0) { throw 'Pornirea aplicației a eșuat / Application startup failed.' }
docker compose ps
if ($LASTEXITCODE -ne 0) { throw 'Verificarea serviciilor a esuat / Service status check failed.' }
# Verify the HTTP response from the application at the same address the user opens.
# Never mistake the old, still-running image for a completed update.
$runningRevision = ''
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5080/health/version' -TimeoutSec 3
    $runningRevision = ([string]$response.Content).Trim()
    if ($runningRevision -eq $revision) { break }
  } catch { }
  Start-Sleep -Seconds 2
}
if ($runningRevision -ne $revision) {
  throw "Versiunea locala nu a fost confirmata / Running version not confirmed. Expected $revision. Received '$runningRevision'. Check docker compose logs --tail 80 web."
}
Write-Host "Versiune confirmata prin HTTP / Running revision: $runningRevision"
Write-Host 'Deschide / Open http://localhost:5080. Datele contului sunt în / Credentials are in .env.'
