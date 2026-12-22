param(
  [int]$Port = 8765
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Listener = New-Object System.Net.HttpListener
$Prefix = "http://localhost:$Port/"
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "Pingtung Bus App server running at $Prefix"
Write-Host "Serving directory: $Root"
Write-Host "Press Ctrl+C to stop."

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".png"  = "image/png"
  ".svg"  = "image/svg+xml"
  ".ico"  = "image/x-icon"
}

$Script:CachedTdxToken = $null
$Script:CachedTdxTokenExp = [DateTime]::MinValue
$Script:CachedTdxClientId = ""

function Send-JsonResponse {
  param($Context, [int]$StatusCode, $Payload)
  $Json = $Payload | ConvertTo-Json -Depth 10 -Compress
  $Bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
  $Context.Response.StatusCode = $StatusCode
  $Context.Response.ContentType = "application/json; charset=utf-8"
  $Context.Response.ContentLength64 = $Bytes.Length
  $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
  $Context.Response.Close()
}

function Get-DefaultTdxEndpoints {
  $Routes = @('505','506','509','516','8201','8227','8239','9189')
  $FilterRaw = ($Routes | ForEach-Object { "RouteName/Zh_tw eq '$_'" }) -join ' or '
  $Encoded = [System.Uri]::EscapeDataString($FilterRaw)
  return @(
    @{ key = "cityEta";  url = "https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/PingtungCounty?`$filter=$Encoded&`$format=JSON" },
    @{ key = "interEta"; url = "https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity?`$filter=$Encoded&`$format=JSON" },
    @{ key = "cityBus";  url = "https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/City/PingtungCounty?`$filter=$Encoded&`$format=JSON" },
    @{ key = "interBus"; url = "https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/InterCity?`$filter=$Encoded&`$format=JSON" }
  )
}

