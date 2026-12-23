# Geocodifica las farmacias de Castilla y León usando CartoCiudad (IGN).
# Genera data/farmacias-coords.json con caché incremental para no repetir peticiones.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts/geocodificar-farmacias.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/geocodificar-farmacias.ps1 -Limite 20

param(
  [int]$Limite = 0,
  [int]$PausaMs = 40,
  [int]$GuardarCada = 100,
  [string]$Salida = ''
)

$ErrorActionPreference = 'Stop'

$raiz = Split-Path -Parent $PSScriptRoot
if (-not $Salida) {
  $Salida = Join-Path $raiz 'data\farmacias-coords.json'
}
$carpetaSalida = Split-Path -Parent $Salida
if (-not (Test-Path $carpetaSalida)) {
  New-Item -ItemType Directory -Path $carpetaSalida -Force | Out-Null
}

$URL_FARMACIAS = 'https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets/registro-de-establecimientos-farmaceuticos-de-castilla-y-leon/exports/json'
$URL_CARTOCIUDAD = 'https://www.cartociudad.es/geocoder/api/geocoder/find?q='

$COD_PROVINCIA = @{
  'AVILA'      = '05'
  'BURGOS'     = '09'
  'LEON'       = '24'
  'PALENCIA'   = '34'
  'SALAMANCA'  = '37'
  'SEGOVIA'    = '40'
  'SORIA'      = '42'
  'VALLADOLID' = '47'
  'ZAMORA'     = '49'
}

function Quitar-Tildes([string]$texto) {
  if (-not $texto) { return '' }
  $norm = $texto.Normalize([System.Text.NormalizationForm]::FormD)
  $sb = New-Object System.Text.StringBuilder
  foreach ($ch in $norm.ToCharArray()) {
    $cat = [System.Globalization.CharUnicodeInfo]::GetUnicodeCategory($ch)
    if ($cat -ne [System.Globalization.UnicodeCategory]::NonSpacingMark) {
      [void]$sb.Append($ch)
    }
  }
  return $sb.ToString().ToUpperInvariant().Trim()
}

function Limpiar-Numero([string]$numero) {
  if (-not $numero) { return $null }
  $limpio = (Quitar-Tildes $numero) -replace [char]0x00BA, '' -replace '\s+', ' '
  $limpio = $limpio.Trim()
  if ($limpio -in @('', '0', 'S/N', 'SN', 'S.N.', 'SIN NUMERO')) {
    return $null
  }
  return $numero.Trim()
}

function Limpiar-Calle([string]$calle) {
  if (-not $calle) { return $null }
  $c = ($calle -replace '\s+', ' ').Trim()
  if (-not $c -or $c -in @('0', 'null')) { return $null }
  # Quita articulos entre parentesis tipo "REGUERA (LA)" o "CAÑO (DEL)"
  $c = ($c -replace '\s*\([^)]*\)', '').Trim()
  # Expande abreviaturas frecuentes de via
  $c = $c -replace '^(AVDA|AVD|AV)\.?\s+', 'AVENIDA '
  $c = $c -replace '^(PZA|PL)\.?\s+', 'PLAZA '
  $c = $c -replace '^(CTRA|CRTA)\.?\s+', 'CARRETERA '
  $c = $c -replace '^(CL\.?\s+|C/\s*)', 'CALLE '
  $c = $c -replace '^(PS|PSO)\.?\s+', 'PASEO '
  $c = $c -replace '^(TRVA|TRV)\.?\s+', 'TRAVESIA '
  $c = $c -replace '^(GLTA)\.?\s+', 'GLORIETA '
  return ($c -replace '\s+', ' ').Trim()
}

function Es-Coord-CyL([double]$lat, [double]$lon) {
  return ($lat -ge 39.9 -and $lat -le 43.4 -and $lon -ge -7.2 -and $lon -le -1.7)
}

