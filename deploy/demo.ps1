# deploy/demo.ps1
#
# One command for the GovernAI demo stack (Windows PowerShell 5.1 or later; needs Docker Desktop):
#
#   .\deploy\demo.ps1 up       build and start it, then wait until it is ready (the default)
#   .\deploy\demo.ps1 down     stop it, keeping the data
#   .\deploy\demo.ps1 reset    stop it and delete its data (a fresh start next time)
#   .\deploy\demo.ps1 logs     show the latest log lines
#   .\deploy\demo.ps1 status   show the containers
#   .\deploy\demo.ps1 story    add a few example requests to a fresh demo (see docs\demo.md)
#
# Optional environment variables: PORT (default 8080), PUBLIC_URL, GOVERNAI_PROJECT (default governai-demo).

param(
  [Parameter(Position = 0)]
  [ValidateSet("up", "down", "reset", "logs", "status", "story")]
  [string]$Action = "up"
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not $env:GOVERNAI_PROJECT) { $env:GOVERNAI_PROJECT = "governai-demo" }
if (-not $env:PORT) { $env:PORT = "8080" }
if (-not $env:PUBLIC_URL) { $env:PUBLIC_URL = "http://localhost:$($env:PORT)" }
$project = $env:GOVERNAI_PROJECT

function Invoke-Compose {
  & docker compose -p $project @args
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($args -join ' ') failed (exit code $LASTEXITCODE)" }
}

switch ($Action) {
  "up" {
    if (-not (Test-Path ".env")) {
      # 36 random bytes become exactly 48 URL-safe characters.
      $bytes = New-Object byte[] 36
      $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
      $generator.GetBytes($bytes)
      $secret = [Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_")
      Set-Content -Path ".env" -Value ("JWT_SECRET_KEY=" + $secret) -Encoding ascii
      Write-Host "Created deploy\.env with a private signing secret." -ForegroundColor Cyan
    }
    Invoke-Compose up -d --build --wait --wait-timeout 300
    $readyUrl = "http://127.0.0.1:$($env:PORT)/api/readyz"
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
      try {
        if ((Invoke-WebRequest $readyUrl -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $ready = $true; break }
      } catch { Start-Sleep -Seconds 2 }
    }
    if (-not $ready) { throw "The containers started, but $readyUrl did not report ready. Run: .\deploy\demo.ps1 logs" }
    Write-Host ""
    Write-Host "GovernAI is running: $($env:PUBLIC_URL)" -ForegroundColor Green
    Write-Host "Sign in as user-007 (admin) or user-001 (regular user). The demo password is public: Demo-Passw0rd-Change-Me"
    Write-Host "Demo only: it listens on this computer and must never be exposed to a network."
  }
  "down"   { Invoke-Compose down }
  "reset"  { Invoke-Compose down -v }
  "logs"   { Invoke-Compose logs --tail 100 }
  "status" { Invoke-Compose ps }
  "story"  { & "$PSScriptRoot\demo-story.ps1" -Api "http://127.0.0.1:$($env:PORT)/api" }
}