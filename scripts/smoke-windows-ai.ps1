# Use a disposable test identity only on GitHub's hosted Windows runner.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'This test requires an isolated GitHub-hosted runner.'
}
$subject = 'CN=OpenAdminOS Windows AI CI'
if (Get-AppxPackage -Name OpenAdminOS.WindowsAI) { throw 'Expected a clean runner.' }
$directory = 'apps/desktop/electron/native/windows-ai'
$signTool = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\10.*\x64\signtool.exe' |
    Sort-Object FullName -Descending | Select-Object -First 1
$cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject -CertStoreLocation Cert:\CurrentUser\My
$public = Join-Path $env:RUNNER_TEMP 'oaos-windows-ai.cer'
try {
    Export-Certificate -Cert $cert -FilePath $public | Out-Null
    Import-Certificate -FilePath $public -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
    foreach ($arch in @('x64', 'arm64')) {
        $package = "$directory/windows-ai-$arch.msix"
        & $signTool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint $package
        if ($LASTEXITCODE) { throw "Cannot sign $package" }
        & $signTool.FullName verify /pa $package
        if ($LASTEXITCODE) { throw "Cannot verify $package" }
    }
    node --import tsx scripts/smoke-windows-ai.mjs
    if ($LASTEXITCODE) { throw 'Windows AI helper smoke failed.' }
} finally {
    try {
        Get-AppxPackage -Name OpenAdminOS.WindowsAI -Publisher $subject | Remove-AppxPackage
    } finally {
        Remove-Item "Cert:\LocalMachine\TrustedPeople\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
        Remove-Item "Cert:\CurrentUser\My\$($cert.Thumbprint)" -DeleteKey
        Remove-Item $public -ErrorAction SilentlyContinue
    }
}
