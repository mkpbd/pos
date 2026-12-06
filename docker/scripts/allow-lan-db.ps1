#Requires -Version 5.1
<#
.SYNOPSIS
  Enterprise POS — let other computers on your local network reach the Docker PostgreSQL (docker/README.md).

.DESCRIPTION
  Adds one inbound Windows Firewall rule for TCP <Port>, limited to the local subnet (RemoteAddress LocalSubnet),
  for every network profile — this PC's network may be marked "Public". Re-running replaces the rule.
  Needs administrator rights: the script asks for them (UAC) when started normally.
  Remove later with:  Remove-NetFirewallRule -DisplayName 'Enterprise POS PostgreSQL (Docker)'

.PARAMETER Port
  The host port from POS_DB_PORT in docker/.env (default 5433).
#>
param([int]$Port = 5433)

$ruleName = 'Enterprise POS PostgreSQL (Docker)'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
    $shell = (Get-Process -Id $PID).Path
    Start-Process -FilePath $shell -Verb RunAs -Wait `
        -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Port', $Port
    exit
}

$ErrorActionPreference = 'Stop'
Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $ruleName -Description 'PostgreSQL in Docker for the Enterprise POS (docker/README.md)' `
    -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet -Profile Any | Out-Null
Write-Host "Firewall rule '$ruleName' allows TCP $Port from the local subnet." -ForegroundColor Green

# A block rule for Docker Desktop (from cancelling its first firewall prompt) wins over any allow rule.
$blocking = Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -match 'docker|com\.docker|wsl' }
if ($blocking) {
    Write-Warning ('These inbound BLOCK rules can stop other PCs reaching Docker ports: ' +
        (($blocking | Select-Object -ExpandProperty DisplayName) -join '; ') + '. Disable them in Windows Defender Firewall if connections fail.')
}

if ($Host.Name -eq 'ConsoleHost') { Read-Host 'Press Enter to close' | Out-Null }
