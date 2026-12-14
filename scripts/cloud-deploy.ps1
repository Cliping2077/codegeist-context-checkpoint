param(
  [Parameter(Mandatory=$true)]
  [string]$SiteDomain,

  [string]$Environment = "development",

  [switch]$IncludeConfluence = $true
)

$ErrorActionPreference = 'Stop'
$projDir = Split-Path -Parent $PSScriptRoot
$portableNode = Join-Path $projDir ".toolchain\node"
if (Test-Path $portableNode) {
  $env:PATH = "$portableNode;$env:APPDATA\npm;$env:PATH"
}
$inet = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
if ($inet -and $inet.ProxyEnable -eq 1 -and $inet.ProxyServer) {
  $proxyUrl = if ($inet.ProxyServer -match '^http') { $inet.ProxyServer } else { "http://$($inet.ProxyServer)" }
  $env:HTTPS_PROXY = $proxyUrl
  $env:HTTP_PROXY = $proxyUrl
  $env:NODE_USE_ENV_PROXY = '1'
}
Set-Location $projDir

# Normalize site domain (strip https:// and trailing slashes)
$cleanSite = $SiteDomain.Trim() -replace '^https?://', '' -replace '/.*$', ''
if ($cleanSite -notmatch '^[a-zA-Z0-9-]+\.atlassian\.net$') {
  throw "Invalid Atlassian Cloud site domain: '$cleanSite'. Expected format: your-site.atlassian.net"
}

Write-Host "=== 1. Verifying Forge CLI session ===" -ForegroundColor Cyan
forge whoami

Write-Host "=== 2. Checking App Registration in manifest.yml ===" -ForegroundColor Cyan
$manifestText = Get-Content -Raw -Path "$projDir\manifest.yml"
if ($manifestText -match '00000000-0000-0000-0000-000000000000') {
  Write-Host "Registering 'Context Checkpoint' with Atlassian Forge..." -ForegroundColor Yellow
  forge register "Context Checkpoint"
} else {
  Write-Host "App ID already registered in manifest.yml." -ForegroundColor Green
}

Write-Host "=== 3. Building UI bundles & running forge lint ===" -ForegroundColor Cyan
npm run build:ui
forge lint

Write-Host "=== 4. Deploying to Forge ($Environment) ===" -ForegroundColor Cyan
forge deploy -e $Environment --non-interactive

Write-Host "=== 5. Installing onto Jira ($cleanSite) ===" -ForegroundColor Cyan
forge install --site $cleanSite --product jira -e $Environment --non-interactive --confirm-scopes

if ($IncludeConfluence) {
  Write-Host "=== 6. Installing optional Confluence cross-product access ($cleanSite) ===" -ForegroundColor Cyan
  try {
    forge install --site $cleanSite --product confluence -e $Environment --non-interactive --confirm-scopes
  } catch {
    Write-Host "Note: Confluence product install skipped or not enabled on $cleanSite (Jira installation remains active)." -ForegroundColor Yellow
  }
}

Write-Host "=== Deployment & Installation Complete on https://$cleanSite ===" -ForegroundColor Green
