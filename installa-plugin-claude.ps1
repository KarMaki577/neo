# ============================================================
#  PLUGIN DI CLAUDE CODE (+ programmi che servono) E VERIFICA
#  Si avvia con installa-plugin-claude.bat (o dal pulsante in Neo: Sistema -> Estensioni).
#  Si puo' rilanciare quando vuoi: aggiorna quello che c'e' gia' e installa quello che manca.
#  Con -SoloVerifica controlla soltanto, senza installare niente.
#  Con -Automatico risponde Si a tutto e salta le chiavi (si mettono in Neo: pulsante Strix -> Modello).
# ============================================================
param([switch]$SoloVerifica, [switch]$Automatico)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Data = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $Data | Out-Null
$LogFile = Join-Path $Data 'installa-plugin.log'
try { Start-Transcript -Path $LogFile -Force | Out-Null } catch { }
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$env:CI = $null

function Titolo($t) { Write-Host ''; Write-Host "=== $t ===" -ForegroundColor Cyan }
function Ok($t) { Write-Host "[ok] $t" -ForegroundColor Green }
function Ko($t) { Write-Host "[!!] $t" -ForegroundColor Yellow }
function Info($t) { Write-Host "[..] $t" }
function Chiedi($domanda) {
  if ($Automatico) { Write-Host "$domanda -> si (automatico)"; return $true }
  $r = Read-Host "$domanda [S/n]"
  return ($r -eq '' -or $r -match '^[sSyY]')
}
function Aggiorna-Path {
  $parti = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'),
             "$env:USERPROFILE\.local\bin", "$env:APPDATA\npm", "$env:USERPROFILE\.bun\bin")
  $env:Path = ($parti | Where-Object { $_ }) -join ';'
}
function Trova($nome) {
  # preferisce .exe/.cmd ai wrapper .ps1 di npm (che mostrano in rosso anche i messaggi innocui)
  $c = Get-Command $nome -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $c) { $c = Get-Command $nome -ErrorAction SilentlyContinue | Select-Object -First 1 }
  if ($c) { return $c.Source }
  return $null
}
function Porta-Aperta($porta) {
  try { $t = New-Object Net.Sockets.TcpClient; $a = $t.BeginConnect('127.0.0.1', $porta, $null, $null)
        $ok = $a.AsyncWaitHandle.WaitOne(400); if ($ok) { $t.EndConnect($a) }; $t.Close(); return $ok } catch { return $false }
}
function Scrivi-Env($chiave, $valore) {
  $f = Join-Path $Root '.env'
  $righe = @(); if (Test-Path $f) { $righe = @(Get-Content $f -Encoding UTF8) }
  $trovata = $false
  for ($i = 0; $i -lt $righe.Count; $i++) { if ($righe[$i] -match "^\s*$chiave\s*=") { $righe[$i] = "$chiave=$valore"; $trovata = $true } }
  if (-not $trovata) { $righe += "$chiave=$valore" }
  [IO.File]::WriteAllLines($f, [string[]]$righe, (New-Object Text.UTF8Encoding($false)))
}

Aggiorna-Path
Write-Host '============================================================'
Write-Host '  PLUGIN DI CLAUDE CODE PER NEO' -ForegroundColor Cyan
Write-Host '============================================================'

# ------------------------------------------------------------ Claude Code
$Claude = Trova 'claude'
if (-not $Claude) {
  foreach ($c in @("$env:APPDATA\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe", "$env:USERPROFILE\.local\bin\claude.exe", "$env:APPDATA\npm\claude.cmd")) {
    if (Test-Path $c) { $Claude = $c; break }
  }
}
if (-not $Claude) {
  Ko 'Claude Code non trovato. Installalo in PowerShell con:  irm https://claude.ai/install.ps1 | iex   poi rilancia questo file.'
  try { Stop-Transcript | Out-Null } catch { }
  exit 1
}
Ok ("Claude Code: " + ((& $Claude --version 2>$null) -join ' '))

$Marketplace = @(
  @{ nome = 'neo-kit'; sorgente = (Join-Path $Root 'claude-plugins') },
  @{ nome = 'claude-plugins-official'; sorgente = 'anthropics/claude-plugins-official' },
  @{ nome = 'thedotmack'; sorgente = 'thedotmack/claude-mem' },
  @{ nome = 'gsap-skills'; sorgente = 'greensock/gsap-skills' }
)
$Plugin = @(
  'claude-mem@thedotmack', 'superpowers@claude-plugins-official', 'claude-code-setup@claude-plugins-official',
  'gsap-skills@gsap-skills', 'strix@neo-kit', 'agent-reach@neo-kit', 'lenis@neo-kit', 'react-bits@neo-kit',
  'freellmapi@neo-kit', 'omniroute@neo-kit'
)

