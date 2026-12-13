# Démarre le serveur de LEXOS CODEX (caché) s'il ne tourne pas déjà, puis ouvre l'app.
$lexos = Split-Path -Parent $PSScriptRoot
$adresse = 'http://localhost:4173'

function Test-Page { try { $null = Invoke-WebRequest $adresse -UseBasicParsing -TimeoutSec 2; $true } catch { $false } }
function Test-Pont {
  try { $null = Invoke-RestMethod "$adresse/action321/etat" -Method Post -Headers @{ 'X-Lexos-Action' = '1' } -ContentType 'application/json' -Body '{}' -TimeoutSec 3; $true } catch { $false }
}
function Show-Message($t) {
  Add-Type -AssemblyName System.Windows.Forms
  $null = [Windows.Forms.MessageBox]::Show($t, 'LEXOS CODEX + Action')
}

# Ollama : s'il est éteint, on le démarre avec les modèles de la clé USB (peu importe sa lettre)
function Get-Modeles { try { @((Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3).models).Count } catch { -1 } }
function Find-Modeles {
  foreach ($d in [IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and $_.DriveType -eq 'Removable' }) {
    $m = Join-Path $d.Name 'ollama\models'
    if (Get-ChildItem (Join-Path $m 'manifests*') -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1) { return $m }
  }
}
$nombre = Get-Modeles
if ($nombre -lt 1) {
  $cle = Find-Modeles
  if (-not $cle) { Show-Message 'Je ne trouve pas tes modèles : branche la clé USB, puis rouvre LEXOS CODEX.' }
  if ($nombre -eq 0 -and $cle) {
    Show-Message "Ollama tourne, mais ne regarde pas dans ta clé. Dans Ollama : Settings > Model location > $cle"
  } elseif ($nombre -lt 0) {
    $ollama = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
    if (Test-Path $ollama) {
      if ($cle) { $env:OLLAMA_MODELS = $cle }
      $env:OLLAMA_NOPRUNE = '1' # ne jamais faire le ménage dans la clé
      Start-Process $ollama -ArgumentList 'serve' -WindowStyle Hidden
    }
  }
}

if (Test-Page) {
  if (-not (Test-Pont)) {
    Show-Message "Un ancien serveur LEXOS CODEX tourne encore, sans 3-2-1 Action. Ferme la fenêtre « LEXOS CODEX Serveur », puis recommence."
    exit 1
  }
} else {
  Start-Process node -ArgumentList 'node_modules\vite\bin\vite.js', 'preview', '--port', '4173', '--strictPort' -WorkingDirectory $lexos -WindowStyle Hidden
  $essais = 0
  while (-not (Test-Page)) {
    if (++$essais -gt 30) { Show-Message "Le serveur n'a pas démarré. Relance kit-action\installer.bat."; exit 1 }
    Start-Sleep -Milliseconds 500
  }
}

# L'app déjà installée dans Edge (copie de son raccourci, faite par le kit) si elle existe, sinon le navigateur
$app = Join-Path $PSScriptRoot 'app.lnk'
if (Test-Path $app) { Start-Process $app } else { Start-Process $adresse }
