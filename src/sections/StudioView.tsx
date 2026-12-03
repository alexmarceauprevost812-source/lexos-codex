import { useRef, useState } from 'react'
import {
  Code2,
  Copy,
  Download,
  Eye,
  FilePlus2,
  MonitorPlay,
  RefreshCw,
  SendHorizonal,
  Sparkles,
  Square,
} from 'lucide-react'
import { demoStudioHtml, streamChat, type ChatMessage, type EngineSettings, type LocalModel } from '@/lib/engine'
import { Highlight } from '@/lib/markdown'
import ModelPicker from '@/components/ModelPicker'
import { nextFileName, type FileRecord } from '@/lib/files'

const STUDIO_SYSTEM: ChatMessage = {
  role: 'system',
  content:
    "Tu es LEXOS Studio, un générateur d'applications. Réponds UNIQUEMENT avec un document HTML complet et autonome (CSS et JS inline, un seul fichier), sans explication, sans balise markdown. Le résultat doit être visuellement soigné, moderne et fonctionnel.",
}

const MODIFY_SYSTEM: ChatMessage = {
  role: 'system',
  content:
    "Tu es LEXOS Studio. On te fournit le code HTML actuel d'une application puis une demande de modification. Réponds UNIQUEMENT avec le document HTML complet et mis à jour (un seul fichier, CSS/JS inline), sans explication ni balise markdown.",
}

function extractHtml(text: string): string {
  const fence = text.match(/```(?:html)?\s*\n([\s\S]*?)```/)
  if (fence) return fence[1].trim()
  const start = text.search(/<!DOCTYPE html|<html/i)
  if (start >= 0) return text.slice(start).trim()
  return text.trim()
}