if (-not $SoloVerifica) {
  # ---------------------------------------------------------- 1. marketplace e plugin
  Titolo '1/4  Plugin di Claude Code'
  foreach ($m in $Marketplace) {
    Info "Marketplace $($m.nome)"
    & $Claude plugin marketplace add $m.sorgente 2>&1 | ForEach-Object { "    $_" }
    & $Claude plugin marketplace update $m.nome 2>&1 | Out-Null
  }
  foreach ($p in $Plugin) {
    Info "Plugin $p"
    & $Claude plugin install $p 2>&1 | ForEach-Object { "    $_" }
    & $Claude plugin update $p 2>&1 | Out-Null
  }

  # ---------------------------------------------------------- 2. programmi
  Titolo '2/4  Programmi (Strix, Agent Reach, OmniRoute, FreeLLMAPI)'
  # uv installa Strix e Agent Reach e scarica da solo il Python giusto (Strix vuole 3.12+)
  if (-not (Trova 'uv')) {
    Info 'Installo uv (installa programmi da riga di comando, non serve la password di amministratore)'
    powershell -NoProfile -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex" 2>&1 | Select-Object -Last 2 | ForEach-Object { "    $_" }
    Aggiorna-Path
  }
  if (Trova 'uv') {
    Ok ("uv " + ((& uv --version 2>$null) -join ' '))
    Info 'Strix (strix-agent)'
    & uv tool install --upgrade --python 3.12 strix-agent 2>&1 | Select-Object -Last 3 | ForEach-Object { "    $_" }
    Info 'Agent Reach'
    if (Trova 'agent-reach') { & agent-reach update 2>&1 | Out-Null }
    else { & uv tool install --force 'https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip' 2>&1 | Select-Object -Last 3 | ForEach-Object { "    $_" } }
    & uv tool update-shell 2>&1 | Out-Null
    Aggiorna-Path
    if (Trova 'agent-reach') {
      Info 'Agent Reach: attivo i canali predefiniti'
      $r = (& agent-reach setup 2>$null | Out-String)
      try { $j = $r | ConvertFrom-Json; if ($j.ok) { Ok 'Agent Reach pronto' } else { Ko ("Agent Reach: " + $j.error.message + " " + $j.error.hint) } } catch { "    $r" }
    }
  } else { Ko 'uv non installato: salto Strix e Agent Reach. Installa uv da https://docs.astral.sh/uv/ e rilancia.' }

  if (Trova 'omniroute') { Ok ("OmniRoute gia installato " + ((& omniroute --version 2>$null) -join ' ') + "  (per aggiornarlo: npm install -g omniroute)") }
  elseif (Trova 'npm') {
    Info 'OmniRoute (npm, qualche minuto)'
    & npm install -g --allow-scripts=omniroute,keytar,onnxruntime-node,@parcel/watcher,@swc/core,protobufjs,esbuild omniroute 2>&1 | Select-Object -Last 3 | ForEach-Object { "    $_" }
  } else { Ko 'npm non trovato: installa Node.js (https://nodejs.org) per OmniRoute.' }

  if (Trova 'npx') {
    Info 'React Bits: preparo il server MCP shadcn (cosi la prima connessione non va in timeout)'
    & npx -y shadcn@latest --version 2>&1 | Out-Null
  }
  $FreeExe = Join-Path $env:LOCALAPPDATA 'Programs\freellmapi-desktop\FreeLLMAPI.exe'
  if ((Test-Path $FreeExe) -or (Porta-Aperta 31415) -or (Porta-Aperta 3001)) { Ok 'FreeLLMAPI gia installato' }
  elseif (Chiedi 'Installo FreeLLMAPI (app desktop con icona nella tray)?') {
    try {
      $rel = Invoke-RestMethod -UseBasicParsing 'https://api.github.com/repos/tashfeenahmed/freellmapi/releases/latest' -Headers @{ 'User-Agent' = 'neo' }
      $asset = $rel.assets | Where-Object { $_.name -like '*Setup*.exe' } | Select-Object -First 1
      if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -like '*.exe' } | Select-Object -First 1 }
      $dest = Join-Path $env:TEMP $asset.name
      Info "Scarico $($asset.name)"
      Invoke-WebRequest -UseBasicParsing $asset.browser_download_url -OutFile $dest
      Start-Process -FilePath $dest -Wait
      Ok 'FreeLLMAPI installato'
    } catch { Ko "FreeLLMAPI non installato: $($_.Exception.Message). Scaricalo da https://github.com/tashfeenahmed/freellmapi/releases/latest" }
  }

  # Docker Desktop su Windows ha bisogno di WSL (e della virtualizzazione accesa nel BIOS)
  if ((Trova 'docker') -or (Test-Path "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe")) {
    & wsl.exe --status 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Ko 'WSL non installato: Docker Desktop non puo partire senza.'
      if (Chiedi 'Installo WSL? (Windows chiede il permesso di amministratore, poi serve un riavvio)') {
        try { Start-Process -FilePath 'wsl.exe' -ArgumentList '--install', '--no-distribution' -Verb RunAs -Wait; Ok 'WSL installato: riavvia il PC' }
        catch { Ko "WSL non installato: $($_.Exception.Message)" }
      }
    } else { Ok 'WSL presente' }
  }
  if (-not (Trova 'docker') -and -not (Test-Path "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe")) {
    Ko 'Docker non trovato: Strix lo usa per la sua sandbox.'
    if ((Trova 'winget') -and (Chiedi 'Installo Docker Desktop con winget? (serve un riavvio)')) {
      winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
    }
  }

  # ---------------------------------------------------------- 3. memoria e chiavi
  Titolo '3/4  claude-mem e chiavi'
  # claude-mem vuole Node.js 20 oppure 22 o piu recente (la 21 non va bene)
  $nodeV = 0
  if (Trova 'node') { try { $nodeV = [int](((& node --version) -replace '^v', '').Split('.')[0]) } catch { } }
  if ($nodeV -eq 21 -or ($nodeV -gt 0 -and $nodeV -lt 20)) {
    Ko "Node.js v$nodeV non va bene per claude-mem (serve la 22 o piu recente)."
    if ((Trova 'winget') -and (Chiedi 'Aggiorno Node.js alla versione LTS con winget?')) {
      winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
      Aggiorna-Path
      Ok ("Node.js " + ((& node --version 2>$null) -join ' '))
    }
  }
  if (Trova 'claude-mem') { Ok 'claude-mem gia configurato (per rifare la configurazione: npx claude-mem install)' }
  elseif (Chiedi 'Configuro adesso claude-mem (memoria tra le sessioni; si apre una pagina nel browser)?') {
    & npx -y claude-mem@latest install 2>&1 | ForEach-Object { "    $_" }
  } else { Info 'claude-mem: lo configuri quando vuoi con  npx claude-mem install' }

  if ($Automatico) { Info 'Chiavi FreeLLMAPI e OmniRoute: si inseriscono in Neo (pulsante Strix -> Modello che usa Strix)' }
  else {
  Write-Host ''
  Write-Host 'FreeLLMAPI: la chiave API unificata (freellmapi-...) si copia nell''app: Chiavi -> Chiave API unificata -> Copia'
  $k = Read-Host 'Incollala qui (Invio per saltare)'
  if ($k.Trim()) {
    [Environment]::SetEnvironmentVariable('FREELLMAPI_API_KEY', $k.Trim(), 'User'); $env:FREELLMAPI_API_KEY = $k.Trim()
    Scrivi-Env 'FREELLMAPI_API_KEY' $k.Trim(); Ok 'Chiave FreeLLMAPI salvata (variabile utente + .env di Neo)'
  }
  Write-Host 'OmniRoute: la chiave API si crea nella sua dashboard (http://localhost:20128, sezione API Keys)'
  $k = Read-Host 'Incollala qui (Invio per saltare)'
  if ($k.Trim()) { Scrivi-Env 'OMNIROUTE_API_KEY' $k.Trim(); Ok 'Chiave OmniRoute salvata nel .env di Neo' }
  }
}

