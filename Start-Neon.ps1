$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Remove-Item Env:DISPATCH_DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:DISPATCH_ENGINE -ErrorAction SilentlyContinue
if (!(Test-Path 'node_modules\.bin\prisma.cmd') -or !(Test-Path 'node_modules\@prisma\client')) {
    Write-Host 'Installing Prisma 6 from the public npm registry...'
    npm.cmd install --no-save --no-audit --no-fund --fetch-retries=1
    if ($LASTEXITCODE) { throw 'Install failed. Check npm connectivity and retry.' }
}
$env:DISPATCH_DATABASE_URL = 'postgresql://localhost/placeholder'
try {
    & .\node_modules\.bin\prisma.cmd generate --schema schema.prisma
    if ($LASTEXITCODE) { throw 'Client generation failed.' }
    node build.js
    if ($LASTEXITCODE) { throw 'UI build failed.' }
    Write-Host 'Use your own empty Neon database. Dispatch creates tables and four demo drivers.'
    $secret = Read-Host 'Paste your Neon connection URL (hidden)' -AsSecureString
    $value = [System.Net.NetworkCredential]::new('', $secret).Password.Trim()
    $uri = [uri]$value
    if ($uri.Scheme -notin @('postgres','postgresql') -or !$uri.Host.EndsWith('.neon.tech') -or !$uri.UserInfo -or $uri.Query -notmatch '[?&]sslmode=(require|verify-full)(&|$)') {
        throw 'Expected a Neon PostgreSQL URL with SSL enabled.'
    }
    $env:DISPATCH_DATABASE_URL = $value
    $env:DISPATCH_ENGINE = 'postgres'
    node server.js --open
    if ($LASTEXITCODE) { Write-Host 'See the Dispatch error code above.'; exit 1 }
} finally {
    Remove-Item Env:DISPATCH_DATABASE_URL,Env:DISPATCH_ENGINE -ErrorAction SilentlyContinue
    $value = $null
    $uri = $null
    if ($secret) { $secret.Dispose() }
}


