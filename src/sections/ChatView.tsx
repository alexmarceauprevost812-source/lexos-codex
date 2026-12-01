import { useEffect, useRef, useState } from 'react'
import { Bot, Eraser, SendHorizonal, Square, User } from 'lucide-react'
import { Markdown } from '@/lib/markdown'
import { demoReply, streamChat, type ChatMessage, type EngineSettings } from '@/lib/engine'
import { extFromLang, nextFileName, type FileRecord } from '@/lib/files'

interface Msg extends ChatMessage {
  id: string
}

const CHAT_KEY = 'rea.chat'

const SUGGESTIONS = [
  'Écris une fonction Python qui trie une liste de dictionnaires par clé',
  'Crée un composant React bouton avec effet néon',
  'Explique-moi ce qu\'est un moteur de recherche vectoriel',
  'Génère un script shell qui surveille un dossier',
]

function load(): Msg[] {
  try {
    const raw = localStorage.getItem(CHAT_KEY)
    if (raw) return JSON.parse(raw) as Msg[]
  } catch {
    /* ignore */
  }
  return []
}

let uid = 0
const nid = () => `m${Date.now().toString(36)}-${uid++}`

export default function ChatView({
  settings,
  engineOnline,
  files,
  onSaveFile,
}: {
  settings: EngineSettings
  engineOnline: boolean
  files: FileRecord[]
  onSaveFile: (f: Omit<FileRecord, 'id' | 'createdAt'>) => void
}) {
  const [messages, setMessages] = useState<Msg[]>(load)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    localStorage.setItem(CHAT_KEY, JSON.stringify(messages))
  }, [messages])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const saveCode = (code: string, lang: string) => {
    onSaveFile({
      name: nextFileName(files, extFromLang(lang)),
      lang,
      content: code,
      source: 'chat',
    })
  }

  const typeOut = (full: string, msgId: string) => {
    // Mode démo : frappe animée, fluide
    let i = 0
    let current = ''
    const step = Math.max(4, Math.round(full.length / 220))
    const timer = setInterval(() => {
      i = Math.min(full.length, i + step)
      current = full.slice(0, i)
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, content: current } : m)))
      if (i >= full.length) {
        clearInterval(timer)
        setBusy(false)
      }
    }, 24)
    const ac = new AbortController()
    abortRef.current = ac
    ac.signal.addEventListener('abort', () => {
      clearInterval(timer)
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, content: current } : m)))
      setBusy(false)
    })
  }

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim()
    if (!text || busy) return
    setInput('')
    const history: ChatMessage[] = messages.map(({ role, content }) => ({ role, content }))
    const userMsg: Msg = { id: nid(), role: 'user', content: text }
    const asstMsg: Msg = { id: nid(), role: 'assistant', content: '' }
    setMessages((prev) => [...prev, userMsg, asstMsg])
    setBusy(true)

    const fail = () => {
      typeOut(demoReply(text), asstMsg.id)
    }

    try {
      if (!engineOnline) {
        fail()
        return
      }
      const ac = new AbortController()
      abortRef.current = ac
      await streamChat(settings, [...history, { role: 'user', content: text }], {
        signal: ac.signal,
        onToken: (chunk) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === asstMsg.id ? { ...m, content: m.content + chunk } : m))
          )
        },
      })
      setBusy(false)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setBusy(false)
      } else {
        fail()
      }
    }
  }

  const stop = () => abortRef.current?.abort()
  const clear = () => {
    stop()
    setMessages([])
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
    }
  }

  return (
    <div className="flex h-full flex-col">
      {/* En-tête */}
      <header className="flex items-center justify-between border-b border-[#1c1c24] px-6 py-3">
        <div className="flex items-center gap-3">
          <Bot size={18} className="text-[#ff6a00]" />
          <h1 className="text-sm font-semibold tracking-wide text-white">Codex Chat</h1>
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              engineOnline
                ? 'border-[#ff6a00]/40 bg-[#ff6a00]/10 text-[#ff8534]'
                : 'border-[#3a3a45] bg-[#16161c] text-[#9c9aa6]'
            }`}
          >
            {engineOnline ? 'Moteur local connecté' : 'Mode démo'}
          </span>
        </div>
        <button
          onClick={clear}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-white/5 hover:text-white"
        >
          <Eraser size={13} /> Effacer
        </button>
      </header>

      {/* Messages */}
      <div className="panel-grid flex-1 overflow-y-auto px-6 py-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-6">
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#ff6a00]/40 bg-[#ff6a00]/10 shadow-[0_0_30px_rgba(255,106,0,.25)]">
                <Bot size={26} className="text-[#ff6a00]" />
              </div>
              <p className="text-lg font-semibold text-white">LEXOS Codex</p>
              <p className="mt-1 max-w-sm text-sm text-[#9c9aa6]">
                Pose ta question — le code généré peut être envoyé directement dans le panneau
                <span className="text-[#ff8534]"> Fichiers</span>.
              </p>
            </div>
            <div className="grid w-full max-w-2xl grid-cols-1 gap-2 md:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="cursor-pointer rounded-xl border border-[#23232b] bg-[#101014]/80 px-4 py-3 text-left text-[13px] text-[#c9c7d1] transition-all duration-200 hover:border-[#ff6a00]/50 hover:bg-[#161014] hover:text-white hover:shadow-[0_0_16px_rgba(255,106,0,.15)]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6">
            {messages.map((m) => (
              <div key={m.id} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : ''}`}>
                {m.role === 'assistant' && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#ff6a00]/40 bg-[#ff6a00]/10">
                    <Bot size={15} className="text-[#ff6a00]" />
                  </div>
                )}
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                    m.role === 'user'
                      ? 'bg-[#1b1b22] text-white'
                      : 'border border-[#20202a] bg-[#101014]/90'
                  }`}
                >
                  {m.role === 'user' ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                  ) : (
                    <Markdown text={m.content} onSave={saveCode} />
                  )}
                </div>
                {m.role === 'user' && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#2a2a33] bg-[#16161c]">
                    <User size={15} className="text-[#9c9aa6]" />
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Zone de saisie */}
      <div className="border-t border-[#1c1c24] px-6 py-4">
        <div className="mx-auto flex max-w-3xl items-end gap-3 rounded-2xl border border-[#2a2a33] bg-[#101014] p-2 shadow-[0_0_0_1px_rgba(255,106,0,0)] transition-shadow duration-300 focus-within:border-[#ff6a00]/60 focus-within:shadow-[0_0_24px_rgba(255,106,0,.15)]">
          <textarea
            ref={taRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
            rows={Math.min(6, Math.max(1, input.split('\n').length))}
            placeholder="Décris ce que LEXOS doit coder… (Entrée pour envoyer)"
            className="max-h-40 flex-1 resize-none bg-transparent px-3 py-2 text-sm text-white placeholder-[#6b6975] outline-none"
          />
          {busy ? (
            <button
              onClick={stop}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#2a2a33] bg-[#16161c] text-[#ff6a00] transition-colors duration-200 hover:bg-[#ff6a00]/10"
              title="Arrêter"
            >
              <Square size={15} />
            </button>
          ) : (
            <button
              onClick={() => void send()}
              disabled={!input.trim()}
              className="neon-btn flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-white transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-30 disabled:shadow-none"
              title="Envoyer"
            >
              <SendHorizonal size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
