import { useState } from 'react'
import { Check, CloudDownload, Copy, Cpu, Globe, HardDrive, PlugZap, RefreshCw, Settings2 } from 'lucide-react'
import { formatSize, testConnection, type EngineInfo, type EngineSettings, type LocalModel } from '@/lib/engine'
import { listGithubRepos } from '@/lib/web'
import { APP_VERSION, COMMIT_SHA, UPDATE_COMMAND, checkForUpdate, type UpdateInfo } from '@/lib/update'

export default function SettingsView({
  settings,
  models,
  onChange,
}: {
  settings: EngineSettings
  models: LocalModel[]
  onChange: (s: EngineSettings) => void
}) {
  const [info, setInfo] = useState<EngineInfo | null>(null)
  const [testing, setTesting] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null)
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)

  const checkUpdate = async () => {
    setCheckingUpdate(true)
    setUpdate(await checkForUpdate())
    setCheckingUpdate(false)
  }

  const copyCmd = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd)
    } catch {
      /* ignore */
    }
    setCopiedCmd(cmd)
    setTimeout(() => setCopiedCmd(null), 1500)
  }

  const set = (patch: Partial<EngineSettings>) => onChange({ ...settings, ...patch })

  // ─── Validation du token GitHub ──────────────────────────────────────────
  const [ghCheck, setGhCheck] = useState<
    | { kind: 'idle' }
    | { kind: 'running' }
    | { kind: 'ok'; login: string; repoOk: boolean; repoName?: string }
    | { kind: 'error'; msg: string }
  >({ kind: 'idle' })

  const validateGithub = async () => {
    if (!settings.githubToken.trim()) {
      setGhCheck({ kind: 'error', msg: 'Token vide — colle ton token github.com/settings/tokens' })
      return
    }
    setGhCheck({ kind: 'running' })
    try {
      const headers = {
        Authorization: `Bearer ${settings.githubToken.trim()}`,
        Accept: 'application/vnd.github+json',
      }
      const me = await fetch('https://api.github.com/user', { headers })
      if (!me.ok) {
        const body = await me.json().catch(() => null)
        throw new Error((body && body.message) || `GitHub a répondu HTTP ${me.status}`)
      }
      const { login } = (await me.json()) as { login: string }
      let repoOk = false
      let repoName: string | undefined
      if (settings.githubRepo.trim()) {
        const r = await fetch(`https://api.github.com/repos/${settings.githubRepo.trim().replace(/\s+/g, '')}`, { headers })
        if (r.ok) {
          repoOk = true
          const data = (await r.json()) as { full_name?: string }
          repoName = data.full_name
        }
      }
      setGhCheck({ kind: 'ok', login, repoOk, repoName })
    } catch (e) {
      setGhCheck({ kind: 'error', msg: e instanceof Error ? e.message : String(e) })
    }
  }

  // ─── Sélecteur de dépôts ─────────────────────────────────────────────────
  const [repos, setRepos] = useState<string[] | null>(null)
  const [loadingRepos, setLoadingRepos] = useState(false)

  const loadRepos = async () => {
    if (!settings.githubToken.trim() || loadingRepos) return
    setLoadingRepos(true)
    try {
      setRepos(await listGithubRepos(settings.githubToken.trim()))
    } catch (e) {
      setGhCheck({ kind: 'error', msg: e instanceof Error ? e.message : String(e) })
    }
    setLoadingRepos(false)
  }

  const test = async () => {
    setTesting(true)
    setInfo(await testConnection(settings))
    setTesting(false)
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-[#1c1c24] px-6 py-3">
        <Settings2 size={18} className="text-[#ff6a00]" />
        <h1 className="text-sm font-semibold tracking-wide text-white">Paramètres du moteur</h1>
      </header>

      <div className="panel-grid flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-2xl space-y-6">
          {/* Connexion */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <PlugZap size={15} className="text-[#ff6a00]" /> Connexion locale
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9c9aa6]">
              LEXOS parle à un serveur compatible OpenAI sur ta machine. Aucune donnée ne quitte ton
              poste. Laisse le champ clé vide pour Ollama.
            </p>
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              URL du moteur
            </label>
            <input
              value={settings.baseUrl}
              onChange={(e) => set({ baseUrl: e.target.value })}
              spellCheck={false}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="http://localhost:11434/v1"
            />
            <div className="mt-2 flex gap-2">
              {[
                { label: 'Ollama · 11434', url: 'http://localhost:11434/v1' },
                { label: 'LM Studio · 1234', url: 'http://localhost:1234/v1' },
              ].map((p) => (
                <button
                  key={p.url}
                  onClick={() => set({ baseUrl: p.url })}
                  className="cursor-pointer rounded-full border border-[#2a2a33] bg-[#101014] px-3 py-1.5 text-xs text-[#9c9aa6] transition-all duration-200 hover:border-[#ff6a00]/50 hover:text-[#ff8534]"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Clé API <span className="normal-case text-[#6b6975]">(optionnel)</span>
            </label>
            <input
              type="password"
              value={settings.apiKey}
              onChange={(e) => set({ apiKey: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="—"
            />
            <button
              onClick={() => void test()}
              disabled={testing}
              className="neon-btn mt-4 flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:brightness-110 disabled:opacity-50"
            >
              {testing ? <RefreshCw size={15} className="animate-spin" /> : <PlugZap size={15} />}
              Tester la connexion
            </button>
            {info && (
              <div
                className={`mt-3 rounded-xl border px-4 py-3 text-sm ${
                  info.ok
                    ? 'border-[#ff6a00]/40 bg-[#ff6a00]/10 text-[#ffb27a]'
                    : 'border-red-500/40 bg-red-500/10 text-red-300'
                }`}
              >
                {info.ok ? (
                  <p className="flex items-center gap-2">
                    <Check size={14} /> Moteur en ligne — {info.models.length} modèle
                    {info.models.length > 1 ? 's' : ''} détecté{info.models.length > 1 ? 's' : ''}.
                  </p>
                ) : (
                  <p>Moteur injoignable : {info.error}. L'application fonctionne en mode démo.</p>
                )}
                {info.ok && info.models.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {info.models.slice(0, 12).map((m) => (
                      <button
                        key={m}
                        onClick={() => set({ model: m })}
                        className="cursor-pointer rounded-full border border-[#ff6a00]/30 bg-black/30 px-2.5 py-1 font-mono text-[11px] text-[#ffb27a] transition-colors duration-200 hover:bg-[#ff6a00]/20"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Modèle */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu size={15} className="text-[#ff6a00]" /> Modèle
            </h2>
            {models.length > 0 ? (
              <>
                <p className="mt-2 text-[11px] text-[#6b6975]">
                  {models.length} modèle{models.length > 1 ? 's' : ''} sur ton moteur local — clique pour choisir.
                </p>
                <div className="mt-3 max-h-64 space-y-1 overflow-y-auto pr-1">
                  {models.map((m) => {
                    const active = m.id === settings.model
                    return (
                      <button
                        key={m.id}
                        onClick={() => set({ model: m.id })}
                        className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150 ${
                          active
                            ? 'border-[#ff6a00]/60 bg-[#ff6a00]/10 shadow-[0_0_14px_rgba(255,106,0,.15)]'
                            : 'border-[#23232b] bg-[#0c0c0f] hover:border-[#ff6a00]/35'
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                            active ? 'border-[#ff6a00] bg-[#ff6a00]/25' : 'border-[#3a3a45]'
                          }`}
                        >
                          {active && <Check size={10} className="text-[#ff6a00]" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate font-mono text-xs ${active ? 'text-white' : 'text-[#c9c7d1]'}`}>
                            {m.id}
                          </span>
                          <span className="block text-[10px] text-[#6b6975]">
                            {[m.params, formatSize(m.size)].filter(Boolean).join(' · ') || 'modèle local'}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </>
            ) : (
              <>
                <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
                  Nom du modèle
                </label>
                <input
                  value={settings.model}
                  onChange={(e) => set({ model: e.target.value })}
                  spellCheck={false}
                  className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
                  placeholder="ex : qwen2.5-coder:7b, llama3.1:8b…"
                />
              </>
            )}
            <label className="mt-4 flex items-center justify-between text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Température <span className="font-mono text-[#ff8534]">{settings.temperature.toFixed(2)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={settings.temperature}
              onChange={(e) => set({ temperature: Number(e.target.value) })}
              className="mt-2 w-full accent-[#ff6a00]"
            />

            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Mémoire du modèle (contexte)
            </label>
            <select
              value={settings.contextSize}
              onChange={(e) => set({ contextSize: Number(e.target.value) })}
              className="mt-1.5 w-full cursor-pointer rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none focus:border-[#ff6a00]/60"
            >
              {[4096, 8192, 16384, 32768, 65536].map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString('fr-CA')} tokens{n === 16384 ? ' (recommandé)' : n >= 32768 ? ' (gros fichiers, plus de mémoire vidéo)' : ''}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] leading-relaxed text-[#6b6975]">
              Tout doit tenir dedans : la conversation, tes fichiers et la réponse. Si LEXOS arrête d'écrire
              au milieu, monte cette valeur. Plus c'est grand, plus ça prend de mémoire sur la carte graphique.
              (Réglage appliqué avec Ollama.)
            </p>

            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Longueur max d'une réponse
            </label>
            <select
              value={settings.maxTokens}
              onChange={(e) => set({ maxTokens: Number(e.target.value) })}
              className="mt-1.5 w-full cursor-pointer rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none focus:border-[#ff6a00]/60"
            >
              {[2048, 4096, 8192, 16384].map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString('fr-CA')} tokens{n === 8192 ? ' (recommandé)' : ''}
                </option>
              ))}
            </select>
          </section>

          {/* Modèles sur clé USB */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5 text-xs leading-relaxed text-[#9c9aa6]">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <HardDrive size={15} className="text-[#ff6a00]" /> Modèles sur clé USB
            </h2>
            <p className="mt-2">
              Si tes modèles sont sur une clé USB, indique à Ollama où les chercher avec la
              variable <span className="font-mono text-[#ffb27a]">OLLAMA_MODELS</span>, puis
              redémarre Ollama : ils apparaîtront dans le sélecteur de modèles.
            </p>
            <div className="mt-3 space-y-2">
              {[
                {
                  cmd: '[Environment]::SetEnvironmentVariable("OLLAMA_MODELS", "E:\\models", "User")',
                  hint: 'Définitif — remplace E:\\models par le chemin de ta clé',
                },
                {
                  cmd: '$env:OLLAMA_MODELS="E:\\models"; ollama serve',
                  hint: 'Session seule — valable jusqu\'à la fermeture du terminal',
                },
              ].map(({ cmd, hint }) => (
                <div
                  key={cmd}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#1e1e26] bg-[#0c0c0f] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="break-all font-mono text-[11px] text-[#5eead4]">{cmd}</p>
                    <p className="mt-0.5 text-[10px] text-[#6b6975]">{hint}</p>
                  </div>
                  <button
                    onClick={() => copyCmd(cmd)}
                    title="Copier la commande"
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#9c9aa6] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
                  >
                    {copiedCmd === cmd ? <Check size={12} className="text-[#4ade80]" /> : <Copy size={12} />}
                    {copiedCmd === cmd ? 'Copié' : 'Copier'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Internet */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Globe size={15} className="text-[#ff6a00]" /> Internet
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#9c9aa6]">
              Outils web du chat : <span className="text-white">lecture de pages</span> (fonctionne
              sans clé) et <span className="text-white">recherche web</span> (nécessite une clé Jina
              gratuite — jina.ai).
            </p>
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Clé Jina (optionnelle)
            </label>
            <input
              type="password"
              value={settings.jinaKey}
              onChange={(e) => set({ jinaKey: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="jina_…"
            />
          </section>

          {/* GitHub */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <GithubIcon /> GitHub
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#9c9aa6]">
              Optionnel. Permet d'importer du code d'un dépôt privé dans le chat et d'envoyer tes
              fichiers vers un dépôt depuis le panneau Fichiers.
            </p>
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Token d'accès (github.com/settings/tokens)
            </label>
            <input
              type="password"
              value={settings.githubToken}
              onChange={(e) => set({ githubToken: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="ghp_…"
            />
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Dépôt cible (owner/repo)
            </label>
            <input
              value={settings.githubRepo}
              onChange={(e) => set({ githubRepo: e.target.value })}
              spellCheck={false}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="ex : alexmarceauprevost812-source/lexos-codex"
            />
            <div className="mt-2 flex items-center gap-2">
              <button
                onClick={() => void loadRepos()}
                disabled={!settings.githubToken.trim() || loadingRepos}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#2a2a33] bg-[#16161c] px-3 py-1.5 text-[11px] font-medium text-[#9c9aa6] transition-colors duration-200 hover:border-[#ff6a00]/40 hover:text-[#ff8534] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {loadingRepos ? <RefreshCw size={12} className="animate-spin" /> : <GithubIcon />}
                {loadingRepos ? 'Chargement…' : 'Choisir parmi mes dépôts'}
              </button>
              {repos && (
                <select
                  value={settings.githubRepo}
                  onChange={(e) => set({ githubRepo: e.target.value })}
                  className="min-w-0 flex-1 cursor-pointer rounded-lg border border-[#2a2a33] bg-[#0c0c0f] px-2 py-1.5 font-mono text-[11px] text-white outline-none focus:border-[#ff6a00]/60"
                >
                  <option value="">— sélectionner un dépôt —</option>
                  {repos.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              )}
            </div>
            <div className="mt-4 flex items-center gap-3">
              <button
                onClick={() => void validateGithub()}
                disabled={ghCheck.kind === 'running'}
                className="neon-btn flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white transition-all duration-200 hover:brightness-110 disabled:cursor-wait disabled:opacity-60"
              >
                {ghCheck.kind === 'running' ? (
                  <RefreshCw size={12} className="animate-spin" />
                ) : (
                  <Check size={12} />
                )}
                {ghCheck.kind === 'running' ? 'Vérification…' : 'Valider la connexion'}
              </button>
              {ghCheck.kind === 'ok' && (
                <p className="text-[11px] font-medium text-[#4ade80]">
                  ✓ Connecté en tant que {ghCheck.login}
                  {ghCheck.repoOk && ` — dépôt ${ghCheck.repoName} accessible`}
                  {settings.githubRepo.trim() && !ghCheck.repoOk && ' — ⚠ dépôt introuvable ou inaccessible'}
                </p>
              )}
              {ghCheck.kind === 'error' && (
                <p className="text-[11px] font-medium text-red-300">✗ {ghCheck.msg}</p>
              )}
            </div>
          </section>

          {/* Aide */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5 text-xs leading-relaxed text-[#9c9aa6]">
            <h2 className="text-sm font-semibold text-white">Démarrer un moteur local</h2>
            <ol className="mt-2 list-decimal list-inside space-y-1">
              <li>Installe <span className="font-mono text-[#ffb27a]">Ollama</span> (ollama.com) ou <span className="font-mono text-[#ffb27a]">LM Studio</span></li>
              <li>Télécharge un modèle de code (voir les commandes ci-dessous)</li>
              <li>Reviens ici et clique « Tester la connexion »</li>
            </ol>
            <p className="mt-4 text-[10px] font-medium uppercase tracking-widest text-[#6b6975]">
              Commandes terminal
            </p>
            <div className="mt-2 space-y-2">
              {[
                { cmd: 'winget install Ollama.Ollama', hint: 'Installer Ollama (Windows)' },
                { cmd: 'ollama pull qwen2.5-coder:7b', hint: 'Télécharger un modèle de code' },
                { cmd: 'ollama serve', hint: 'Lancer le serveur (sinon déjà actif)' },
              ].map(({ cmd, hint }) => (
                <div
                  key={cmd}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#1e1e26] bg-[#0c0c0f] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[12px] text-[#5eead4]">{cmd}</p>
                    <p className="text-[10px] text-[#6b6975]">{hint}</p>
                  </div>
                  <button
                    onClick={() => copyCmd(cmd)}
                    title="Copier la commande"
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#9c9aa6] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
                  >
                    {copiedCmd === cmd ? <Check size={12} className="text-[#4ade80]" /> : <Copy size={12} />}
                    {copiedCmd === cmd ? 'Copié' : 'Copier'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Mises à jour */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <CloudDownload size={15} className="text-[#ff6a00]" /> Mises à jour
            </h2>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#1e1e26] bg-[#0c0c0f] px-3 py-2">
              <p className="font-mono text-[12px] text-[#c9c7d1]">
                v{APP_VERSION} <span className="text-[#6b6975]">·</span> <span className="text-[#ff8534]">{COMMIT_SHA}</span>
              </p>
              <button
                onClick={() => void checkUpdate()}
                disabled={checkingUpdate}
                className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#ff6a00]/40 bg-[#ff6a00]/10 px-3 py-1.5 text-xs font-medium text-[#ff8534] transition-colors duration-200 hover:bg-[#ff6a00]/20 disabled:opacity-50"
              >
                {checkingUpdate ? <RefreshCw size={12} className="animate-spin" /> : <CloudDownload size={12} />}
                Vérifier
              </button>
            </div>
            {update && (
              <div
                className={`mt-3 rounded-xl border px-4 py-3 text-sm ${
                  !update.ok
                    ? 'border-red-500/40 bg-red-500/10 text-red-300'
                    : update.upToDate
                      ? 'border-[#4ade80]/40 bg-[#4ade80]/10 text-[#86efac]'
                      : 'border-[#ff6a00]/50 bg-[#ff6a00]/10 text-[#ffb27a]'
                }`}
              >
                {!update.ok ? (
                  <p>Vérification impossible : {update.error}</p>
                ) : update.upToDate ? (
                  <p className="flex items-center gap-2">
                    <Check size={14} /> LEXOS CODEX est à jour (commit {update.currentSha}).
                  </p>
                ) : (
                  <div>
                    <p className="font-semibold text-white">
                      Mise à jour disponible : <span className="text-[#ff6a00]">{update.remoteSha}</span>
                      {update.remoteDate && (
                        <span className="ml-2 text-xs font-normal text-[#9c9aa6]">
                          {new Date(update.remoteDate).toLocaleString('fr-FR')}
                        </span>
                      )}
                    </p>
                    {update.remoteMessage && (
                      <p className="mt-1 text-xs text-[#c9c7d1]">{update.remoteMessage}</p>
                    )}
                    <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#ff6a00]/30 bg-black/30 px-3 py-2">
                      <p className="truncate font-mono text-[11px] text-[#5eead4]">{UPDATE_COMMAND}</p>
                      <button
                        onClick={() => copyCmd(UPDATE_COMMAND)}
                        title="Copier la commande de mise à jour"
                        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#9c9aa6] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
                      >
                        {copiedCmd === UPDATE_COMMAND ? <Check size={12} className="text-[#4ade80]" /> : <Copy size={12} />}
                        {copiedCmd === UPDATE_COMMAND ? 'Copié' : 'Copier'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

/** Petite icône GitHub en SVG (lucide n'en fournit pas). */
function GithubIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ff6a00" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  )
}
