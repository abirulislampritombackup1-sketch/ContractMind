# Private mode on the deployed site: exposes this machine's Ollama through a temporary
# Cloudflare quick tunnel, so https://<your-site> can run the analysis on this GPU.
#
#   powershell -ExecutionPolicy Bypass -File scripts/tunnel/ollama-tunnel.ps1 -Site https://<your-site>
#
# Then paste the printed https://....trycloudflare.com URL into ContractMind's
# Private mode settings (header, gear icon).
#
# SECURITY: a quick tunnel URL is public. Anyone who has it can use your Ollama while it runs.
# Run it only during the demo and press Ctrl+C afterwards.

param(
  [Parameter(Mandatory = $true)][string]$Site,
  [string]$Ollama = "http://localhost:11434"
)

$ErrorActionPreference = "Stop"
$Site = $Site.TrimEnd("/")

if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
  Write-Host "cloudflared is not installed. Install it with:  winget install Cloudflare.cloudflared" -ForegroundColor Yellow
  exit 1
}

try {
  $tags = Invoke-RestMethod "$Ollama/api/tags" -TimeoutSec 4
  Write-Host ("Ollama is running with {0} model(s): {1}" -f $tags.models.Count, (($tags.models | ForEach-Object { $_.name }) -join ", "))
} catch {
  Write-Host "Ollama does not answer at $Ollama. Start Ollama first." -ForegroundColor Yellow
  exit 1
}

# The browser on the deployed site sends Origin: <Site>; Ollama only answers origins it allows.
$origins = [Environment]::GetEnvironmentVariable("OLLAMA_ORIGINS", "User")
if (-not $origins -or -not ($origins -split "," | Where-Object { $_.Trim().TrimEnd("/") -eq $Site })) {
  $new = (@($origins, $Site) | Where-Object { $_ }) -join ","
  [Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", $new, "User")
  Write-Host "Added $Site to OLLAMA_ORIGINS. Quit Ollama from the tray and start it again, then re-run this script." -ForegroundColor Yellow
  exit 1
}

Write-Host "Starting the tunnel. Copy the https://....trycloudflare.com URL into Private mode settings." -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop it when the demo is over." -ForegroundColor Cyan
# Ollama rejects requests whose Host header is not local, so the tunnel rewrites it.
cloudflared tunnel --url $Ollama --http-host-header "localhost:11434"