# ------------------------------------------------------------ 4. verifica
Titolo '4/4  Verifica'
Aggiorna-Path
$problemi = New-Object System.Collections.ArrayList
$esitoPlugin = [ordered]@{}
$lista = @()
try { $lista = (& $Claude plugin list --json 2>$null | Out-String) | ConvertFrom-Json } catch { $lista = @() }
foreach ($p in $Plugin) {
  $v = $lista | Where-Object { $_.id -eq $p } | Select-Object -First 1
  if ($v -and $v.enabled) { Ok "plugin $p ($($v.version))"; $esitoPlugin[$p] = 'ok' }
  elseif ($v) { Ko "plugin $p installato ma disattivato"; $esitoPlugin[$p] = 'disattivato'; [void]$problemi.Add("Plugin $p disattivato: claude plugin enable $p") }
  else { Ko "plugin $p NON installato"; $esitoPlugin[$p] = 'mancante'; [void]$problemi.Add("Plugin $p non installato") }
}

$esitoProg = [ordered]@{}
function Controlla($nome, $comando, $argomenti, $aiuto) {
  $exe = Trova $comando
  if (-not $exe) { Ko "$nome non trovato"; $script:esitoProg[$nome] = 'mancante'; [void]$script:problemi.Add("$nome non installato. $aiuto"); return }
  $out = (& $exe @argomenti 2>&1 | Select-Object -First 1) -join ' '
  Ok "$nome  $out"; $script:esitoProg[$nome] = 'ok'
}
Controlla 'Strix' 'strix' @('--version') 'Rilancia questo file (usa uv).'
Controlla 'Agent Reach' 'agent-reach' @('version') 'Rilancia questo file (usa uv).'
Controlla 'OmniRoute' 'omniroute' @('--version') 'npm install -g omniroute'
& wsl.exe --status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { [void]$problemi.Add('WSL non installato: Docker non puo partire (rilancia questo file e accetta, poi riavvia; serve la virtualizzazione accesa nel BIOS)') }
$dockerExe = Trova 'docker'
if (-not $dockerExe -and (Test-Path "$env:ProgramFiles\Docker\Docker\resources\bin\docker.exe")) { $dockerExe = "$env:ProgramFiles\Docker\Docker\resources\bin\docker.exe" }
if ($dockerExe) {
  & $dockerExe info 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) { Ok 'Docker acceso'; $esitoProg['Docker'] = 'ok' }
  else { Ko 'Docker installato ma spento: apri Docker Desktop'; $esitoProg['Docker'] = 'spento'; [void]$problemi.Add('Docker spento: apri Docker Desktop prima di usare Strix') }
} else { Ko 'Docker non installato'; $esitoProg['Docker'] = 'mancante'; [void]$problemi.Add('Docker Desktop non installato (serve a Strix in locale)') }
$FreeExe = Join-Path $env:LOCALAPPDATA 'Programs\freellmapi-desktop\FreeLLMAPI.exe'
if ((Porta-Aperta 31415) -or (Porta-Aperta 3001)) { Ok 'FreeLLMAPI acceso'; $esitoProg['FreeLLMAPI'] = 'ok' }
elseif (Test-Path $FreeExe) { Ko 'FreeLLMAPI installato ma spento'; $esitoProg['FreeLLMAPI'] = 'spento'; [void]$problemi.Add('FreeLLMAPI spento: aprilo dal menu Start') }
else { Ko 'FreeLLMAPI non installato'; $esitoProg['FreeLLMAPI'] = 'mancante'; [void]$problemi.Add('FreeLLMAPI non installato') }
$nv = ((& node --version 2>$null) -join '')
if ($nv -match '^v21\.') { [void]$problemi.Add("Node.js $nv troppo vecchio per claude-mem: rilancia questo file e accetta l'aggiornamento di Node.js") }
if (Trova 'claude-mem') { Ok 'claude-mem pronto'; $esitoProg['claude-mem'] = 'ok' }
else { Ko 'claude-mem: manca il suo programma (npx claude-mem install)'; $esitoProg['claude-mem'] = 'da configurare'; [void]$problemi.Add('claude-mem da configurare: npx claude-mem install') }
if (-not [Environment]::GetEnvironmentVariable('FREELLMAPI_API_KEY', 'User')) { [void]$problemi.Add('Chiave FreeLLMAPI non impostata (serve al suo server MCP)') }