function Guardar-Cache($cache, [string]$ruta) {
  $utf8SinBom = New-Object System.Text.UTF8Encoding $false
  $invariante = [System.Globalization.CultureInfo]::InvariantCulture
  $claves = $cache.Keys | Sort-Object
  $lineas = New-Object System.Collections.Generic.List[string]
  foreach ($k in $claves) {
    $v = $cache[$k]
    $lat = ([double]$v.lat).ToString('0.######', $invariante)
    $lon = ([double]$v.lon).ToString('0.######', $invariante)
    $prec = $v.precision
    $kEsc = $k.Replace('\', '\\').Replace('"', '\"')
    $lineas.Add("  `"$kEsc`": { `"lat`": $lat, `"lon`": $lon, `"precision`": `"$prec`" }")
  }
  $json = "{`n" + ($lineas -join ",`n") + "`n}`n"
  [System.IO.File]::WriteAllText($ruta, $json, $utf8SinBom)
}

function Cargar-Cache([string]$ruta) {
  $cache = @{}
  if (-not (Test-Path $ruta)) { return $cache }
  $contenido = [System.IO.File]::ReadAllText($ruta, [System.Text.Encoding]::UTF8)
  if (-not $contenido.Trim()) { return $cache }
  $obj = $contenido | ConvertFrom-Json
  foreach ($prop in $obj.PSObject.Properties) {
    $cache[$prop.Name] = @{
      lat       = [double]$prop.Value.lat
      lon       = [double]$prop.Value.lon
      precision = [string]$prop.Value.precision
    }
  }
  return $cache
}

Add-Type -AssemblyName System.Net.Http
$handler = New-Object System.Net.Http.HttpClientHandler
$http = New-Object System.Net.Http.HttpClient($handler)
$http.Timeout = [TimeSpan]::FromSeconds(15)
$http.DefaultRequestHeaders.UserAgent.ParseAdd('registro-centros-sanitarios-CYL/1.0')

function Descargar-UTF8([string]$url) {
  $bytes = $http.GetByteArrayAsync($url).GetAwaiter().GetResult()
  return [System.Text.Encoding]::UTF8.GetString($bytes)
}

function Consultar-CartoCiudad([string]$consulta, [string]$codProv) {
  if (-not $consulta) { return $null }
  $url = $URL_CARTOCIUDAD + [uri]::EscapeDataString($consulta)
  try {
    $txt = Descargar-UTF8 $url
    if (-not $txt -or -not $txt.Trim().StartsWith('{')) { return $null }
    $res = $txt | ConvertFrom-Json
    if ($res.comunidadAutonomaCode -ne '07') { return $null }
    if ($codProv -and $res.provinceCode -ne $codProv) { return $null }
    $lat = [double]$res.lat
    $lon = [double]$res.lng
    if (-not (Es-Coord-CyL $lat $lon)) { return $null }

    $tipo = ([string]$res.type).ToLowerInvariant()
    $precision = switch ($tipo) {
      'portal'    { 'portal' }
      'callejero' { 'calle' }
      'calle'     { 'calle' }
      default     { 'localidad' }
    }
    return @{
      lat       = [Math]::Round($lat, 6)
      lon       = [Math]::Round($lon, 6)
      precision = $precision
      tipo      = $tipo
    }
  } catch {
    return $null
  }
}

function Geocodificar-Farmacia($f) {
  $provKey = Quitar-Tildes $f.provincia
  $codProv = $COD_PROVINCIA[$provKey]
  $calle = Limpiar-Calle $f.calle
  $numero = Limpiar-Numero $f.numero
  $loc = ([string]$f.localidad).Trim()
  $muni = ([string]$f.municipio).Trim()
  $prov = ([string]$f.provincia).Trim()

  $consultasCalle = New-Object System.Collections.Generic.List[string]
  if ($calle -and $loc) {
    if ($numero) { $consultasCalle.Add("$calle $numero, $loc") }
    $consultasCalle.Add("$calle, $loc")
  }
  if ($calle -and $muni -and (Quitar-Tildes $muni) -ne (Quitar-Tildes $loc)) {
    if ($numero) { $consultasCalle.Add("$calle $numero, $muni") }
    $consultasCalle.Add("$calle, $muni")
  }
  # Si sigue sin encontrarse, prueba sin tipo de via delante (ej. "CALLE DOMINGO LABAJO" -> "DOMINGO LABAJO")
  $calleSinVia = if ($calle) { ($calle -replace '^(CALLE|AVENIDA|PLAZA|CARRETERA|PASEO|TRAVESIA|GLORIETA|RONDA|CAMINO|PARQUE|URB\.?|URBANIZACION|POLIGONO|BARRIO)\s+', '').Trim() } else { '' }
  if ($calleSinVia -and $calleSinVia -ne $calle -and $loc) {
    if ($numero) { $consultasCalle.Add("$calleSinVia $numero, $loc") }
    else { $consultasCalle.Add("$calleSinVia, $loc") }
  }

  $respaldoLocalidad = $null
  foreach ($q in $consultasCalle) {
    $res = Consultar-CartoCiudad $q $codProv
    if ($PausaMs -gt 0) { Start-Sleep -Milliseconds $PausaMs }
    if ($res) {
      if ($res.precision -eq 'portal') { return $res }
      if ($res.precision -eq 'calle') {
        if (-not $respaldoLocalidad -or $respaldoLocalidad.precision -eq 'localidad') {
          $respaldoLocalidad = $res
        }
        return $res
      }
      if (-not $respaldoLocalidad) { $respaldoLocalidad = $res }
    }
  }

  if ($respaldoLocalidad) { return $respaldoLocalidad }

  # Respaldo final: centro de la localidad o municipio (con y sin provincia)
  $consultasLoc = New-Object System.Collections.Generic.List[string]
  if ($loc) {
    $consultasLoc.Add("$loc, $prov")
    $consultasLoc.Add($loc)
  }
  if ($muni -and (Quitar-Tildes $muni) -ne (Quitar-Tildes $loc)) {
    $consultasLoc.Add("$muni, $prov")
    $consultasLoc.Add($muni)
  }

  foreach ($q in $consultasLoc) {
    $res = Consultar-CartoCiudad $q $codProv
    if ($PausaMs -gt 0) { Start-Sleep -Milliseconds $PausaMs }
    if ($res) {
      return @{
        lat       = $res.lat
        lon       = $res.lon
        precision = 'localidad'
        tipo      = $res.tipo
      }
    }
  }

  return $null
}

Write-Host 'Descargando listado de farmacias...'
$raw = Descargar-UTF8 $URL_FARMACIAS
$farmacias = $raw | ConvertFrom-Json
Write-Host "Total en la API: $($farmacias.Count)"

$cache = Cargar-Cache $Salida
Write-Host "En cache: $($cache.Count)"

$pendientes = @($farmacias | Where-Object { -not $cache.ContainsKey([string]$_.num_reg) })
if ($Limite -gt 0 -and $pendientes.Count -gt $Limite) {
  $pendientes = $pendientes | Select-Object -First $Limite
}
Write-Host "Pendientes de geocodificar: $($pendientes.Count)"

$stats = @{ portal = 0; calle = 0; localidad = 0; fallo = 0 }
$fallidas = New-Object System.Collections.Generic.List[string]
$procesadas = 0
$inicio = Get-Date

foreach ($f in $pendientes) {
  $procesadas++
  $id = [string]$f.num_reg
  $res = Geocodificar-Farmacia $f
  if ($res) {
    $cache[$id] = @{
      lat       = $res.lat
      lon       = $res.lon
      precision = $res.precision
    }
    $stats[$res.precision]++
  } else {
    $stats.fallo++
    $fallidas.Add("$id | $($f.calle), $($f.numero) | $($f.localidad) ($($f.municipio)) | $($f.provincia)")
  }

  if ($procesadas % $GuardarCada -eq 0 -or $procesadas -eq $pendientes.Count) {
    Guardar-Cache $cache $Salida
    $transcurrido = [Math]::Round(((Get-Date) - $inicio).TotalSeconds, 1)
    Write-Host "[$procesadas/$($pendientes.Count)] ${transcurrido}s | portal=$($stats.portal) calle=$($stats.calle) localidad=$($stats.localidad) fallo=$($stats.fallo)"
  }
}

$http.Dispose()

$totalCache = @{ portal = 0; calle = 0; localidad = 0 }
foreach ($v in $cache.Values) {
  if ($totalCache.ContainsKey($v.precision)) { $totalCache[$v.precision]++ }
}

Write-Host ''
Write-Host "Resumen final cache ($Salida): $($cache.Count) / $($farmacias.Count)"
Write-Host "  portal:    $($totalCache.portal)"
Write-Host "  calle:     $($totalCache.calle)"
Write-Host "  localidad: $($totalCache.localidad)"
Write-Host "  sin ubicar en esta ejecucion: $($stats.fallo)"

if ($fallidas.Count -gt 0) {
  Write-Host ''
  Write-Host 'Ejemplos sin geocodificar (max 20):'
  $fallidas | Select-Object -First 20 | ForEach-Object { Write-Host "  - $_" }
}
