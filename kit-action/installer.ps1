# Kit d'installation local : LEXOS CODEX + 3-2-1 Action + REA
#   -Dossier <chemin>   dossier de 3-2-1-action, s'il n'est pas à l'endroit habituel
#   -Verifier           vérifie seulement, ne change rien
param([string]$Dossier = '', [switch]$Verifier)
$ErrorActionPreference = 'Stop'
$lexos = Split-Path -Parent $PSScriptRoot
$reglage = Join-Path $lexos 'action321.config.json'
$depot = 'https://github.com/alexmarceauprevost812-source/3-2-1-action-.git'

function Show-Ok($t) { Write-Host "  [OK] $t" -ForegroundColor Green }
function Show-Note($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Stop-Kit($t) { Write-Host "  [X]  $t" -ForegroundColor Red; exit 1 }
function Invoke-Npm([string]$ou, [string[]]$quoi) {
  Push-Location $ou
  try { & npm.cmd @quoi; if ($LASTEXITCODE -ne 0) { Stop-Kit "npm $($quoi -join ' ') a échoué dans $ou" } }
  finally { Pop-Location }
}

Write-Host "`n  LEXOS CODEX + 3-2-1 Action : installation locale`n" -ForegroundColor DarkYellow

# 1. Node.js
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Stop-Kit 'Node.js introuvable : installe la version 22 ou plus depuis https://nodejs.org' }
$version = (& node -p 'process.versions.node')
if ([int]$version.Split('.')[0] -lt 22) { Stop-Kit "Node.js $version est trop vieux : il faut la version 22 ou plus." }
Show-Ok "Node.js $version"

# 2. Dossier de 3-2-1 Action
if (-not $Dossier -and (Test-Path $reglage)) { $Dossier = (Get-Content $reglage -Raw -Encoding UTF8 | ConvertFrom-Json).dossier }
if (-not $Dossier) { $Dossier = Join-Path $env:USERPROFILE '3-2-1-action-' }
$present = Test-Path (Join-Path $Dossier 'package.json')
if ($present) { Show-Ok "3-2-1 Action : $Dossier" }
elseif ($Verifier) { Show-Note "3-2-1 Action absent de $Dossier (le kit proposera de le télécharger)" }
else {
  Show-Note "3-2-1 Action n'est pas dans $Dossier"
  if (Test-Path $Dossier) { Stop-Kit 'Ce dossier existe mais ne contient pas 3-2-1 Action. Relance avec -Dossier <chemin>.' }
  if ((Read-Host '  Le télécharger depuis GitHub ? (o/N)') -notmatch '^(o|oui|y|yes)$') { Stop-Kit 'Installation annulée, rien n''a été changé.' }
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Stop-Kit 'Git introuvable : installe-le depuis https://git-scm.com' }
  & git clone $depot $Dossier
  if ($LASTEXITCODE -ne 0) { Stop-Kit 'Le téléchargement a échoué.' }
}

# 3. REA (facultatif)
$rea = Test-Path "$env:APPDATA\npm\node_modules\rea-agents\scripts\rea.mjs"
if ($rea) { Show-Ok 'REA est installé' }
elseif ($Verifier) { Show-Note 'REA absent (le kit proposera de l''installer)' }
elseif ((Read-Host '  Installer REA, pour analyser des programmes ? (o/N)') -match '^(o|oui|y|yes)$') {
  Invoke-Npm $lexos @('install', '-g', 'rea-agents@6.10.1')
  Show-Ok 'REA est installé'
}
if ($rea -and -not $env:GHIDRA_INSTALL_DIR -and -not (Test-Path "$env:LOCALAPPDATA\LexosOutils\ghidra")) {
  Show-Note 'Sans Ghidra, REA ne décompile pas. Pour l''ajouter (environ 2 Go) : kit-action\installer-ghidra.ps1'
}

# 4. Modèles Ollama
try {
  $n = @((Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3).models).Count
  if ($n) { Show-Ok "Ollama : $n modèle(s)" } else { Show-Note 'Ollama tourne mais ne voit aucun modèle (Settings > Model location).' }
} catch { Show-Note 'Ollama est éteint : le raccourci le démarrera.' }

if ($Verifier) {
  if ($present) {
    if (Test-Path (Join-Path $Dossier 'dist\index.js')) { Show-Ok '3-2-1 Action est compilé' } else { Show-Note '3-2-1 Action sera compilé' }
    if (Test-Path (Join-Path $Dossier '.env')) { Show-Ok 'Réglages .env présents' } else { Show-Note 'Les réglages .env seront créés' }
  }
  Write-Host "`n  Vérification seulement : rien n'a été changé.`n"
  exit 0
}

# 5. Préparer 3-2-1 Action (seulement ce qui manque)
if (-not (Test-Path (Join-Path $Dossier 'node_modules'))) { Invoke-Npm $Dossier @('ci') }
if (-not (Test-Path (Join-Path $Dossier 'dist\index.js'))) { Invoke-Npm $Dossier @('run', 'build') }
$env321 = Join-Path $Dossier '.env'
if (-not (Test-Path $env321)) { Copy-Item (Join-Path $Dossier '.env.example') $env321 }
Show-Ok '3-2-1 Action est prêt'

# 6. Préparer LEXOS CODEX
$r = @{}
if (Test-Path $reglage) { (Get-Content $reglage -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $r[$_.Name] = $_.Value } }
$r.dossier = (Resolve-Path $Dossier).Path
[IO.File]::WriteAllText($reglage, ($r | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
if (-not (Test-Path (Join-Path $lexos 'node_modules'))) { Invoke-Npm $lexos @('ci') }
Invoke-Npm $lexos @('run', 'build')
Show-Ok 'LEXOS CODEX est compilé et branché'

# 7. Raccourci sur le bureau
$bureau = [Environment]::GetFolderPath('Desktop')
# L'ancien raccourci ouvre l'app sans démarrer le serveur : on en garde une copie pour lancer.ps1
$ancien = Join-Path $bureau 'LEXOS CODEX.lnk'
if (Test-Path $ancien) { Copy-Item $ancien (Join-Path $PSScriptRoot 'app.lnk') -Force }
$lien = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $bureau 'LEXOS CODEX + Action.lnk'))
$lien.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$lien.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\lancer.ps1`""
$lien.WorkingDirectory = $lexos
$lien.WindowStyle = 7
$lien.IconLocation = "$PSScriptRoot\lexos.ico,0"
$lien.Save()
Show-Ok 'Raccourci « LEXOS CODEX + Action » créé sur le bureau'

# 8. ComfyUI : utile pour les images et les vidéos, pas pour les voix
Write-Host "`n  État des IA locales :"
Push-Location $Dossier
try { & node dist\installer.js --liste | Select-String 'Node|compil|\.env' | ForEach-Object { Write-Host "  $($_.Line.Trim())" } } finally { Pop-Location }
Write-Host '  Images et vidéos : ComfyUI et ses modèles sont nécessaires (voir workflows\README.md de 3-2-1 Action).'
Write-Host "`n  C'est fini ! Ouvre « LEXOS CODEX + Action » sur ton bureau, puis le bouton Action dans le chat.`n" -ForegroundColor Green
