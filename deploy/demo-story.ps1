# deploy/demo-story.ps1
#
# Fills a FRESH demo with a few example requests, so the Overview, Audit log and Workflow lifecycle pages
# have something to show. Run it through the demo script:  .\deploy\demo.ps1 story
# (or directly, with -Api for another address, for example the dev backend: -Api http://127.0.0.1:8001)
#
# What it creates (every demo user shares the public demo password):
#   user-001  asks for the Employee Handbook (resource-001, public)              -> granted
#   user-017  Hannah Berg asks for resource-018                                  -> granted
#   user-009  is on the blacklist and asks for the Employee Handbook             -> denied
#   user-003  asks for the Q4 Financial Report (resource-003), user-004 approves -> a finished escalation
#   user-003  asks for the Q4 Financial Report again                             -> left WAITING for approval
#
# Demo environment only. It needs the demo users, so it does nothing useful against APP_ENV=production.

param(
  [string]$Api = "http://127.0.0.1:8080/api",
  [string]$Password = "Demo-Passw0rd-Change-Me"
)
$ErrorActionPreference = "Stop"
$stamp = Get-Date -Format "yyyyMMddHHmmss"

function Sign-In([string]$userId) {
  $body = @{ user_id = $userId; password = $Password } | ConvertTo-Json
  return (Invoke-RestMethod "$Api/auth/login" -Method Post -ContentType "application/json" -Body $body).access_token
}

function Call-Api([string]$method, [string]$path, [string]$token, $payload) {
  $arguments = @{ Uri = "$Api$path"; Method = $method; UseBasicParsing = $true; Headers = @{ Authorization = "Bearer $token" } }
  if ($null -ne $payload) { $arguments.Body = ($payload | ConvertTo-Json); $arguments.ContentType = "application/json" }
  try {
    $response = Invoke-WebRequest @arguments
    $status = ""
    try { $status = ($response.Content | ConvertFrom-Json).status } catch { }
    return @{ Code = [int]$response.StatusCode; Status = $status }
  } catch {
    $code = 0
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    return @{ Code = $code; Status = "" }
  }
}

function Show([string]$label, $result) {
  Write-Host ("{0,-66} HTTP {1,3}  {2}" -f $label, $result.Code, $result.Status)
}

Write-Host "Adding the demo story to $Api ..." -ForegroundColor Cyan

$result = Call-Api "POST" "/requests" (Sign-In "user-001") @{ resource_id = "resource-001"; request_id = "demo-handbook-$stamp" }
Show "user-001 asks for the Employee Handbook (public)" $result

$result = Call-Api "POST" "/requests" (Sign-In "user-017") @{ resource_id = "resource-018"; request_id = "demo-hannah-$stamp" }
Show "user-017 (Hannah Berg) asks for resource-018" $result

$result = Call-Api "POST" "/requests" (Sign-In "user-009") @{ resource_id = "resource-001"; request_id = "demo-blocked-$stamp" }
Show "user-009 (blacklisted) asks for the Employee Handbook" $result

$approvedId = "demo-q4-approved-$stamp"
$result = Call-Api "POST" "/requests" (Sign-In "user-003") @{ resource_id = "resource-003"; request_id = $approvedId }
Show "user-003 asks for the Q4 Financial Report (needs approval)" $result
$result = Call-Api "POST" "/requests/$approvedId/resolve" (Sign-In "user-004") @{ decision = "approved" }
Show "user-004 approves it" $result

$result = Call-Api "POST" "/requests" (Sign-In "user-003") @{ resource_id = "resource-003"; request_id = "demo-q4-waiting-$stamp" }
Show "user-003 asks again (left waiting for approval)" $result

Write-Host ""
Write-Host "Done. Sign in as user-004 to approve the waiting request, or as user-007 (admin) to see everything." -ForegroundColor Green