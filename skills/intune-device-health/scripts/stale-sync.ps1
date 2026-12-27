#Requires -Version 7.5
$ErrorActionPreference = 'Stop'
$request = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd()) -AsHashtable -DateKind String -Depth 8
if ($request.devices -isnot [array] -or $request.days -isnot [long] -or $request.days -lt 1 -or $request.days -gt 3650) {
    throw 'Supply a devices array and a whole number of days from 1 through 3650.'
}

$culture = [Globalization.CultureInfo]::InvariantCulture
$format = "yyyy-MM-dd'T'HH:mm:ss.FFFFFFFK"
if ($request.asOf -isnot [string] -or $request.asOf -cnotmatch 'Z$') {
    throw 'Supply an ISO 8601 asOf timestamp in UTC.'
}
$asOf = [DateTimeOffset]::ParseExact($request.asOf, $format, $culture)
$cutoff = $asOf.AddDays(-$request.days)
$indices = [Collections.Generic.List[int]]::new()
$unknown = 0
for ($i = 0; $i -lt $request.devices.Length; $i++) {
    $text = $request.devices[$i].lastSyncDateTime
    $stamp = [DateTimeOffset]::MinValue
    if ($text -isnot [string] -or $text -cnotmatch '(Z|[+-]\d\d:\d\d)$' -or
        -not [DateTimeOffset]::TryParseExact($text, $format, $culture, [Globalization.DateTimeStyles]::None, [ref]$stamp) -or
        $stamp -eq [DateTimeOffset]::MinValue -or $stamp -gt $asOf) {
        $unknown++
    } elseif ($stamp -le $cutoff) {
        $indices.Add($i)
    }
}
[ordered]@{
    total = $request.devices.Length
    days = $request.days
    stale = $indices.Count
    unknown = $unknown
    indices = $indices
} | ConvertTo-Json -Compress
