$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$nativeDir = Join-Path $scriptDir "native"
$batPath = Join-Path $nativeDir "bunny_host.bat"
$manifestPath = Join-Path $nativeDir "com.installow.bunny.json"

# Check Python and tkinter
try {
    $pyCheck = & python -c "import tkinter, ctypes; print('OK')" 2>&1
    if ($pyCheck -notmatch "OK") {
        throw "Python tkinter check failed: $pyCheck"
    }
} catch {
    Write-Error "Python 3 with tkinter is required for the Desktop Bunny overlay. Error: $_"
    exit 1
}

# Update manifest JSON path dynamically so moving the folder still works
$manifestObj = @{
    name = "com.installow.bunny"
    description = "Installow Cute Desktop Bunny Overlay for Chrome"
    path = $batPath
    type = "stdio"
    allowed_origins = @(
        "chrome-extension://hngeiogaefaiobibmeofnjaifppcdipo/"
    )
}
$manifestJson = $manifestObj | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($manifestPath, $manifestJson, (New-Object System.Text.UTF8Encoding $false))

# Register Native Messaging Host in HKCU (no admin required)
$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.installow.bunny"
if (-not (Test-Path $regPath)) {
    New-Item -Path $regPath -Force | Out-Null
}
Set-ItemProperty -Path $regPath -Name "(Default)" -Value $manifestPath

Write-Host ""
Write-Host "==========================================" -ForegroundColor Magenta
Write-Host " Installow Bunny Guard Setup Complete!    " -ForegroundColor Magenta
Write-Host "==========================================" -ForegroundColor Magenta
Write-Host "Native host registered at:"
Write-Host "  $regPath -> $manifestPath" -ForegroundColor Green
Write-Host ""
Write-Host "Next steps in Google Chrome:" -ForegroundColor Cyan
Write-Host "  1. Open chrome://extensions"
Write-Host "  2. Enable 'Developer mode' (top-right toggle)"
Write-Host "  3. Click 'Load unpacked' and select:"
Write-Host "     $scriptDir\extension" -ForegroundColor Yellow
Write-Host ""
Write-Host "After that, whenever you click your Instagram shortcut on Chrome's homepage,"
Write-Host "Installow Bunny Guard runs automatically in the background!"
