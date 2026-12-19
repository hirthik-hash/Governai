# deploy/smoke-production.ps1
#
# Starts a throwaway PRODUCTION-mode stack on https://localhost:18443 (Caddy makes its own certificate for
# "localhost"), runs checks through it, and removes it again. Needs Docker Desktop and Windows PowerShell 5.1 or later.
#
#   .\deploy\smoke-production.ps1
#
# The exit code is the number of failed checks, so 0 means everything passed. It uses its own project name, ports
# (18090 and 18443) and secret, so it does not touch a stack you are running.

$here = $PSScriptRoot
$project = "governai-smoke-prod"
$base = "https://localhost:18443"
$compose = @("compose", "-p", $project, "-f", "$here\docker-compose.yml", "-f", "$here\docker-compose.production.yml")
$script:passed = 0
$script:failed = 0
$script:lastError = ""

# A compiled callback accepts Caddy's own certificate. A PowerShell script block cannot be relied on for this,
# because .NET may call it on a thread that has no PowerShell runspace, and the handshake then fails.
if (-not ("TrustAllCertificates" -as [type])) {
  Add-Type -TypeDefinition @"
using System.Net.Security;
public static class TrustAllCertificates
{
    public static readonly RemoteCertificateValidationCallback Callback = delegate { return true; };
}
"@
}
[System.Net.ServicePointManager]::ServerCertificateValidationCallback = [TrustAllCertificates]::Callback
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12

function Check($name, $ok, $detail = "") {
  if ($ok) { $script:passed++; Write-Host "PASS  $name" -ForegroundColor Green }
  else { $script:failed++; Write-Host "FAIL  $name  $detail" -ForegroundColor Red }
}

function Try-Request($uri, $method = "GET", $body = $null, $token = $null) {
  $headers = @{}
  if ($token) { $headers["Authorization"] = "Bearer $token" }
  try {
    $arguments = @{ Uri = $uri; Method = $method; UseBasicParsing = $true; Headers = $headers; MaximumRedirection = 0; TimeoutSec = 30 }
    if ($null -ne $body) { $arguments.Body = ($body | ConvertTo-Json); $arguments.ContentType = "application/json" }
    $response = Invoke-WebRequest @arguments
    return @{ Code = [int]$response.StatusCode; Content = $response.Content; Headers = $response.Headers }
  } catch {
    $code = 0
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode } else { $script:lastError = $_.Exception.Message }
    return @{ Code = $code; Content = ""; Headers = @{} }
  }
}

function Get-Token($user, $password) {
  $r = Try-Request "$base/api/auth/login" "POST" @{ user_id = $user; password = $password }
  if ($r.Code -eq 200) { return ($r.Content | ConvertFrom-Json).access_token }
  return $null
}

function Get-Pw($text, $id) {
  if ($text -match "(?m)^\s*$([regex]::Escape($id))\s{2,}(\S+)\s*$") { return $Matches[1] }
  return $null
}

$env:JWT_SECRET_KEY = -join ((1..48) | ForEach-Object { "abcdefghijklmnopqrstuvwxyz0123456789".Substring((Get-Random -Maximum 36), 1) })
$env:DOMAIN = "localhost"
$env:PUBLIC_URL = $base
$env:HTTP_PORT = "18090"
$env:HTTPS_PORT = "18443"

