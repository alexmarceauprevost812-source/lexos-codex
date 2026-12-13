# Installe Ghidra et un Java portable pour que REA puisse décompiler.
# Tout va dans %LOCALAPPDATA%\LexosOutils ; pour désinstaller, supprime ce dossier.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = Join-Path $env:LOCALAPPDATA 'LexosOutils'
$reglage = Join-Path (Split-Path -Parent $PSScriptRoot) 'action321.config.json'
$minimumGo = 10

$libre = (New-Object IO.DriveInfo ($env:LOCALAPPDATA.Substring(0, 1))).AvailableFreeSpace / 1GB
if ($libre -lt $minimumGo) { Write-Host ("Seulement {0:N1} Go libres : il en faut {1}. Rien n'a été installé." -f $libre, $minimumGo); exit 1 }

# Télécharge, vérifie l'empreinte officielle, puis décompresse dans un dossier neuf
function Install-Zip([string]$nom, [string]$url, [string]$sha256, [string]$temoin) {
  $cible = Join-Path $base $nom
  $trouve = { Get-ChildItem $cible -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.FullName $temoin) } | Select-Object -First 1 -Expand FullName }
  $deja = & $trouve
  if ($deja) { Write-Host "  [OK] $nom déjà installé"; return $deja }
  New-Item -ItemType Directory -Force $cible | Out-Null
  $zip = Join-Path $cible 'telechargement.zip'
  Write-Host "  Téléchargement de $nom..."
  & curl.exe -fL --silent --show-error --retry 3 -o $zip $url
  if ($LASTEXITCODE -ne 0) { throw "Téléchargement de $nom échoué" }
  if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sha256) { Remove-Item $zip; throw "Empreinte de $nom incorrecte : fichier refusé" }
  & "$env:SystemRoot\System32\tar.exe" -xf $zip -C $cible
  if ($LASTEXITCODE -ne 0) { throw "Décompression de $nom échouée" }
  Remove-Item $zip
  $fini = & $trouve
  if (-not $fini) { throw "$nom est incomplet" }
  Write-Host "  [OK] $nom installé"
  return $fini
}

$jdk = (Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/25/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse')[0].binary.package
$java = Install-Zip 'java25' $jdk.link $jdk.checksum 'bin\java.exe'
$ghidra = Install-Zip 'ghidra' 'https://github.com/NationalSecurityAgency/ghidra/releases/download/Ghidra_12.2_build/ghidra_12.2_PUBLIC_20261016.zip' '2c2cd776db3c1f6a097ba418922378ac3649cadd5e844a6f5f088ae628a7be67' 'support\analyzeHeadless.bat'

$r = @{}
if (Test-Path $reglage) { (Get-Content $reglage -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $r[$_.Name] = $_.Value } }
$r.ghidra = $ghidra
$r.java = $java
[IO.File]::WriteAllText($reglage, ($r | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
$taille = (Get-ChildItem $base -Recurse -File | Measure-Object Length -Sum).Sum / 1GB
Write-Host ("  Installé : {0:N1} Go. Redémarre LEXOS CODEX pour t'en servir." -f $taille)