Write-Host ''
Info 'Server MCP visti da Claude Code:'
& $Claude mcp list 2>&1 | ForEach-Object { "    $_" }

$mcp = @(
  'plugin:claude-mem:mcp-search  (memoria; parte con il programma claude-mem)',
  'plugin:freellmapi:freellmapi  (http://127.0.0.1:31415/mcp; app accesa, Server MCP acceso in Chiavi -> Agenti, FREELLMAPI_API_KEY)',
  'plugin:omniroute:omniroute  (omniroute --mcp)',
  'plugin:react-bits:shadcn  (npx shadcn mcp; serve un progetto con components.json)'
)
$report = [ordered]@{
  data = (Get-Date).ToString('dd/MM/yyyy HH:mm')
  tutto_ok = ($problemi.Count -eq 0)
  plugin = $esitoPlugin
  programmi = $esitoProg
  problemi = @($problemi)
  mcp_da_verificare = $mcp
}
$json = $report | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $Data 'verifica-plugin.json'), $json, (New-Object Text.UTF8Encoding($false)))

Write-Host ''
if ($problemi.Count -eq 0) { Write-Host 'TUTTO A POSTO.' -ForegroundColor Green }
else { Write-Host "DA SISTEMARE ($($problemi.Count)):" -ForegroundColor Yellow; $problemi | ForEach-Object { Write-Host "  - $_" } }
Write-Host ''
Write-Host 'In Claude Code scrivi /mcp per controllare questi server MCP:' -ForegroundColor Cyan
$mcp | ForEach-Object { Write-Host "  - $_" }
Write-Host ''
Write-Host "Registro completo: $LogFile"
try { Stop-Transcript | Out-Null } catch { }
