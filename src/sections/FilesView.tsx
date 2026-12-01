import { useEffect, useState } from 'react'
import { Check, Copy, Download, FileCode2, FolderOpen, Github, Loader2, Trash2, X } from 'lucide-react'
import { downloadFile, type FileRecord } from '@/lib/files'
import { Highlight } from '@/lib/markdown'
import { pushToGithub } from '@/lib/web'

// ─── Vue Fichiers ────────────────────────────────────────────────────────────
// Les fichiers produits par le chat / le studio s'accumulent ici.
// Un clic ouvre le panneau de code avec une animation fluide (translation + fondu).

export default function FilesView({
  files,
  onDelete,
  githubToken,
  githubRepo,
}: {
  files: FileRecord[]
  onDelete: (id: string) => void
  githubToken: string
  githubRepo: string
}) {
  const [openFile, setOpenFile] = useState<FileRecord | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [pushResult, setPushResult] = useState<{ ok: boolean; text: string } | null>(null)

  const pushGithub = async () => {
    if (!openFile || pushing) return
    setPushing(true)
    setPushResult(null)
    try {
      if (!githubToken) throw new Error('Token GitHub manquant — renseigne-le dans Paramètres.')
      if (!githubRepo) throw new Error('Dépôt cible manquant — renseigne « owner/repo » dans Paramètres.')
      const url = await pushToGithub(githubRepo, openFile.name, openFile.content, githubToken)
      setPushResult({ ok: true, text: url })
    } catch (e) {
      setPushResult({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setPushing(false)
    }
  }

  // Écriture fluide du code à l'ouverture (comme le streaming du chat)
  const [revealed, setRevealed] = useState('')
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    if (!openFile) {
      setRevealed('')
      setTyping(false)
      return
    }
    const full = openFile.content
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || full.length < 200) {
      setRevealed(full)
      setTyping(false)
      return
    }
    setRevealed('')
    setTyping(true)
    let i = 0
    const step = Math.max(8, Math.round(full.length / 260))
    const timer = window.setInterval(() => {
      i = Math.min(full.length, i + step)
      setRevealed(full.slice(0, i))
      if (i >= full.length) {
        window.clearInterval(timer)
        setTyping(false)
      }
    }, 16)
    return () => window.clearInterval(timer)
  }, [openFile])

  const revealAll = () => {
    if (!openFile || !typing) return
    setRevealed(openFile.content)
    setTyping(false)
  }

  const open = (f: FileRecord) => {
    setOpenFile(f)
    // double rAF : la transition CSS se déclenche proprement
    requestAnimationFrame(() => requestAnimationFrame(() => setPanelOpen(true)))
  }

  const close = () => {
    setPanelOpen(false)
    window.setTimeout(() => setOpenFile(null), 280)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const copy = async () => {
    if (!openFile) return
    try {
      await navigator.clipboard.writeText(openFile.content)
    } catch {
      /* ignore */
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[#1c1c24] px-6 py-3">
        <div className="flex items-center gap-3">
          <FolderOpen size={18} className="text-[#ff6a00]" />
          <h1 className="text-sm font-semibold tracking-wide text-white">Fichiers</h1>
          <span className="rounded-full border border-[#2a2a33] bg-[#16161c] px-2 py-0.5 text-[11px] text-[#9c9aa6]">
            {files.length} fichier{files.length > 1 ? 's' : ''}
          </span>
        </div>
      </header>

      <div className="panel-grid flex-1 overflow-y-auto px-6 py-6">
        {files.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <FileCode2 size={32} className="text-[#3a3a45]" />
            <p className="text-sm font-medium text-[#c9c7d1]">Aucun fichier pour l'instant</p>
            <p className="max-w-sm text-xs leading-relaxed text-[#6b6975]">
              Le code généré dans le Chat (bouton « Fichier » sur un bloc de code) ou dans le
              Studio (bouton « Enregistrer ») apparaît ici.
            </p>
          </div>
        ) : (
          <div className="grid max-w-4xl grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {files.map((f) => (
              <button
                key={f.id}
                onClick={() => open(f)}
                className="group cursor-pointer rounded-xl border border-[#23232b] bg-[#101014]/80 p-4 text-left transition-all duration-200 hover:border-[#ff6a00]/50 hover:bg-[#161014] hover:shadow-[0_0_20px_rgba(255,106,0,.12)]"
              >
                <div className="flex items-start justify-between">
                  <FileCode2 size={18} className="text-[#ff8534]" />
                  <span className="rounded bg-[#ff6a00]/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#ff8534]">
                    {f.lang}
                  </span>
                </div>
                <p className="mt-3 truncate font-mono text-sm font-medium text-white">{f.name}</p>
                <p className="mt-1 text-[11px] text-[#6b6975]">
                  {f.source === 'chat' ? 'Depuis le chat' : f.source === 'studio' ? 'Depuis le studio' : 'Manuel'}
                  {' · '}
                  {new Date(f.createdAt).toLocaleString('fr-FR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                  {' · '}
                  {f.content.length} car.
                </p>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Panneau de code — fermé par défaut, s'ouvre avec une animation fluide */}
      {openFile && (
        <div
          className={`absolute inset-0 z-20 flex justify-end bg-black/40 transition-opacity duration-300 ${
            panelOpen ? 'opacity-100' : 'opacity-0'
          }`}
          onClick={close}
        >
          <div
            role="dialog"
            aria-label={`Code de ${openFile.name}`}
            onClick={(e) => e.stopPropagation()}
            className={`flex h-full w-full max-w-2xl flex-col border-l border-[#ff6a00]/25 bg-[#0d0d11] shadow-[0_0_60px_rgba(0,0,0,.6)] transition-transform duration-300 ease-out ${
              panelOpen ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            <div className="flex items-center justify-between border-b border-[#1c1c24] px-5 py-3">
              <div className="flex items-center gap-3">
                <FileCode2 size={16} className="text-[#ff6a00]" />
                <div>
                  <p className="font-mono text-sm font-semibold text-white">{openFile.name}</p>
                  <p className="text-[11px] text-[#6b6975]">
                    {openFile.lang} · {openFile.content.length} caractères
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={copy}
                  title="Copier"
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-white/5 hover:text-white"
                >
                  {copied ? <Check size={13} className="text-[#4ade80]" /> : <Copy size={13} />}
                  {copied ? 'Copié' : 'Copier'}
                </button>
                <button
                  onClick={() => downloadFile(openFile.name, openFile.content)}
                  title="Télécharger"
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-white/5 hover:text-white"
                >
                  <Download size={13} />
                </button>
                <button
                  onClick={() => void pushGithub()}
                  title={githubToken && githubRepo ? `Envoyer vers ${githubRepo}` : 'GitHub — configure le token et le dépôt dans Paramètres'}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
                >
                  {pushing ? <Loader2 size={13} className="animate-spin" /> : <Github size={13} />}
                </button>
                <button
                  onClick={() => {
                    onDelete(openFile.id)
                    close()
                  }}
                  title="Supprimer"
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 size={13} />
                </button>
                <button
                  onClick={close}
                  title="Fermer (Échap)"
                  className="ml-1 flex cursor-pointer items-center justify-center rounded-lg border border-[#2a2a33] p-1.5 text-[#9c9aa6] transition-colors duration-200 hover:border-[#ff6a00]/50 hover:text-[#ff8534]"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            {pushResult && (
              <button
                onClick={() => (pushResult.ok ? window.open(pushResult.text, '_blank') : setPushResult(null))}
                className={`border-b border-[#1c1c24] px-5 py-1.5 text-left text-[11px] transition-colors duration-200 ${
                  pushResult.ok ? 'cursor-pointer text-[#4ade80] hover:bg-[#4ade80]/5' : 'cursor-pointer text-red-300 hover:bg-red-500/5'
                }`}
                title={pushResult.ok ? 'Ouvrir sur GitHub' : 'Cliquer pour fermer'}
              >
                {pushResult.ok ? `✓ Envoyé sur GitHub — ${pushResult.text}` : `✗ ${pushResult.text}`}
              </button>
            )}
            {typing && (
              <button
                onClick={revealAll}
                className="flex cursor-pointer items-center gap-2 border-b border-[#1c1c24] bg-[#ff6a00]/5 px-5 py-1.5 text-left text-[11px] text-[#ff8534] transition-colors duration-200 hover:bg-[#ff6a00]/10"
                title="Cliquer pour tout afficher"
              >
                <span className="tk-caret" />
                Écriture fluide… cliquer pour tout afficher
              </button>
            )}
            <pre
              onClick={revealAll}
              className="min-h-0 flex-1 cursor-pointer overflow-auto p-5 font-mono text-[13px] leading-relaxed text-[#e8e6ef]"
            >
              <code>
                <Highlight code={revealed} lang={openFile.lang} />
                {typing && <span className="tk-caret" />}
              </code>
            </pre>
          </div>
        </div>
      )}
    </div>
  )
}
