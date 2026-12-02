import { useEffect, useState } from 'react'
import { Check, Copy, Download, FileCode2, Github, Loader2, Trash2, X } from 'lucide-react'
import { downloadFile, type FileRecord } from '@/lib/files'
import { Highlight } from '@/lib/markdown'
import { pushToGithub } from '@/lib/web'

// ─── Panneau de code animé ───────────────────────────────────────────────────
// S'ouvre par un glissé latéral fluide ; le code coloré s'écrit progressivement
// (clic pour tout afficher). Partagé entre la vue Fichiers et le panneau droit
// du Codex Chat.

export default function FileViewer({
  file,
  panelOpen,
  onClose,
  onDelete,
  githubToken,
  githubRepo,
}: {
  file: FileRecord | null
  panelOpen: boolean
  onClose: () => void
  onDelete?: (id: string) => void
  githubToken: string
  githubRepo: string
}) {
  const [copied, setCopied] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [pushResult, setPushResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [revealed, setRevealed] = useState('')
  const [typing, setTyping] = useState(false)

  // Écriture fluide à l'ouverture
  useEffect(() => {
    if (!file) {
      setRevealed('')
      setTyping(false)
      setPushResult(null)
      return
    }
    const full = file.content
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
  }, [file])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const copy = async () => {
    if (!file) return
    try {
      await navigator.clipboard.writeText(file.content)
    } catch {
      /* ignore */
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const revealAll = () => {
    if (!file || !typing) return
    setRevealed(file.content)
    setTyping(false)
  }

  const pushGithub = async () => {
    if (!file || pushing) return
    setPushing(true)
    setPushResult(null)
    try {
      if (!githubToken) throw new Error('Token GitHub manquant — renseigne-le dans Paramètres.')
      if (!githubRepo) throw new Error('Dépôt cible manquant — renseigne « owner/repo » dans Paramètres.')
      const url = await pushToGithub(githubRepo, file.name, file.content, githubToken)
      setPushResult({ ok: true, text: url })
    } catch (e) {
      setPushResult({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setPushing(false)
    }
  }

  if (!file) return null

  return (
    <div
      className={`absolute inset-0 z-20 flex justify-end bg-black/40 transition-opacity duration-300 ${
        panelOpen ? 'opacity-100' : 'opacity-0'
      }`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={`Code de ${file.name}`}
        onClick={(e) => e.stopPropagation()}
        className={`flex h-full w-full max-w-2xl flex-col border-l border-[#ff6a00]/25 bg-[#0d0d11] shadow-[0_0_60px_rgba(0,0,0,.6)] transition-transform duration-300 ease-out ${
          panelOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#1c1c24] px-5 py-3">
          <div className="flex items-center gap-3">
            <FileCode2 size={16} className="text-[#ff6a00]" />
            <div>
              <p className="font-mono text-sm font-semibold text-white">{file.name}</p>
              <p className="text-[11px] text-[#6b6975]">
                {file.lang} · {file.content.length} caractères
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
              onClick={() => downloadFile(file.name, file.content)}
              title="Télécharger"
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-white/5 hover:text-white"
            >
              <Download size={13} />
            </button>
            <button
              onClick={() => void pushGithub()}
              title={
                githubToken && githubRepo
                  ? `Envoyer vers ${githubRepo}`
                  : 'GitHub — configure le token et le dépôt dans Paramètres'
              }
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
            >
              {pushing ? <Loader2 size={13} className="animate-spin" /> : <Github size={13} />}
            </button>
            {onDelete && (
              <button
                onClick={() => {
                  onDelete(file.id)
                  onClose()
                }}
                title="Supprimer"
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-red-500/10 hover:text-red-400"
              >
                <Trash2 size={13} />
              </button>
            )}
            <button
              onClick={onClose}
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
            <Highlight code={revealed} lang={file.lang} />
            {typing && <span className="tk-caret" />}
          </code>
        </pre>
      </div>
    </div>
  )
}