function Invoke-TdxFetch {
  param([string]$ClientId, [string]$ClientSecret, $Endpoints)
  if ($null -eq $Script:CachedTdxToken -or $Script:CachedTdxClientId -ne $ClientId -or [DateTime]::UtcNow -ge $Script:CachedTdxTokenExp) {
    $TokenBody = "grant_type=client_credentials&client_id=$([System.Uri]::EscapeDataString($ClientId))&client_secret=$([System.Uri]::EscapeDataString($ClientSecret))"
    $TokenRes = Invoke-RestMethod -Uri "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token" `
      -Method Post -ContentType "application/x-www-form-urlencoded" -Body $TokenBody -TimeoutSec 15
    $Script:CachedTdxToken = $TokenRes.access_token
    $Script:CachedTdxClientId = $ClientId
    $ExpiresIn = if ($TokenRes.expires_in) { [int]$TokenRes.expires_in } else { 3600 }
    $Script:CachedTdxTokenExp = [DateTime]::UtcNow.AddSeconds([Math]::Max(60, $ExpiresIn - 120))
  }

  $Headers = @{ Authorization = "Bearer $($Script:CachedTdxToken)" }
  $AllowedPrefix = "https://tdx.transportdata.tw/api/basic/v2/Bus/"
  $Results = @{}
  $EndpointErrors = @()

  foreach ($Item in $Endpoints) {
    $Url = [string]$Item.url
    if (-not $Url.StartsWith($AllowedPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      continue
    }
    try {
      $Data = Invoke-RestMethod -Uri $Url -Method Get -Headers $Headers -TimeoutSec 20
      if ($null -eq $Data) {
        $Results[$Item.key] = @()
      } elseif ($Data -is [System.Array]) {
        $Results[$Item.key] = [object[]]$Data
      } else {
        $Results[$Item.key] = [object[]]@($Data)
      }
    } catch {
      $Results[$Item.key] = @()
      $EndpointErrors += "$($Item.key): $($_.Exception.Message)"
    }
  }

  return @{ data = $Results; errors = [object[]]$EndpointErrors }
}

function Handle-TdxLive {
  param($Context)
  $ClientId = [string]$env:TDX_CLIENT_ID
  $ClientSecret = [string]$env:TDX_CLIENT_SECRET
  if ([string]::IsNullOrWhiteSpace($ClientId) -or [string]::IsNullOrWhiteSpace($ClientSecret)) {
    Send-JsonResponse -Context $Context -StatusCode 200 -Payload @{
      ok = $false
      configured = $false
      error = "本機環境變數尚未設定 TDX_CLIENT_ID / TDX_CLIENT_SECRET"
    }
    return
  }
  try {
    $Res = Invoke-TdxFetch -ClientId $ClientId -ClientSecret $ClientSecret -Endpoints (Get-DefaultTdxEndpoints)
    Send-JsonResponse -Context $Context -StatusCode 200 -Payload @{
      ok = $true
      configured = $true
      source = "local-env"
      data = $Res.data
      errors = $Res.errors
      fetchedAt = (Get-Date -Format "HH:mm:ss")
    }
  } catch {
    Send-JsonResponse -Context $Context -StatusCode 502 -Payload @{ ok = $false; configured = $true; error = $_.Exception.Message }
  }
}

function Handle-TdxProxy {
  param($Context)
  try {
    $Reader = New-Object System.IO.StreamReader($Context.Request.InputStream, [System.Text.Encoding]::UTF8)
    $BodyText = $Reader.ReadToEnd()
    $Reader.Close()

    $Req = $BodyText | ConvertFrom-Json
    $ClientId = if ([string]::IsNullOrWhiteSpace([string]$Req.clientId)) { [string]$env:TDX_CLIENT_ID } else { [string]$Req.clientId }
    $ClientSecret = if ([string]::IsNullOrWhiteSpace([string]$Req.clientSecret)) { [string]$env:TDX_CLIENT_SECRET } else { [string]$Req.clientSecret }

    if ([string]::IsNullOrWhiteSpace($ClientId) -or [string]::IsNullOrWhiteSpace($ClientSecret)) {
      Send-JsonResponse -Context $Context -StatusCode 400 -Payload @{ ok = $false; error = "缺少 TDX Client ID 或 Client Secret" }
      return
    }

    $Endpoints = if ($Req.endpoints -and $Req.endpoints.Count -gt 0) { $Req.endpoints } else { Get-DefaultTdxEndpoints }
    $Res = Invoke-TdxFetch -ClientId $ClientId -ClientSecret $ClientSecret -Endpoints $Endpoints

    Send-JsonResponse -Context $Context -StatusCode 200 -Payload @{
      ok = $true
      data = $Res.data
      errors = $Res.errors
      fetchedAt = (Get-Date -Format "HH:mm:ss")
    }
  } catch {
    Send-JsonResponse -Context $Context -StatusCode 502 -Payload @{ ok = $false; error = $_.Exception.Message }
  }
}

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $AbsPath = $Context.Request.Url.AbsolutePath

    if ($AbsPath -eq "/api/tdx/status" -and $Context.Request.HttpMethod -eq "GET") {
      $HasEnv = (-not [string]::IsNullOrWhiteSpace($env:TDX_CLIENT_ID)) -and (-not [string]::IsNullOrWhiteSpace($env:TDX_CLIENT_SECRET))
      Send-JsonResponse -Context $Context -StatusCode 200 -Payload @{ ok = $true; configured = $HasEnv; mode = $(if ($HasEnv) { "local-env" } else { "manual" }) }
      continue
    }

    if ($AbsPath -eq "/api/tdx/live" -and $Context.Request.HttpMethod -eq "GET") {
      Handle-TdxLive -Context $Context
      continue
    }

    if ($AbsPath -eq "/api/tdx/proxy" -and $Context.Request.HttpMethod -eq "POST") {
      Handle-TdxProxy -Context $Context
      continue
    }

    $ReqPath = $AbsPath.TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($ReqPath)) { $ReqPath = "index.html" }

    $SafeRel = $ReqPath -replace '/', '\'
    $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $SafeRel))

    if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $FullPath -PathType Leaf)) {
      $Context.Response.StatusCode = 404
      $Bytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
      $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
      $Context.Response.Close()
      continue
    }

    $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
    $Context.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
    $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
    $Context.Response.ContentLength64 = $Bytes.Length
    $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Context.Response.Close()
  }
} finally {
  $Listener.Stop()
}
