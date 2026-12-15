[CmdletBinding()]
param(
    [string]$Server = 'slcti.ca',
    [string]$User = 'scharest',
    [int]$SshPort = 22,
    [string]$Domain = 'ti-king.slcti.ca',
    [string]$Email = '',
    [string]$Branch = 'main',
    [string]$RemoteDir = 'source/ti-man',
    [int]$Port = 9940,
    [string]$Message = 'Deploying TI-King',
    [switch]$SkipPush
)

# Deploys TI-King to https://ti-king.slcti.ca/.
#
# 1. Commits every local change in the repository (message: -Message) and
#    pushes the branch to GitHub, since the server deploys what is on GitHub.
#    -SkipPush deploys what is already on GitHub, without committing.
# 2. Connects with SSH, then clones the repository into ~/source/ti-man on the
#    server or pulls it there.
# 3. Runs TI-King/deploy/install.sh on the server: the ti-king service, the
#    nginx or Apache site and the Let's Encrypt certificate.
# 4. Checks that the site answers over HTTPS.
#
# -Email gives Let's Encrypt an address for expiry warnings (optional; the
# certificate renews by itself). sudo on the server asks for the password only
# when the installer is new or has changed; other deploys need none.

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot

foreach ($tool in 'git', 'ssh') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool was not found."
    }
}

# Values that go into the server's shell must stay plain.
if ($Domain -notmatch '^[A-Za-z0-9.-]+$') { throw "Not a valid domain name: $Domain" }
if ($Branch -notmatch '^[A-Za-z0-9._/-]+$') { throw "Not a valid branch name: $Branch" }
if ($RemoteDir -notmatch '^[A-Za-z0-9._/-]+$' -or $RemoteDir.StartsWith('/') -or $RemoteDir -match '\.\.') {
    throw "-RemoteDir must be a plain folder path under the home folder: $RemoteDir"
}
if ($Email -and $Email -notmatch '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') {
    throw "Not a valid email address: $Email"
}

# --- 1. Push to GitHub ---

Push-Location $repoRoot
try {
    $origin = (git remote get-url origin).Trim()
    if ($origin -notmatch '^[A-Za-z0-9@:/._~+-]+$') { throw "Unexpected origin URL: $origin" }
    if (-not $SkipPush) {
        $current = (git rev-parse --abbrev-ref HEAD).Trim()
        if ($current -ne $Branch) {
            throw "You are on branch '$current'; switch to '$Branch' or pass -Branch $current."
        }
        # The server deploys what is on GitHub, so local changes are committed first.
        $changes = git status --porcelain
        if ($changes) {
            Write-Host "== Committing local changes"
            $changes | ForEach-Object { Write-Host "   $_" }
            git add --all
            if ($LASTEXITCODE -ne 0) { throw "git add failed with exit code $LASTEXITCODE." }
            git commit --quiet -m $Message
            if ($LASTEXITCODE -ne 0) { throw "git commit failed with exit code $LASTEXITCODE." }
            Write-Host "   $(git log -1 --format='%h %s')"
        }
        Write-Host "== Pushing $Branch to GitHub"
        git push origin $Branch
        if ($LASTEXITCODE -ne 0) { throw "git push failed with exit code $LASTEXITCODE." }
    }
}
finally {
    Pop-Location
}

# --- 2 and 3. Update the clone on the server and install ---

$emailArgument = if ($Email) { "--email '$Email'" } else { '' }
$remoteScript = @'
set -euo pipefail
dir="$HOME/{{DIR}}"
if [ -d "$dir/.git" ]; then
    echo "== Updating $dir"
    git -C "$dir" fetch --quiet origin
    git -C "$dir" checkout --quiet '{{BRANCH}}'
    git -C "$dir" pull --ff-only --quiet origin '{{BRANCH}}'
else
    echo "== Cloning into $dir"
    mkdir -p "$(dirname "$dir")"
    git clone --quiet --branch '{{BRANCH}}' '{{ORIGIN}}' "$dir"
fi
git -C "$dir" log -1 --format='   at %h %s'
installer="$dir/TI-King/deploy/install.sh"
trusted=/usr/local/sbin/ti-king-install
set -- --source "$dir/TI-King" --domain '{{DOMAIN}}' --port '{{PORT}}' {{EMAIL}}
# The root-owned copy runs without a password while it matches the repository;
# a new installer asks for the password once and becomes the trusted copy.
if [ -x "$trusted" ] && cmp -s "$trusted" "$installer" && sudo -n "$trusted" --version >/dev/null 2>&1; then
    sudo -n "$trusted" "$@"
else
    echo "== sudo needs your password this time (new or changed installer)"
    sudo bash "$installer" "$@"
fi
'@
$values = @{
    '{{DIR}}' = $RemoteDir
    '{{BRANCH}}' = $Branch
    '{{ORIGIN}}' = $origin
    '{{DOMAIN}}' = $Domain
    '{{PORT}}' = "$Port"
    '{{EMAIL}}' = $emailArgument
}
foreach ($key in $values.Keys) {
    $remoteScript = $remoteScript.Replace($key, $values[$key])
}
$remoteScript = $remoteScript -replace "`r", ''

# The script travels as base64, so no quoting can go wrong on the way; it runs
# from a file so the terminal stays free for sudo's password prompt.
$encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($remoteScript))
$command = 'f=$(mktemp) && echo ' + $encoded + ' | base64 -d > $f && bash $f; r=$?; rm -f $f; exit $r'

Write-Host "== Connecting to $User@${Server}:$SshPort"
ssh -t -p $SshPort "$User@$Server" $command
if ($LASTEXITCODE -ne 0) {
    throw "The deployment on the server failed (exit code $LASTEXITCODE)."
}

# --- 4. Check the live site ---

$url = "https://$Domain/"
try {
    Invoke-WebRequest -Uri "$($url)health" -UseBasicParsing -TimeoutSec 20 | Out-Null
    Write-Host "== TI-King is live at $url"
}
catch {
    Write-Warning "The server is set up, but $url does not answer from here yet: $($_.Exception.Message)"
    Write-Warning 'Check the DNS record and that ports 80 and 443 are forwarded to the server.'
}
