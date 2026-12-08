# Start local USB debug session for Excellent Workspace
# Connects the Android debug app to your local Laravel server via adb reverse (bypasses Wi-Fi & VPN)
# without modifying env.ts or .env (safe for EAS Updates).

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$MobileDir = $PSScriptRoot

Write-Host "1. Checking USB Android device..." -ForegroundColor Cyan
$devices = adb devices | Select-String "\tdevice$"
if (-not $devices) {
    Write-Host "No USB Android device detected. Plug in your phone with USB Debugging enabled and try again." -ForegroundColor Yellow
    exit 1
}

Write-Host "2. Setting up ADB reverse (8000 -> Laravel, 8081 -> Metro)..." -ForegroundColor Cyan
adb reverse tcp:8000 tcp:8000
adb reverse tcp:8081 tcp:8081
adb reverse --list

Write-Host "3. Checking Laravel API server on port 8000..." -ForegroundColor Cyan
$port8000 = netstat -ano | Select-String ":8000\s+.*LISTENING"
if (-not $port8000) {
    Write-Host "Starting Laravel server in a new window..." -ForegroundColor Green
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$ProjectRoot'; php artisan serve --host=0.0.0.0 --port=8000"
    Start-Sleep -Seconds 2
} else {
    Write-Host "Laravel is already listening on port 8000." -ForegroundColor Green
}

Write-Host "4. Starting Expo Metro with local API URL (session-only)..." -ForegroundColor Cyan
Set-Location $MobileDir
$env:EXPO_PUBLIC_API_URL = "http://127.0.0.1:8000/api/v1/mobile"
Write-Host "EXPO_PUBLIC_API_URL = $env:EXPO_PUBLIC_API_URL" -ForegroundColor Green

npx expo start -c --port 8081
