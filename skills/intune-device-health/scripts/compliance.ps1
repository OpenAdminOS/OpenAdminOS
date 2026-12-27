#Requires -Version 7.5
$ErrorActionPreference = 'Stop'
$request = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd()) -AsHashtable -DateKind String -Depth 8
if ($request.devices -isnot [array]) {
    throw 'Supply a devices array.'
}

$counts = [ordered]@{}
$known = @('compliant', 'noncompliant', 'conflict', 'error', 'inGracePeriod', 'configManager')
foreach ($device in $request.devices) {
    $state = $device.complianceState
    if ($state -isnot [string] -or $state -cnotin $known) {
        $state = 'unknown'
    }
    $counts[$state]++
}
[ordered]@{
    total = $request.devices.Length
    counts = $counts
} | ConvertTo-Json -Compress
