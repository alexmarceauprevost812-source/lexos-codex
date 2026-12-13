// ─── LEXOS·CODEX — version téléphone (APK) ─────────────────────────────────────
// Juste le chat : discussion, recherche web, images et photos envoyées à l'IA
// locale. Menu à gauche qui glisse, avec les sessions (conversations).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageCircle, Plus, Settings2, Trash2, Wifi, X } from 'lucide-react'
import ChatView from '@/sections/ChatView'
import SettingsView from '@/sections/SettingsView'
import { fetchLocalModels, loadSettings, saveSettings, testConnection, type EngineSettings, type LocalModel } from '@/lib/engine'
import { APP_VERSION } from '@/lib/update'

interface Session {
  id: string
  title: string
  updatedAt: number
  /** nombre de messages (évite de remettre la session en haut pour rien) */
  n?: number
}

const SESSIONS_KEY = 'lexos-mobile.sessions'
const CURRENT_KEY = 'lexos-mobile.current'
const chatKey = (id: string) => `lexos-mobile.chat.${id}`

function newSession(): Session {
  return { id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: 'Nouvelle session', updatedAt: Date.now() }
}

function loadSessions(): Session[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY)
    const list = raw ? (JSON.parse(raw) as Session[]) : []
    if (list.length > 0) return list
  } catch {
    /* ignore */
  }
  return [newSession()]
}

/** Titre d'une session : le début du premier message de l'utilisateur. */
function titleFrom(msgs: Array<{ role: string; content: unknown }>): string | null {
  const first = msgs.find((m) => m.role === 'user')
  if (!first) return null
  let text = ''
  if (typeof first.content === 'string') text = first.content
  else if (Array.isArray(first.content)) {
    const t = (first.content as Array<{ type: string; text?: string }>).find((p) => p.type === 'text')
    text = t?.text ?? ''
    if (!text.trim()) return '📷 Photo'
  }
  text = text.replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length > 42 ? text.slice(0, 42) + '…' : text
}

function when(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' })
}

