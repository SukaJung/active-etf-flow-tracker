param(
  [string]$From = "",
  [string]$To = "",
  [string]$Codes = "",
  [int]$DelaySeconds = 120,
  [int]$RetryDelaySeconds = 600,
  [int]$MaxRequests = 0,
  [switch]$Force
)

$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$SourceFile = Join-Path $Root "data\source_etfs.csv"
$RawDir = Join-Path $Root "data\raw\koact_pdf_slow"
$ProgressFile = Join-Path $Root "data\raw\koact_pdf_slow_progress.jsonl"
New-Item -ItemType Directory -Force -Path $RawDir | Out-Null

$wantedCodes = @()
if ($Codes) {
  $wantedCodes = $Codes.Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ }
}

$sources = Import-Csv $SourceFile | Where-Object {
  $_.provider -eq "koact" -and $_.enabled -match "^(Y|y|1|true|TRUE)$" -and
  ($wantedCodes.Count -eq 0 -or $wantedCodes -contains $_.code)
}

$dates = Get-ChildItem (Join-Path $Root "data\snapshots\holdings_*.csv") |
  ForEach-Object { $_.BaseName.Replace("holdings_", "") } |
  Where-Object { (!$From -or $_ -ge $From) -and (!$To -or $_ -le $To) } |
  Sort-Object -Descending

$headers = @{
  "User-Agent" = "Mozilla/5.0 fund-analysis slow collector"
  "Accept" = "application/json,text/plain,*/*"
  "Referer" = "https://www.samsungactive.co.kr/etf/list.do"
}

$requests = 0
foreach ($date in $dates) {
  $apiDate = $date.Replace("-", "")
  foreach ($source in $sources) {
    if ($MaxRequests -gt 0 -and $requests -ge $MaxRequests) { break }
    $id = ([uri]$source.url).Query.TrimStart("?").Split("&") |
      Where-Object { $_ -like "id=*" } |
      ForEach-Object { $_.Split("=")[1] }
    $out = Join-Path $RawDir "$($source.code)_$date.json"
    if (!$Force -and (Test-Path $out) -and ((Get-Item $out).Length -gt 100)) {
      $result = @{ at=(Get-Date).ToUniversalTime().ToString("o"); date=$date; code=$source.code; status="skip_raw" }
      Add-Content -Path $ProgressFile -Value ($result | ConvertTo-Json -Compress)
      continue
    }

    $url = "https://www.samsungactive.co.kr/api/v1/product/etf-pdf/${id}.do?gijunYMD=$apiDate"
    try {
      Invoke-WebRequest -Uri $url -Headers $headers -UseBasicParsing -OutFile $out
      $requests += 1
      $length = (Get-Item $out).Length
      $result = @{ at=(Get-Date).ToUniversalTime().ToString("o"); date=$date; code=$source.code; status="ok"; bytes=$length }
      Add-Content -Path $ProgressFile -Value ($result | ConvertTo-Json -Compress)
      Start-Sleep -Seconds $DelaySeconds
    } catch {
      $requests += 1
      $result = @{ at=(Get-Date).ToUniversalTime().ToString("o"); date=$date; code=$source.code; status="fail"; message=$_.Exception.Message }
      Add-Content -Path $ProgressFile -Value ($result | ConvertTo-Json -Compress)
      Start-Sleep -Seconds $RetryDelaySeconds
    }
  }
  if ($MaxRequests -gt 0 -and $requests -ge $MaxRequests) { break }
}

Write-Output "done requests=$requests dates=$($dates.Count) sources=$($sources.Count)"
