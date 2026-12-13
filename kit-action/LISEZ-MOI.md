# Kit local : LEXOS CODEX + 3-2-1 Action + REA

1. Double-clique **`installer.bat`**. Il vérifie Node.js, trouve 3-2-1 Action (ou propose de le télécharger), compile LEXOS et crée un raccourci sur le bureau.
2. Ouvre **LEXOS CODEX + Action** sur le bureau. Le serveur démarre tout seul, sans fenêtre.
3. Dans le chat, clique **Action** : créer, animer ou retoucher une image, ou faire une voix.

Dans **Chat**, LEXOS peut aussi s'en servir tout seul (« dessine-moi un renard astronaute »), si le modèle choisi sait utiliser des outils. La case se trouve dans le panneau Action ; elle est décochée au départ dans **Codex Chat**.

- Tout est calculé sur l'ordinateur. Les fichiers vont dans `Vidéos\3-2-1-action`.
- Les images et les vidéos demandent ComfyUI et ses modèles ; les voix, non.
- Avant une image ou une vidéo, LEXOS décharge le modèle Ollama du chat pour libérer la carte graphique. Le message suivant est donc plus long à partir.
- Vérifier sans rien changer : `installer.bat -Verifier`
- 3-2-1 Action est ailleurs : `installer.bat -Dossier "D:\mon\dossier"`

## REA : analyser un programme

Clique **REA** dans la barre du chat, puis donne le chemin complet et ta question : « Analyse C:\Jeux\jeu.exe, est-ce qu'il va sur Internet ? »

- Le programme analysé n'est jamais lancé, et le modèle ne peut regarder que les fichiers que tu nommes.
- Pour décompiler du code, lance une fois `installer-ghidra.ps1` (clic droit > Exécuter avec PowerShell). Il ajoute Ghidra et un Java portable, environ 1,2 Go, dans `%LOCALAPPDATA%\LexosOutils`.

## Modèles Ollama sur une clé USB

Le raccourci démarre Ollama avec `ollama\models` de la clé, peu importe sa lettre. Si l'app Ollama tourne déjà sans voir les modèles : Settings > Model location. Ne retire pas la clé pendant qu'un modèle répond.

## Envoyer une image à une IA

Beaucoup de modèles locaux ne voient pas les images. Si un modèle de vision est installé (ex. `ollama pull qwen3-vl:4b-instruct`), LEXOS lui fait décrire l'image, puis donne la description au modèle choisi. Sans modèle de vision, l'IA dit qu'elle ne voit pas l'image, mais peut quand même l'animer ou la retoucher.

## Comment c'est branché

`pont-action.ts` est un plugin du serveur Vite. Il lance 3-2-1 Action au premier besoin et le rend accessible sous `/action321/`, sur cet ordinateur seulement. Il fait pareil avec REA. Il permet une courte liste d'outils, refuse les requêtes des autres sites et n'affiche que le dossier des créations. Le micro et le clonage de voix ne sont pas branchés.