export default function StudioView({
  settings,
  engineOnline,
  files,
  models,
  onModelChange,
  onSaveFile,
}: {
  settings: EngineSettings
  engineOnline: boolean
  files: FileRecord[]
  models: LocalModel[]
  onModelChange: (id: string) => void
  onSaveFile: (f: Omit<FileRecord, 'id' | 'createdAt'>) => void
}) {
  const [html, setHtml] = useState<string | null>(null)
  const [view, setView] = useState<'preview' | 'code'>('preview')
  const [prompt, setPrompt] = useState('')
  const [modify, setModify] = useState('')
  const [busy, setBusy] = useState(false)
  const [lastPrompt, setLastPrompt] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const generate = async (instruction: string, previousHtml?: string) => {
    const text = instruction.trim()
    if (!text || busy) return
    setBusy(true)
    setError(null)
    if (!previousHtml) {
      setLastPrompt(text)
      setPrompt('')
      setHtml(null)
    } else {
      setModify('')
    }

    const msgs: ChatMessage[] = previousHtml
      ? [MODIFY_SYSTEM, { role: 'user', content: `<code-actuel>\n${previousHtml}\n</code-actuel>\n\nDemande : ${text}` }]
      : [STUDIO_SYSTEM, { role: 'user', content: text }]

    const finish = (raw: string) => setHtml(extractHtml(raw))

    try {
      if (!engineOnline) {
        // Mode démo : petite latence pour le spectacle
        await new Promise((r) => setTimeout(r, 900))
        finish(demoStudioHtml(text))
        setBusy(false)
        return
      }
      let acc = ''
      const ac = new AbortController()
      abortRef.current = ac
      await streamChat(settings, msgs, {
        signal: ac.signal,
        onToken: (c) => {
          acc += c
          setHtml(extractHtml(acc))
        },
      })
      finish(acc)
      setBusy(false)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setBusy(false)
      } else {
        // Vraie erreur du moteur : on la montre et on garde l'application d'avant
        // (avant, on la remplaçait par la page démo et la modification était perdue).
        setHtml(previousHtml ?? null)
        setError(e instanceof Error ? e.message : String(e))
        setBusy(false)
      }
    }
  }

  const copyCode = async () => {
    if (!html) return
    try {
      await navigator.clipboard.writeText(html)
    } catch {
      /* ignore */
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="flex h-full flex-col">
      {/* En-tête */}
      <header className="flex items-center justify-between border-b border-[#1c1c24] px-6 py-3">
        <div className="flex items-center gap-3">
          <MonitorPlay size={18} className="text-[#ff6a00]" />
          <h1 className="text-sm font-semibold tracking-wide text-white">Studio</h1>
          <span className="text-xs text-[#6b6975]">générateur d'apps — type v0</span>
          {engineOnline && <ModelPicker models={models} value={settings.model} onChange={onModelChange} />}
        </div>
        {html && (
          <div className="flex items-center gap-1 rounded-xl border border-[#23232b] bg-[#101014] p-1">
            <button
              onClick={() => setView('preview')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors duration-200 ${
                view === 'preview' ? 'bg-[#ff6a00] text-white shadow-[0_0_12px_rgba(255,106,0,.4)]' : 'text-[#9c9aa6] hover:text-white'
              }`}
            >
              <Eye size={13} /> Aperçu
            </button>
            <button
              onClick={() => setView('code')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors duration-200 ${
                view === 'code' ? 'bg-[#ff6a00] text-white shadow-[0_0_12px_rgba(255,106,0,.4)]' : 'text-[#9c9aa6] hover:text-white'
              }`}
            >
              <Code2 size={13} /> Code
            </button>
          </div>
        )}
      </header>
      {error && (
        <div className="flex items-start justify-between gap-3 border-b border-[#3a1c1c] bg-[#1a0d0d] px-6 py-2 text-xs text-[#ff9b8a]">
          <span>
            ⚠️ Erreur du moteur : {error}
            {!settings.model && ' — aucun modèle choisi.'}
          </span>
          <button onClick={() => setError(null)} className="cursor-pointer text-[#9c9aa6] hover:text-white">
            ✕
          </button>
        </div>
      )}

      {!html ? (
        /* Écran d'accueil du studio */
        <div className="panel-grid flex flex-1 flex-col items-center justify-center gap-6 px-6">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#ff6a00]/40 bg-[#ff6a00]/10 shadow-[0_0_30px_rgba(255,106,0,.25)]">
            <Sparkles size={26} className="text-[#ff6a00]" />
          </div>
          <div className="text-center">
            <p className="text-xl font-bold text-white">Décris l'application à générer</p>
            <p className="mt-1 text-sm text-[#9c9aa6]">
              LEXOS écrit le code, l'affiche en aperçu, et le range dans tes fichiers.
            </p>
          </div>
          <div className="w-full max-w-2xl">
            <div className="flex items-end gap-3 rounded-2xl border border-[#2a2a33] bg-[#101014] p-2 transition-shadow duration-300 focus-within:border-[#ff6a00]/60 focus-within:shadow-[0_0_24px_rgba(255,106,0,.15)]">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void generate(prompt)
                  }
                }}
                rows={Math.min(5, Math.max(2, prompt.split('\n').length))}
                placeholder="Ex : une calculatrice néon, un portfolio sombre, un jeu snake…"
                className="max-h-36 flex-1 resize-none bg-transparent px-3 py-2 text-sm text-white placeholder-[#6b6975] outline-none"
              />
              <button
                onClick={() => void generate(prompt)}
                disabled={!prompt.trim() || busy}
                className="neon-btn flex h-10 cursor-pointer items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-30 disabled:shadow-none"
              >
                {busy ? <RefreshCw size={15} className="animate-spin" /> : <SendHorizonal size={15} />}
                Générer
              </button>
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {['Pomodoro néon', 'Jeu snake', 'Portfolio minimal', 'Tableau de bord météo'].map((s) => (
                <button
                  key={s}
                  onClick={() => setPrompt(s)}
                  className="cursor-pointer rounded-full border border-[#23232b] bg-[#101014]/80 px-3 py-1.5 text-xs text-[#9c9aa6] transition-all duration-200 hover:border-[#ff6a00]/50 hover:text-[#ff8534]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* Résultat : aperçu + chat d'itération */
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 p-4">
              <div className="h-full overflow-hidden rounded-xl border border-[#26262e] bg-white">
                {view === 'preview' ? (
                  <iframe
                    title="Aperçu LEXOS"
                    sandbox="allow-scripts allow-modals"
                    srcDoc={html}
                    className="h-full w-full border-0"
                  />
                ) : (
                  <pre className="h-full overflow-auto bg-[#0c0c0f] p-4 font-mono text-[12.5px] leading-relaxed text-[#e8e6ef]">
                    <code>
                      <Highlight code={html} lang="html" />
                    </code>
                  </pre>
                )}
              </div>
            </div>
            {/* Barre d'actions */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#1c1c24] px-4 py-2.5">
              <button
                onClick={() => void generate(lastPrompt)}
                disabled={busy}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2a2a33] bg-[#101014] px-3 py-1.5 text-xs text-[#c9c7d1] transition-colors duration-200 hover:border-[#ff6a00]/50 hover:text-[#ff8534] disabled:opacity-40"
              >
                <RefreshCw size={12} className={busy ? 'animate-spin' : ''} /> Régénérer
              </button>
              <button
                onClick={copyCode}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2a2a33] bg-[#101014] px-3 py-1.5 text-xs text-[#c9c7d1] transition-colors duration-200 hover:border-[#ff6a00]/50 hover:text-[#ff8534]"
              >
                <Copy size={12} /> {copied ? 'Copié !' : 'Copier'}
              </button>
              <button
                onClick={() => {
                  const blob = new Blob([html], { type: 'text/html' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = 'index.html'
                  a.click()
                  URL.revokeObjectURL(url)
                }}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2a2a33] bg-[#101014] px-3 py-1.5 text-xs text-[#c9c7d1] transition-colors duration-200 hover:border-[#ff6a00]/50 hover:text-[#ff8534]"
              >
                <Download size={12} /> index.html
              </button>
              <button
                onClick={() =>
                  onSaveFile({
                    name: nextFileName(files, 'html'),
                    lang: 'html',
                    content: html,
                    source: 'studio',
                  })
                }
                className="neon-btn flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-all duration-200 hover:brightness-110"
              >
                <FilePlus2 size={12} /> Enregistrer
              </button>
            </div>
          </div>

          {/* Itération */}
          <div className="flex w-80 flex-col border-l border-[#1c1c24]">
            <div className="border-b border-[#1c1c24] px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#6b6975]">Itérer</p>
              <p className="mt-0.5 text-[11px] text-[#6b6975]">Demande une modification, LEXOS réécrit le fichier.</p>
            </div>
            <div className="panel-grid flex-1 overflow-y-auto px-4 py-3">
              <p className="text-xs leading-relaxed text-[#9c9aa6]">
                <span className="text-[#ff8534]">Dernière demande :</span> {lastPrompt}
              </p>
            </div>
            <div className="border-t border-[#1c1c24] p-3">
              <div className="flex items-end gap-2 rounded-xl border border-[#2a2a33] bg-[#101014] p-2 transition-shadow duration-300 focus-within:border-[#ff6a00]/60 focus-within:shadow-[0_0_20px_rgba(255,106,0,.15)]">
                <textarea
                  value={modify}
                  onChange={(e) => setModify(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void generate(modify, html)
                    }
                  }}
                  rows={Math.min(5, Math.max(2, modify.split('\n').length))}
                  placeholder="Ex : change les couleurs en bleu…"
                  className="max-h-32 flex-1 resize-none bg-transparent px-2 py-1 text-sm text-white placeholder-[#6b6975] outline-none"
                />
                {busy ? (
                  <button
                    onClick={() => abortRef.current?.abort()}
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#2a2a33] bg-[#16161c] text-[#ff6a00] transition-colors duration-200 hover:bg-[#ff6a00]/10"
                    title="Arrêter"
                  >
                    <Square size={13} />
                  </button>
                ) : (
                  <button
                    onClick={() => void generate(modify, html)}
                    disabled={!modify.trim()}
                    className="neon-btn flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-white transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-30 disabled:shadow-none"
                    title="Appliquer"
                  >
                    <SendHorizonal size={14} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