try {
  & docker @compose config -q
  Check "the production compose files are valid together" ($LASTEXITCODE -eq 0)

  $upExit = 1
  if ($script:failed -eq 0) {
    Write-Host "Building the images (the web app is rebuilt for the https address)..." -ForegroundColor Cyan
    $buildLog = Join-Path $env:TEMP "governai-smoke-prod-build.log"
    & docker @compose build *> $buildLog
    if ($LASTEXITCODE -eq 0) {
      & docker @compose up -d --wait --wait-timeout 300 2>&1 | Select-Object -Last 8
      $upExit = $LASTEXITCODE
    } else {
      Get-Content $buildLog -Tail 15
    }
  }
  Check "the production stack builds and starts healthy" ($upExit -eq 0)

  if ($upExit -eq 0) {
    $ready = $null
    for ($i = 0; $i -lt 40; $i++) {
      $ready = Try-Request "$base/api/readyz"
      if ($ready.Code -eq 200) { break }
      Start-Sleep -Seconds 3
    }
    Check "readiness answers over HTTPS" (($ready.Code -eq 200) -and ($ready.Content -match '"ready":true')) "code=$($ready.Code) $($script:lastError)"
    Check "the HSTS header is sent" ([bool]$ready.Headers['Strict-Transport-Security'])
    $redirect = Try-Request "http://localhost:18090/"
    Check "plain HTTP redirects to HTTPS" (@(301, 302, 307, 308) -contains $redirect.Code) "code=$($redirect.Code)"
    $page = Try-Request "$base/"
    Check "the web app is served over HTTPS" (($page.Code -eq 200) -and ($page.Content -match 'GovernAI')) "code=$($page.Code)"
    $demo = Try-Request "$base/api/auth/login" "POST" @{ user_id = "user-007"; password = "Demo-Passw0rd-Change-Me" }
    Check "the demo users and password do not exist in production" ($demo.Code -eq 401) "code=$($demo.Code)"
    $docs = Try-Request "$base/api/docs"
    Check "the interactive API docs are not served" ($docs.Code -eq 404) "code=$($docs.Code)"

    $orgJson = Get-Content "$here\org.example.json" -Raw
    $provOut = ($orgJson | & docker @compose exec -T backend python manage.py provision - --generate-passwords 2>&1 | Out-String)
    $provExit = $LASTEXITCODE
    Check "provisioning through standard input creates the four people" (($provExit -eq 0) -and ($provOut -match 'Users created: 4')) $provOut

    $adaToken = $null
    $adaPw = Get-Pw $provOut "ada"
    if ($adaPw) { $adaToken = Get-Token "ada" $adaPw }
    Check "the administrator signs in with a generated password" ([bool]$adaToken)
    $me = Try-Request "$base/api/auth/me" "GET" $null $adaToken
    Check "that person is an administrator" (($me.Code -eq 200) -and ((($me.Content | ConvertFrom-Json).api_role) -eq "admin")) "code=$($me.Code)"

    $chloeToken = $null
    $chloePw = Get-Pw $provOut "chloe"
    if ($chloePw) { $chloeToken = Get-Token "chloe" $chloePw }
    $granted = Try-Request "$base/api/requests" "POST" @{ resource_id = "handbook"; request_id = "smoke-1" } $chloeToken
    Check "a provisioned user's request for a public resource is granted" (($granted.Code -eq 200) -and ($granted.Content -match '"status":\s*"granted"')) "code=$($granted.Code) $($granted.Content)"
    $escalated = Try-Request "$base/api/requests" "POST" @{ resource_id = "q-report"; request_id = "smoke-2" } $chloeToken
    Check "a restricted request is escalated to the person's approver" (($escalated.Code -eq 202) -and ($escalated.Content -match 'pending_approval')) "code=$($escalated.Code) $($escalated.Content)"
    $benToken = $null
    $benPw = Get-Pw $provOut "ben"
    if ($benPw) { $benToken = Get-Token "ben" $benPw }
    $resolved = Try-Request "$base/api/requests/smoke-2/resolve" "POST" @{ decision = "approved" } $benToken
    Check "the approver grants it" (($resolved.Code -eq 200) -and ($resolved.Content -match '"status":\s*"granted"')) "code=$($resolved.Code) $($resolved.Content)"

    $listOut = ($(& docker @compose exec -T backend python manage.py list-users 2>&1) | Out-String)
    Check "list-users shows the people and no password hashes" (($listOut -match 'ada') -and ($listOut -match 'chloe') -and ($listOut -notmatch '\$argon2')) $listOut
  }
  if ($script:failed -gt 0) {
    Write-Host "`n--- container logs (something failed) ---" -ForegroundColor Yellow
    & docker @compose logs --tail 30
  }
} finally {
  Write-Host "`nRemoving the throwaway production stack..." -ForegroundColor Cyan
  & docker @compose down -v 2>&1 | Select-Object -Last 3
  [System.Net.ServicePointManager]::ServerCertificateValidationCallback = $null
  Remove-Item Env:JWT_SECRET_KEY, Env:DOMAIN, Env:PUBLIC_URL, Env:HTTP_PORT, Env:HTTPS_PORT -ErrorAction SilentlyContinue
}

Write-Host "`nproduction smoke test: $($script:passed) passed, $($script:failed) failed" -ForegroundColor Yellow
exit $script:failed