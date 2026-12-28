# Builds the signed bundle to upload to Google Play:
#   mobile\android\app\build\outputs\bundle\release\app-release.aab
# Raise versionCode in android\app\build.gradle first: Play refuses a repeat.
# With -Apk it builds an installable APK instead, for trying on a test phone.
# With -Test it doesn't count in the site's stats. Never upload that one.
param([switch]$Apk, [switch]$Test)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$keys = Join-Path $env:USERPROFILE 'Documents\Android signing\shkia-trusher'
$env:SHKIA_KEYSTORE = Join-Path $keys 'upload-keystore.jks'
$env:SHKIA_KEYSTORE_PASSWORD = ((Select-String -Path (Join-Path $keys 'PASSWORD.txt') -Pattern '^Keystore password').Line -replace '^[^:]*:\s*', '').Trim()

$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
# This computer's internet filter signs web traffic with its own certificate.
# Windows trusts it; Java needs a copy of its list with that one added.
$trust = Join-Path $env:USERPROFILE '.gradle\java-trust.p12'
if (Test-Path $trust) { $env:JAVA_TOOL_OPTIONS = "-Djavax.net.ssl.trustStore=$trust -Djavax.net.ssl.trustStorePassword=changeit" }

try {
    npx vite build --mode $(if ($Test) { 'test' } else { 'production' }); if ($LASTEXITCODE) { throw 'The web build failed.' }
    npx cap sync android; if ($LASTEXITCODE) { throw 'Copying into the Android project failed.' }
    Set-Location android
    # Windows marks folders here read-only, and then Java can't clear the last build.
    if (Test-Path app\build) { attrib -r 'app\build\*' /s /d }
    .\gradlew.bat $(if ($Apk) { 'assembleRelease' } else { 'bundleRelease' }) --console=plain
    if ($LASTEXITCODE) { throw 'The Android build failed.' }
} finally {
    $env:SHKIA_KEYSTORE_PASSWORD = $null
}