export default function MobileApp() {
  const [settings, setSettings] = useState<EngineSettings>(loadSettings)
  const [engineOnline, setEngineOnline] = useState(false)
  const [models, setModels] = useState<LocalModel[]>([])
  const [checked, setChecked] = useState(false)

  const [sessions, setSessions] = useState<Session[]>(loadSessions)
  const [current, setCurrent] = useState<string>(() => {
    const saved = localStorage.getItem(CURRENT_KEY)
    return saved && loadSessions().some((s) => s.id === saved) ? saved : loadSessions()[0].id
  })
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => saveSettings(settings), [settings])
  useEffect(() => {
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions))
    } catch {
      /* stockage plein */
    }
  }, [sessions])
  useEffect(() => localStorage.setItem(CURRENT_KEY, current), [current])

  // S'assure que la session courante existe toujours
  useEffect(() => {
    if (!sessions.some((s) => s.id === current) && sessions[0]) setCurrent(sessions[0].id)
  }, [sessions, current])

  const checkEngine = useCallback(async () => {
    const [info, list] = await Promise.all([testConnection(settings), fetchLocalModels(settings)])
    setEngineOnline(info.ok)
    setModels(list)
    setChecked(true)
    if (info.ok && info.models.length > 0 && !settings.model) {
      setSettings((prev) => ({ ...prev, model: info.models[0] }))
    }
  }, [settings])

  useEffect(() => {
    void checkEngine()
    const t = window.setInterval(() => void checkEngine(), 20000)
    return () => window.clearInterval(t)
  }, [checkEngine])

  // Bouton « retour » d'Android : ferme le menu / les paramètres d'abord
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        setSettingsOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const createSession = () => {
    // pas de doublon de sessions vides : on réutilise celle qui est vide
    const empty = sessions.find((s) => s.title === 'Nouvelle session' && !localStorage.getItem(chatKey(s.id))?.includes('"role"'))
    if (empty) {
      setCurrent(empty.id)
    } else {
      const s = newSession()
      setSessions((prev) => [s, ...prev])
      setCurrent(s.id)
    }
    setMenuOpen(false)
  }

  const deleteSession = (id: string) => {
    localStorage.removeItem(chatKey(id))
    setSessions((prev) => {
      const rest = prev.filter((s) => s.id !== id)
      return rest.length > 0 ? rest : [newSession()]
    })
  }

  const onMessagesChange = useCallback(
    (msgs: Array<{ role: string; content: unknown }>) => {
      const title = titleFrom(msgs)
      if (!title || msgs.length === 0) return
      setSessions((prev) => {
        const s = prev.find((x) => x.id === current)
        if (!s) return prev
        if (s.title === title && s.n === msgs.length) return prev
        const updated = { ...s, title, updatedAt: Date.now(), n: msgs.length }
        return [updated, ...prev.filter((x) => x.id !== current)]
      })
    },
    [current],
  )

  const sorted = useMemo(() => [...sessions].sort((a, b) => b.updatedAt - a.updatedAt), [sessions])
  const isLocalhost = /\/\/(localhost|127\.0\.0\.1)/.test(settings.baseUrl)

  return (
    <div className="relative flex h-[100dvh] min-h-0 overflow-clip bg-[#0a0a0c] text-[#f4f2ee]" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      {/* ─── Chat ─── */}
      <main className="flex min-w-0 flex-1 flex-col">
        {checked && !engineOnline && (
          <button
            onClick={() => setSettingsOpen(true)}
            className="flex cursor-pointer items-center gap-2 border-b border-[#ff6a00]/30 bg-[#ff6a00]/10 px-3 py-2 text-left text-[12px] text-[#ffb27a]"
          >
            <Wifi size={14} className="shrink-0" />
            <span>
              IA locale introuvable{isLocalhost ? ' — sur le téléphone, mets l\'adresse de ton PC (ex. http://192.168.1.20:11434/v1)' : ''}. Touche ici pour régler.
            </span>
          </button>
        )}
        <div className="min-h-0 flex-1">
          <ChatView
            key={current}
            mode="chat"
            compact
            storageKey={chatKey(current)}
            onMenu={() => setMenuOpen(true)}
            onMessagesChange={onMessagesChange}
            settings={settings}
            engineOnline={engineOnline}
            files={[]}
            models={models}
            onModelChange={(id) => setSettings((p) => ({ ...p, model: id }))}
            onSaveFile={() => {}}
            onDeleteFile={() => {}}
          />
        </div>
      </main>

      {/* ─── Voile sombre derrière le menu ─── */}
      <div
        onClick={() => setMenuOpen(false)}
        className={`absolute inset-0 z-30 bg-black/60 backdrop-blur-[2px] transition-opacity duration-300 ease-out ${
          menuOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />

      {/* ─── Menu de gauche (sessions) ─── */}
      <aside
        className={`absolute inset-y-0 left-0 z-40 flex w-[82%] max-w-[320px] flex-col border-r border-[#1c1c24] bg-[#0d0d11] shadow-[8px_0_40px_rgba(0,0,0,.6)] transition-[transform,visibility] duration-300 ease-[cubic-bezier(.22,1,.36,1)] ${
          menuOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'
        }`}
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="flex items-center gap-2.5 border-b border-[#1c1c24] px-4 py-4">
          <img src="./icon-192.png" alt="LEXOS" className="h-9 w-9 rounded-xl border border-[#ff6a00]/50 shadow-[0_0_18px_rgba(255,106,0,.35)]" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold tracking-wide text-white">
              LEXOS<span className="text-[#ff6a00]">·</span>CODEX
            </p>
            <p className="text-[10px] uppercase tracking-widest text-[#6b6975]">chat IA local</p>
          </div>
          <button
            onClick={() => setMenuOpen(false)}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#6b6975] hover:bg-white/5 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-3">
          <button
            onClick={createSession}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#ff6a00] px-3 py-2.5 text-[13px] font-semibold text-black shadow-[0_0_20px_rgba(255,106,0,.35)] transition-all duration-200 active:scale-[.98]"
          >
            <Plus size={15} /> Nouvelle session
          </button>
        </div>

        <p className="px-4 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#6b6975]">Sessions</p>
        <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
          {sorted.map((s) => {
            const active = s.id === current
            return (
              <div
                key={s.id}
                className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 transition-colors duration-200 ${
                  active ? 'bg-[#ff6a00]/12 text-white' : 'text-[#c9c7d1] hover:bg-white/5'
                }`}
              >
                <button
                  onClick={() => {
                    setCurrent(s.id)
                    setMenuOpen(false)
                  }}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                >
                  <MessageCircle size={14} className={active ? 'shrink-0 text-[#ff6a00]' : 'shrink-0 text-[#6b6975]'} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">{s.title}</span>
                    <span className="block text-[10px] text-[#6b6975]">{when(s.updatedAt)}</span>
                  </span>
                </button>
                <button
                  onClick={() => deleteSession(s.id)}
                  title="Supprimer la session"
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#4a4955] hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )
          })}
        </nav>

        <div className="border-t border-[#1c1c24] p-2">
          <button
            onClick={() => {
              setMenuOpen(false)
              setSettingsOpen(true)
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2.5 text-[13px] text-[#9c9aa6] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
          >
            <Settings2 size={15} /> Paramètres
            <span className={`ml-auto h-2 w-2 rounded-full ${engineOnline ? 'bg-[#ff6a00] shadow-[0_0_8px_#ff6a00]' : 'bg-[#3a3a45]'}`} />
          </button>
          <p className="px-3 pt-1 font-mono text-[9px] text-[#3f3e49]">v{APP_VERSION} · APK</p>
        </div>
      </aside>

      {/* ─── Paramètres (glisse du bas) ─── */}
      <div
        className={`absolute inset-0 z-50 flex flex-col bg-[#0a0a0c] transition-[transform,visibility] duration-300 ease-[cubic-bezier(.22,1,.36,1)] ${
          settingsOpen ? 'visible translate-y-0' : 'pointer-events-none invisible translate-y-full'
        }`}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex items-center justify-between border-b border-[#1c1c24] px-3 py-2">
          <p className="text-sm font-semibold text-white">Paramètres</p>
          <button
            onClick={() => {
              setSettingsOpen(false)
              void checkEngine()
            }}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-[#ff8534] hover:bg-[#ff6a00]/10"
          >
            OK
          </button>
        </div>
        <div className="border-b border-[#1c1c24] bg-[#101014] px-4 py-3 text-[12px] leading-relaxed text-[#9c9aa6]">
          <p className="mb-1 font-semibold text-[#ffb27a]">Brancher le téléphone sur l'IA de ton PC</p>
          <p>
            1. Sur le PC, lance Ollama en mode réseau (PowerShell) :{' '}
            <span className="font-mono text-[11px] text-white">$env:OLLAMA_HOST="0.0.0.0"; $env:OLLAMA_ORIGINS="*"; ollama serve</span>
          </p>
          <p>
            2. Trouve l'adresse du PC avec <span className="font-mono text-white">ipconfig</span> (Adresse IPv4).
          </p>
          <p>
            3. Plus bas, mets <span className="font-mono text-white">http://ADRESSE-DU-PC:11434/v1</span> (même wifi), puis « Tester ».
          </p>
          <p className="mt-1">
            Pour voir les photos, prends un modèle « vision » : <span className="font-mono text-white">gemma3</span>,{' '}
            <span className="font-mono text-white">qwen2.5vl</span> ou <span className="font-mono text-white">llava</span>.
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SettingsView settings={settings} models={models} onChange={setSettings} />
        </div>
      </div>
    </div>
  )
}
