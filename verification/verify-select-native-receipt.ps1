param([Parameter(Mandatory=$true)][string]$app)
$ErrorActionPreference = 'Stop'
$expected = @(
  'NET_SELECT_COMMIT_CANCEL_RACE_PASS rounds=256'
  'NET_WINNER_REVOKER_RELEASE_PASS'
  'NET_TRANSFER_PASS histories=100 opposing_attempts=200000'
  'NET_IMMEDIATE_FIFO_HISTORY_PASS histories=3072 capacities=3 negative_controls=1'
  'LATE_PROJECTION_FAILURE_PASS rounds=128'
  'DOTNET_SELECT_NATIVE_PASS'
)
function Test-SelectReceipt([int]$exitCode, [string[]]$lines) {
  if ($exitCode -ne 0 -or $lines.Count -ne $expected.Count) { return $false }
  for ($i=0; $i -lt $expected.Count; $i++) {
    if ($lines[$i] -cne $expected[$i]) { return $false }
  }
  return $true
}
if (-not (Test-SelectReceipt 0 $expected)) { throw 'Valid receipt rejected' }
$negative = 0
if (Test-SelectReceipt 1 $expected) { throw 'Invalid exit accepted' }
$negative++
for ($i=0; $i -lt $expected.Count; $i++) {
  $missing = @(for ($j=0; $j -lt $expected.Count; $j++) { if ($j -ne $i) { $expected[$j] } })
  if (Test-SelectReceipt 0 $missing) { throw "Missing receipt $i accepted" }
  $negative++
  $wrong = @($expected.Clone())
  $wrong[$i] = $wrong[$i].ToLowerInvariant()
  if (Test-SelectReceipt 0 $wrong) { throw "Wrong case $i accepted" }
  $negative++
}
$reordered = @($expected.Clone())
$reordered[0]=$expected[1]; $reordered[1]=$expected[0]
if (Test-SelectReceipt 0 $reordered) { throw 'Reordered receipt accepted' }
$negative++
if (Test-SelectReceipt 0 @($expected + 'extra')) { throw 'Extra output accepted' }
$negative++
$wrong = @($expected.Clone()); $wrong[0]=$wrong[0].Replace('256','255')
if (Test-SelectReceipt 0 $wrong) { throw 'Wrong race count accepted' }
$negative++
$wrong = @($expected.Clone()); $wrong[3]=$wrong[3].Replace('3072','3071')
if (Test-SelectReceipt 0 $wrong) { throw 'Wrong history count accepted' }
$negative++
$wrong = @($expected.Clone()); $wrong[4]=$wrong[4].Replace('128','127')
if (Test-SelectReceipt 0 $wrong) { throw 'Wrong projection count accepted' }
$negative++
$wrong = @($expected.Clone()); $wrong[2]=$wrong[2].Replace('200000','199999')
if (Test-SelectReceipt 0 $wrong) { throw 'Wrong transfer count accepted' }
$negative++
if ($negative -ne 19) { throw 'Incomplete negative controls' }
Write-Output "SELECT_RECEIPT_CONTROLS_PASS positive=1 negative=$negative"
$result = @(& $app)
$exitCode = $LASTEXITCODE
if (-not (Test-SelectReceipt $exitCode $result)) { throw "Native select tests failed (exit $exitCode): $result" }
$result | Write-Output
