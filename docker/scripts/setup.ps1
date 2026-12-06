#Requires -Version 7
<#
.SYNOPSIS
  Enterprise POS — first-time Docker setup (docker/README.md). Run with PowerShell 7: pwsh -File docker/scripts/setup.ps1

.DESCRIPTION
  1. Creates docker/.env from .env.example: random PostgreSQL passwords, APP_KEY copied from backend/.env.
  2. Builds the images and starts PostgreSQL + Redis.
  3. Copies your local (native) PostgreSQL database `pos` into the container — only while the container's
     database is still empty — plus uploaded files from backend/storage/app.
  4. Starts the whole stack (the app container runs any newer migrations) and prints how to connect.
  Secrets are read from files and passed through environment variables; nothing is printed.

.PARAMETER SkipImport
  Start with an empty database instead (migrations create the schema; seed with `docker compose -f docker/compose.yaml exec app php artisan db:seed`).

.PARAMETER PgBin
  Folder of the native PostgreSQL client tools (pg_dump).
#>
param(
    [switch]$SkipImport,
    [string]$PgBin = 'C:\Program Files\PostgreSQL\18\bin'
)

$ErrorActionPreference = 'Stop'
$DockerDir = Split-Path -Parent $PSScriptRoot
$RepoDir = Split-Path -Parent $DockerDir
$BackendEnv = Join-Path $RepoDir 'backend\.env'
$DockerEnv = Join-Path $DockerDir '.env'

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }

function Read-EnvValue([string]$file, [string]$key) {
    $line = Get-Content $file | Where-Object { $_ -match "^\s*$key\s*=" } | Select-Object -Last 1
    if (-not $line) { return '' }
    $value = ($line -split '=', 2)[1].Trim()
    if ($value.Length -ge 2 -and (($value[0] -eq '"' -and $value[-1] -eq '"') -or ($value[0] -eq "'" -and $value[-1] -eq "'"))) {
        $value = $value.Substring(1, $value.Length - 2)
    }
    return $value
}

function New-Password {
    $chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
    $bytes = [byte[]]::new(32)
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

function Set-EnvValue([string]$file, [string]$key, [string]$value) {
    $lines = Get-Content $file
    $lines = $lines | ForEach-Object { if ($_ -match "^$key=") { "$key=$value" } else { $_ } }
    Set-Content -Path $file -Value $lines -Encoding utf8NoBOM
}

Push-Location $RepoDir  # bake builds need the build context inside the working folder
try {
    Step 'Checking Docker'
    docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker is not running. Start Docker Desktop and run this script again.' }

    if (-not (Test-Path $DockerEnv)) {
        Step 'Creating docker/.env (random passwords, APP_KEY from backend/.env)'
        Copy-Item (Join-Path $DockerDir '.env.example') $DockerEnv
        $appKey = Read-EnvValue $BackendEnv 'APP_KEY'
        if (-not $appKey) { throw 'backend/.env has no APP_KEY.' }
        Set-EnvValue $DockerEnv 'APP_KEY' $appKey
        Set-EnvValue $DockerEnv 'POS_DB_ADMIN_PASSWORD' (New-Password)
        Set-EnvValue $DockerEnv 'POS_DB_PASSWORD' (New-Password)
    } else {
        Step 'docker/.env exists — keeping it'
    }

    Step 'Building images (first time takes several minutes)'
    docker compose -f docker/compose.yaml build
    if ($LASTEXITCODE -ne 0) { throw 'docker compose -f docker/compose.yaml build failed.' }

    Step 'Starting PostgreSQL and Redis'
    docker compose -f docker/compose.yaml up -d --wait postgres redis
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL/Redis did not become healthy.' }

    $tables = (docker compose -f docker/compose.yaml exec -T postgres psql -U postgres -d pos -Atc "select count(*) from information_schema.tables where table_schema = 'public'").Trim()
    $imported = $false
    if ($SkipImport) {
        Step 'Skipping the import (-SkipImport)'
    } elseif ($tables -ne '0') {
        Step "The container database already has $tables tables — not importing again"
    } else {
        Step 'Copying your local database `pos` into the container'
        $pgDump = Join-Path $PgBin 'pg_dump.exe'
        if (-not (Test-Path $pgDump)) { throw "pg_dump not found at $pgDump (use -PgBin)." }
        $dump = Join-Path $DockerDir 'pos-import.dump'
        $env:PGPASSWORD = Read-EnvValue $BackendEnv 'DB_PASSWORD'
        try {
            & $pgDump --format=custom --no-owner --no-acl `
                --host (Read-EnvValue $BackendEnv 'DB_HOST') --port (Read-EnvValue $BackendEnv 'DB_PORT') `
                --username (Read-EnvValue $BackendEnv 'DB_USERNAME') --dbname (Read-EnvValue $BackendEnv 'DB_DATABASE') `
                --file $dump
            if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed.' }
        } finally {
            Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        }
        try {
            docker compose -f docker/compose.yaml cp $dump postgres:/tmp/pos-import.dump
            # Restore as pos_app over the local socket, so every object belongs to the application role.
            docker compose -f docker/compose.yaml exec -T postgres pg_restore --username pos_app --dbname pos --no-owner --no-acl --exit-on-error /tmp/pos-import.dump
            if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed.' }
            docker compose -f docker/compose.yaml exec -T postgres rm -f /tmp/pos-import.dump
        } finally {
            Remove-Item $dump -ErrorAction SilentlyContinue
        }
        $imported = $true
    }

    Step 'Starting the whole stack (runs newer migrations)'
    docker compose -f docker/compose.yaml up -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'The stack did not start; see: docker compose -f docker/compose.yaml logs app' }

    if ($imported) {
        Step 'Copying uploaded files (backend/storage/app)'
        foreach ($dir in 'public', 'private') {
            $source = Join-Path $RepoDir "backend\storage\app\$dir"
            if (Test-Path $source) {
                docker compose -f docker/compose.yaml cp "$source\." "app:/var/www/backend/storage/app/$dir/"
            }
        }
        docker compose -f docker/compose.yaml exec -T -u root app chown -R www-data:www-data /var/www/backend/storage/app
    }

    $httpPort = Read-EnvValue $DockerEnv 'POS_HTTP_PORT'
    $dbPort = Read-EnvValue $DockerEnv 'POS_DB_PORT'
    $ips = Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker' } |
        Select-Object -ExpandProperty IPAddress

    Write-Host "`nDone." -ForegroundColor Green
    Write-Host "  Back office : http://localhost:$httpPort/admin"
    Write-Host "  Storefront  : http://localhost:$httpPort/"
    Write-Host "  Database    : host $($ips -join ' or ')  port $dbPort  database pos  user pos_app"
    Write-Host "                (on this PC: host 127.0.0.1). Password: POS_DB_PASSWORD in docker/.env"
    Write-Host "  Other PCs   : run scripts/allow-lan-db.ps1 once (asks for administrator rights) to open the firewall."
} finally {
    Pop-Location
}
