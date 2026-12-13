# LEXOS·CODEX — Moteur IA local

Studio de développement 100 % local avec IA : **chat type Codex** + **studio de génération
d'applications type v0**, thème noir, boutons orange néon, texte blanc. Aucune donnée ne quitte
votre machine — l'application parle directement à un moteur local compatible OpenAI.

![stack](https://img.shields.io/badge/stack-React%2019%20%C2%B7%20TypeScript%20%C2%B7%20Vite%20%C2%B7%20Tailwind-ff6a00)

## Fonctionnalités

- **Codex Chat** — conversation en streaming avec le modèle local, rendu Markdown
  (titres, listes, blocs de code avec copie).
- **Le code devient des fichiers** — chaque bloc de code a un bouton **« Fichier »** qui l'envoie
  dans le panneau **Fichiers**. Un clic sur un fichier ouvre un panneau latéral **fermé par
  défaut**, avec une **animation fluide** (translation + fondu, Échap pour fermer).
- **Studio (type v0)** — décrivez une application, LEXOS génère un fichier HTML complet et autonome,
  affiché en **aperçu live** dans un iframe bac à sable ; itérez (« change les couleurs en bleu… »)
  et réécrivez le fichier. Aperçu / Code, copie, téléchargement.
- **Moteur local réel** — compatible **Ollama** (`http://localhost:11434/v1`) et
  **LM Studio** (`http://localhost:1234/v1`), clé API optionnelle, température réglable,
  test de connexion intégré avec liste des modèles.
- **Mode démo** — si aucun moteur n'est détecté, l'interface reste entièrement navigable avec des
  réponses simulées (bien signalé dans l'UI).
- **Mises à jour** — bouton « Vérifier » dans Paramètres : compare le commit compilé au
  dernier commit GitHub ; si une mise à jour existe, affiche la nouveauté et la commande
  à coller (`git pull; .\install.bat`). Version et commit affichés dans la barre latérale.
- **Coloration néon** — les blocs de code (chat, studio, fichiers) sont colorés avec une
  palette néon : mots-clés orange, chaînes turquoise, nombres rose, fonctions dorées.

## Démarrage

### Depuis le terminal (Windows)

Avec **cmd** : `install.bat` · Avec **PowerShell** : `.\install.bat`

```bat
install.bat
```

Une fois installé, pour relancer l'app sans réinstaller :
`start.bat` (cmd) ou `.\start.bat` (PowerShell) — le serveur tourne en arrière-plan
(fenêtre minimisée) et survit à la fermeture du terminal.

Le script vérifie Node.js, installe les dépendances, compile et lance
http://localhost:4173. Sinon, manuellement :

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/
npm run preview  # sert dist/ sur http://localhost:4173
```

### Dépannage PowerShell

Si `npm` renvoie « l'exécution de scripts est désactivée sur ce système », autorise les
scripts une seule fois pour ton utilisateur :

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

(Pas nécessaire pour `install.bat`, qui utilise `npm.cmd` — non concerné par cette politique.)

### Installer l'application (PWA)

Lancée depuis `localhost` ou une URL HTTPS, LEXOS CODEX est installable comme une vraie
application de bureau : bouton **« Installer l'app »** dans la barre latérale (prompt natif du
navigateur), icône LEXOS, thème orange néon, fonctionnement hors-ligne (service worker).

## Utiliser un vrai moteur local

1. Installez [Ollama](https://ollama.com) ou LM Studio.
2. Téléchargez un modèle de code : `ollama pull qwen2.5-coder:7b`
3. Lancez le serveur, ouvrez **Paramètres** dans LEXOS CODEX, cliquez **Tester la connexion**,
   puis choisissez un modèle.

## Structure

```
src/
  lib/engine.ts       # client OpenAI-compatible local (streaming SSE, mode démo)
  lib/files.ts        # store fichiers (localStorage) + téléchargement
  lib/markdown.tsx    # rendu Markdown chat + blocs de code
  sections/ChatView.tsx    # chat Codex
  sections/StudioView.tsx  # générateur d'apps type v0
  sections/FilesView.tsx   # fichiers + panneau animé
  sections/SettingsView.tsx# paramètres du moteur
  App.tsx                # coquille IDE + état moteur
```

## Notes

- Les conversations et fichiers sont stockés dans le `localStorage` du navigateur (frontend-only,
  pas de backend).
- L'aperçu Studio tourne dans un `iframe` avec `sandbox="allow-scripts"`.

## APK Android (version téléphone)

Une version **téléphone** de LEXOS Codex, simple : **juste le chat** — recherche web, images
trouvées sur Internet, et le **pouvoir magique 📷** : prends une photo ou envoie une image, et
l'IA locale la regarde (modèle « vision » : `gemma3`, `qwen2.5vl`, `llava`).

- Menu à gauche qui glisse en douceur, avec tes **sessions** (conversations) : nouvelle session,
  changer de session, supprimer.
- L'APK est compilée automatiquement par GitHub (onglet **Actions** → « APK Android ») et publiée
  dans **Releases → apk-latest** : sur le téléphone, télécharge `LEXOS-Codex.apk` et installe-la.

### Brancher le téléphone sur l'IA de ton PC

Le téléphone parle à Ollama sur ton PC, par le wifi :

```powershell
$env:OLLAMA_HOST="0.0.0.0"; $env:OLLAMA_ORIGINS="*"; ollama serve
```

Puis `ipconfig` pour voir l'adresse IPv4 du PC, et dans l'app : Paramètres →
`http://ADRESSE-DU-PC:11434/v1` → « Tester la connexion ». Windows peut demander d'autoriser
Ollama dans le pare-feu : accepte pour les réseaux privés.

### Compiler l'APK soi-même (optionnel)

```bash
npm run apk:sync        # construit la version téléphone + copie dans android/
cd android && ./gradlew assembleDebug
```
