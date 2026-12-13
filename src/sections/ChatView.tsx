import { useEffect, useRef, useState } from 'react'
import { Clapperboard, CloudSun, Eraser, FileCode2, Globe, ImagePlus, Images, Maximize2, MonitorPlay, Paperclip, Pause, Play, RefreshCw, ScanSearch, SendHorizonal, Square, User, Video, X } from 'lucide-react'
import AgentAvatar from '@/components/AgentAvatar'
import TypeText from '@/components/TypeText'
import ModelPicker from '@/components/ModelPicker'
import FileViewer from '@/components/FileViewer'
import { Markdown } from '@/lib/markdown'
import {
  demoReply,
  streamChat,
  type ChatMessage,
  type ContentPart,
  type EngineSettings,
  type LocalModel,
  engineIsOllama,
  looksUnfinished,
  mergeContinuation,
} from '@/lib/engine'
import { fetchGithub, fetchPage, getWeather, imageToDataUrl, searchImages, searchVideos, searchWeb, youtubeSearchUrl, type MediaResult } from '@/lib/web'
import {
  ACTION_TOOLS,
  actionAvailable,
  requestFromToolCall,
  runAction,
  uploadImage,
  type ActionFormat,
  type ActionKind,
  type ActionMedia,
  type ActionRequest,
} from '@/lib/action'
import { reaChat, reaStatus, type ReaStatus } from '@/lib/rea'
import { FILE_NAMING_RULE, extFromLang, extractCodeBlocks, findBlockName, nextFileName, type FileRecord } from '@/lib/files'
import { EDIT_RULE, applyEdits, isEditLang, parseEdits } from '@/lib/edits'
import { buildPreviewDoc } from '@/lib/preview'

interface Msg extends ChatMessage {
  id: string
  attachments?: Attachment[]
  /** la réponse a été coupée (plus de place / tokens) : bouton « Continuer » */
  truncated?: boolean
  /** mis en pause par l'utilisateur : bouton « Reprendre » */
  paused?: boolean
  /** créations de 3-2-1 Action (images, vidéos, voix) */
  medias?: ActionMedia[]
}

/** Pièce jointe d'un message : image (dataURL), texte ou contenu web/GitHub. */
export interface Attachment {
  id: string
  kind: 'image' | 'text' | 'web' | 'video'
  name: string
  data: string
  /** miniature à afficher (image trouvée sur Internet, vidéo) */
  thumb?: string
  /** vidéo : adresse jouable dans le chat */
  src?: string
  /** vidéo : lecteur intégré (Dailymotion…) */
  embed?: string
}

const CHAT_KEYS = { codex: 'rea.chat', chat: 'rea.discuss' } as const

const ACTION_LABELS: Array<{ kind: ActionKind; label: string; hint: string }> = [
  { kind: 'creer_image', label: 'Créer une image', hint: 'Décris ton image (ex : un renard astronaute, style dessin animé)…' },
  { kind: 'animer_image', label: 'Animer une image', hint: 'Décris le mouvement (ex : il salue de la main)…' },
  { kind: 'retoucher_image', label: 'Retoucher une image', hint: "Décris l'image voulue au complet…" },
  { kind: 'faire_parler', label: 'Faire une voix', hint: 'La phrase à dire…' },
]

const SUGGESTIONS = [
  'Écris une fonction Python qui trie une liste de dictionnaires par clé',
  'Crée un composant React bouton avec effet néon',
  'Explique-moi ce qu\'est un moteur de recherche vectoriel',
  'Génère un script shell qui surveille un dossier',
]

const SUGGESTIONS_CHAT = [
  'Explique-moi l\'intelligence artificielle en une minute',
  'Donne-moi des idées pour apprendre à coder',
  'Raconte-moi une anecdote sur Internet',
  'Aide-moi à rédiger un message professionnel',
]

function load(key: string): Msg[] {
  try {
    const raw = localStorage.getItem(key)
    if (raw) return JSON.parse(raw) as Msg[]
  } catch {
    /* ignore */
  }
  return []
}

let uid = 0
const nid = () => `m${Date.now().toString(36)}-${uid++}`

export default function ChatView({
  mode = 'codex',
  settings,
  engineOnline,
  files,
  models,
  onModelChange,
  onSaveFile,
  onDeleteFile,
}: {
  mode?: 'codex' | 'chat'
  settings: EngineSettings
  engineOnline: boolean
  files: FileRecord[]
  models: LocalModel[]
  onModelChange: (id: string) => void
  onSaveFile: (f: Omit<FileRecord, 'id' | 'createdAt'>) => void
  onDeleteFile: (id: string) => void
}) {
  const chatKey = CHAT_KEYS[mode]
  const [messages, setMessages] = useState<Msg[]>(() => load(chatKey))
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [tool, setTool] = useState<'web' | 'github' | 'images' | 'video' | 'meteo' | 'action' | null>(null)
  const [toolInput, setToolInput] = useState('')
  const [toolBusy, setToolBusy] = useState(false)
  const [toolError, setToolError] = useState('')
  const [mediaResults, setMediaResults] = useState<MediaResult[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const imgRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // ─── 3-2-1 Action ────────────────────────────────────────────────────────
  // ─── REA : analyse de programmes ─────────────────────────────────────────
  const [rea, setRea] = useState<ReaStatus>({ ready: false, decompile: false })
  const [reaOn, setReaOn] = useState(false)

  const [actionReady, setActionReady] = useState(false)
  const [actionKind, setActionKind] = useState<ActionKind>('creer_image')
  const [actionFormat, setActionFormat] = useState<ActionFormat>('carre')
  /** LEXOS peut-il s'en servir tout seul ? Oui dans le Chat, non dans Codex par défaut. */
  const autoKey = `lexos-action-auto-${mode}`
  const [actionAuto, setActionAuto] = useState(() => (localStorage.getItem(autoKey) ?? (mode === 'chat' ? 'oui' : 'non')) === 'oui')
  /** modèles qui ont refusé les outils : inutile de redemander à chaque message */
  const noToolsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    void actionAvailable().then(setActionReady)
    void reaStatus().then(setRea)
  }, [])

  // Panneau fichiers à droite
  const [openFile, setOpenFile] = useState<FileRecord | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)

  const openFilePanel = (f: FileRecord) => {
    setOpenFile(f)
    requestAnimationFrame(() => requestAnimationFrame(() => setPanelOpen(true)))
  }

  const closeFilePanel = () => {
    setPanelOpen(false)
    window.setTimeout(() => setOpenFile(null), 280)
  }

  const messagesRef = useRef(messages)
  messagesRef.current = messages
  /** message en train de s'écrire (pour la pause) */
  const streamingIdRef = useRef<string | null>(null)
  const MAX_AUTO_CONTINUE = 3

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id

  useEffect(() => {
    try {
      localStorage.setItem(chatKey, JSON.stringify(messages))
    } catch {
      // stockage plein (images…) : on garde la conversation en mémoire sans planter l'app
    }
  }, [messages, chatKey])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const saveCode = (code: string, lang: string) => {
    const texts = messages.map((m) => (typeof m.content === 'string' ? m.content : ''))
    onSaveFile({
      name: findBlockName(texts, code) ?? nextFileName(files, extFromLang(lang)),
      lang,
      content: code,
      source: 'chat',
    })
  }

  // ─── Capture automatique des fichiers écrits dans le chat ────────────────
  // Quand LEXOS termine une réponse, chaque bloc de code devient un fichier
  // dans la colonne de droite. Les blocs nommés (```tsx src/App.tsx ou
  // commentaire « fichier: nom ») se mettent à jour au lieu de se dupliquer,
  // et un bloc dont le contenu existe déjà n'est jamais recréé (même en
  // rouvrant le chat, l'historique ne produit pas de doublons).

  const filesRef = useRef(files)
  filesRef.current = files
  const processedBlocks = useRef<Set<string>>(new Set())

  // Résultat des modifications ligne par ligne (blocs « edit »), gardé entre
  // les sessions pour ne jamais réappliquer une modification déjà faite.
  type EditStatus = { name: string; applied: number; failed: number; missing?: boolean }
  const EDITS_KEY = 'rea.edits'
  const [editStatus, setEditStatus] = useState<Record<string, EditStatus>>(() => {
    try {
      return JSON.parse(localStorage.getItem(EDITS_KEY) ?? '{}') as Record<string, EditStatus>
    } catch {
      return {}
    }
  })
  const editStatusRef = useRef(editStatus)
  editStatusRef.current = editStatus
  useEffect(() => {
    try {
      localStorage.setItem(EDITS_KEY, JSON.stringify(editStatus))
    } catch {
      /* stockage plein */
    }
  }, [editStatus])

  // ─── Studio (aperçu) dans la colonne de droite ───────────────────────────
  const [rightTab, setRightTab] = useState<'files' | 'studio'>('files')
  const [studioDoc, setStudioDoc] = useState<string | null>(null)
  const [studioNew, setStudioNew] = useState(false)
  const [previewKey, setPreviewKey] = useState(0)

  /** Ouvre l'aperçu dans un vrai onglet du navigateur (pleine fenêtre). */
  const openPreviewFullscreen = () => {
    if (!studioDoc) return
    const blob = new Blob([studioDoc], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank')
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  useEffect(() => {
    if (busy || mode === 'chat') return // le Chat libre ne capture pas de fichiers
    // attendre la fin de la génération pour capturer le code complet
    messages.forEach((m) => {
      if (m.role !== 'assistant' || typeof m.content !== 'string') return
      if (m.truncated) return // réponse coupée : on attend la suite avant de créer les fichiers
      extractCodeBlocks(m.content).forEach((b, i) => {
        const key = `${m.id}:${i}`
        if (processedBlocks.current.has(key)) return
        processedBlocks.current.add(key)

        // Bloc « edit » : on corrige seulement les lignes dans le fichier existant
        if (isEditLang(b.lang)) {
          if (editStatusRef.current[key]) return // déjà appliqué (même après redémarrage)
          const target =
            filesRef.current.find((f) => f.name === b.name) ??
            // sans nom de fichier seulement : un nom inconnu ne doit jamais toucher un autre fichier
            (!b.name && filesRef.current.length === 1 ? filesRef.current[0] : undefined)
          let status: EditStatus
          if (!target) {
            status = { name: b.name ?? '?', applied: 0, failed: 0, missing: true }
          } else {
            const r = applyEdits(target.content, parseEdits(b.code))
            status = { name: target.name, applied: r.applied, failed: r.failed }
            if (r.applied > 0) {
              const updated = { name: target.name, lang: target.lang, content: r.content, source: target.source }
              onSaveFile(updated)
              // garder la référence à jour si plusieurs blocs touchent le même fichier
              filesRef.current = filesRef.current.map((f) => (f.id === target.id ? { ...f, content: r.content } : f))
              if (/\.html?$/i.test(target.name)) {
                setStudioDoc(r.content)
                setStudioNew(true)
              }
            }
          }
          editStatusRef.current = { ...editStatusRef.current, [key]: status }
          setEditStatus((prev) => ({ ...prev, [key]: status }))
          return
        }

        // déduplication par contenu : un code identique existe déjà → on saute
        if (filesRef.current.some((f) => f.content === b.code)) return
        onSaveFile({
          name: b.name ?? nextFileName(filesRef.current, extFromLang(b.lang)),
          lang: b.lang,
          content: b.code,
          source: 'chat',
        })
      })
    })

    // Le studio apparaît : dès que le dernier message contient du HTML
    // affichable, on assemble l'aperçu et on bascule sur l'onglet Studio.
    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant' && typeof m.content === 'string')
    if (lastAssistant && typeof lastAssistant.content === 'string') {
      const doc = buildPreviewDoc(extractCodeBlocks(lastAssistant.content))
      if (doc && doc !== studioDoc) {
        setStudioDoc(doc)
        setStudioNew(true)
        setRightTab('studio')
      }
    }
  }, [messages, busy, onSaveFile, studioDoc, mode])

  // ─── Pièces jointes ────────────────────────────────────────────────────────

  const addAttachment = (a: Omit<Attachment, 'id'>) =>
    setAttachments((prev) => [...prev, { ...a, id: nid() }])

  /** Image redimensionnée (max 1024px, JPEG) pour rester légère en localStorage. */
  const onImagePick = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
        addAttachment({ kind: 'image', name: file.name, data: canvas.toDataURL('image/jpeg', 0.85) })
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const onFilePick = (file: File) => {
    if (file.size > 500 * 1024) {
      setToolError(`« ${file.name} » dépasse 500 Ko — texte trop lourd pour le contexte.`)
      return
    }
    const reader = new FileReader()
    reader.onload = () =>
      addAttachment({ kind: 'text', name: file.name, data: String(reader.result).slice(0, 20000) })
    reader.readAsText(file)
  }

  /** Image de départ : celle jointe au message, sinon la dernière de la conversation. */
  const startImage = async (sent: Attachment[], fresh: ActionMedia[]): Promise<string | undefined> => {
    const made = [...fresh].reverse().find((m) => m.type === 'image')
    if (made) return made.chemin
    const joined = [...sent].reverse().find((a) => a.kind === 'image')
    if (joined) return uploadImage(joined.data)
    for (const m of [...messagesRef.current].reverse()) {
      const media = [...(m.medias ?? [])].reverse().find((x) => x.type === 'image')
      if (media) return media.chemin
      const att = [...(m.attachments ?? [])].reverse().find((a) => a.kind === 'image')
      if (att) return uploadImage(att.data)
    }
    return undefined
  }

  /** Exécute les créations l'une après l'autre et les affiche dans le message `id`. */
  const performActions = async (id: string, requests: ActionRequest[], sent: Attachment[], intro = '') => {
    const ac = new AbortController()
    abortRef.current = ac
    streamingIdRef.current = null // ni pause ni reprise ici : arrêter suffit
    setBusy(true)
    const done: ActionMedia[] = []
    const show = (line: string) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, content: [intro, line].filter(Boolean).join('\n\n'), medias: [...done] } : m))
      )
    try {
      for (const r of requests) {
        const needsImage = r.kind === 'animer_image' || r.kind === 'retoucher_image'
        const image = needsImage ? await startImage(sent, done) : undefined
        done.push(...(await runAction({ ...r, image }, settings, { signal: ac.signal, onProgress: show })))
      }
      show(done.length ? `✅ C'est prêt : ${done.map((m) => `\`${m.nom}\``).join(', ')}` : "⚠️ 3-2-1 Action n'a rendu aucun fichier.")
    } catch (e) {
      show(ac.signal.aborted ? '⏹ Création arrêtée.' : `> ⚠️ **3-2-1 Action** : ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  /** Création demandée depuis le panneau, sans passer par le modèle. */
  const runActionPanel = async () => {
    const prompt = toolInput.trim()
    if (!prompt || busy) return
    const sent = attachments
    const label = ACTION_LABELS.find((a) => a.kind === actionKind)!.label
    const id = nid()
    setMessages((prev) => [
      ...prev,
      { id: nid(), role: 'user', content: `🎬 ${label} : ${prompt}`, attachments: sent },
      { id, role: 'assistant', content: '' },
    ])
    setToolInput('')
    setAttachments([])
    setTool(null)
    await performActions(
      id,
      [{ kind: actionKind, prompt, format: actionKind === 'creer_image' ? actionFormat : undefined }],
      sent
    )
  }

  const runTool = async () => {
    if (tool === 'action') return runActionPanel()
    const q = toolInput.trim()
    if (!q || toolBusy) return
    setToolBusy(true)
    setToolError('')
    try {
      if (tool === 'web') {
        if (/^https?:\/\//i.test(q) || /\.\w{2,}(\/|$)/.test(q)) {
          const content = await fetchPage(q, settings.jinaKey || undefined)
          addAttachment({ kind: 'web', name: `page : ${q}`, data: content })
        } else {
          const content = await searchWeb(q, settings.jinaKey || undefined)
          addAttachment({ kind: 'web', name: `recherche : ${q}`, data: content })
        }
        setToolInput('')
        setTool(null)
      } else if (tool === 'images' || tool === 'video') {
        setLastMediaQuery(q)
        const results = tool === 'images' ? await searchImages(q) : await searchVideos(q)
        if (results.length === 0) setToolError(`Aucun résultat pour « ${q} »`)
        setMediaResults(results)
        setToolInput('')
      } else if (tool === 'meteo') {
        const report = await getWeather(q)
        addAttachment({ kind: 'web', name: `météo : ${q}`, data: report })
        setToolInput('')
        setTool(null)
      } else {
        const res = await fetchGithub(q, settings.githubToken || undefined)
        addAttachment({ kind: 'web', name: `github : ${res.name}`, data: res.content })
        setToolInput('')
        setTool(null)
      }
    } catch (e) {
      setToolError(e instanceof Error ? e.message : String(e))
    } finally {
      setToolBusy(false)
    }
  }

  /**
   * Ajoute un résultat image/vidéo comme pièce jointe du prochain message.
   * Les résultats restent affichés : on peut en choisir plusieurs.
   */
  const [pickingMedia, setPickingMedia] = useState<string | null>(null)
  const [lastMediaQuery, setLastMediaQuery] = useState('')
  const pickMedia = async (m: MediaResult) => {
    if (tool === 'video') {
      addAttachment({
        kind: 'video',
        name: m.title,
        data: `Vidéo « ${m.title} » : ${m.page ?? m.playable ?? m.url}${m.page ? `\nPage : ${m.page}` : ''}`,
        thumb: m.thumb || undefined,
        src: m.embed ? undefined : m.playable ?? m.url,
        embed: m.embed,
      })
      return
    }
    // Les moteurs locaux n'acceptent pas les liens d'images : on télécharge
    // l'image et on la convertit en data URL, comme une image importée du PC.
    setPickingMedia(m.url)
    try {
      const dataUrl = await imageToDataUrl(m.thumb || m.url)
      addAttachment({ kind: 'image', name: m.title, data: dataUrl })
    } catch {
      // image non téléchargeable : on l'affiche quand même et on donne le lien au modèle
      addAttachment({
        kind: 'web',
        name: `image : ${m.title}`,
        data: `Image « ${m.title} » : ${m.url}${m.page ? `\nPage : ${m.page}` : ''}`,
        thumb: m.thumb,
      })
    } finally {
      setPickingMedia(null)
    }
  }

  /** Assemble texte + pièces jointes au format OpenAI multimodal. */
  const buildContent = (text: string): string | ContentPart[] => {
    const ctx = attachments
      .filter((a) => a.kind !== 'image')
      .map((a) => `<document name="${a.name}">\n${a.data}\n</document>`)
      .join('\n\n')
    const textPart = ctx ? `${ctx}\n\n${text}` : text
    const images = attachments.filter((a) => a.kind === 'image')
    if (images.length === 0) return textPart
    return [
      { type: 'text' as const, text: textPart },
      ...images.map((a) => ({ type: 'image_url' as const, image_url: { url: a.data } })),
    ]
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

  /** Contenu actuel des fichiers du projet, pour que le modèle puisse copier les lignes AVANT exactement. */
  const projectFilesContext = (): string => {
    const MAX_TOTAL = 14000
    const MAX_FILE = 7000
    let total = 0
    const parts: string[] = []
    for (const f of [...filesRef.current].sort((a, b) => b.createdAt - a.createdAt)) {
      if (total >= MAX_TOTAL) break
      const body = f.content.length > MAX_FILE ? f.content.slice(0, MAX_FILE) + '\n… [tronqué]' : f.content
      parts.push(`--- ${f.name} ---\n${body}`)
      total += body.length
    }
    return parts.length ? `\n\nFichiers actuels du projet :\n\n${parts.join('\n\n')}` : ''
  }

  const systemMessages = (): ChatMessage[] =>
    mode === 'chat'
      ? [{ role: 'system', content: `Tu es LEXOS, un assistant IA conversationnel. Réponds en français, de façon claire, naturelle et concise. Tu peux discuter de n'importe quel sujet : connaissances générales, conseils, rédaction, idées, apprentissage.` }]
      : [{ role: 'system', content: `Tu es LEXOS Codex, un assistant de programmation. Réponds en français. Quand on te demande une application, écris TOUS les fichiers nécessaires pour qu'elle marche (ex. index.html + style.css + app.js), pas seulement un. ${FILE_NAMING_RULE}\n\n${EDIT_RULE}${projectFilesContext()}` }]

  /**
   * Reprend une réponse coupée ou mise en pause, dans le même message.
   * `auto` compte les reprises automatiques (réponse coupée faute de place).
   */
  const continueReply = async (id: string, auto = 0, askInWords = false): Promise<void> => {
    // laisser React afficher les derniers morceaux avant de relire la conversation
    await new Promise((r) => setTimeout(r, 30))
    const all = messagesRef.current
    const idx = all.findIndex((m) => m.id === id)
    if (idx === -1) return
    const prior: ChatMessage[] = all.slice(0, idx + 1).map(({ role, content }) => ({ role, content }))
    const existing = typeof all[idx].content === 'string' ? all[idx].content : ''
    let cont = ''
    const show = (done: boolean) => {
      const merged = mergeContinuation(existing, cont, done)
      if (merged !== null) setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: merged } : m)))
    }
    // Ollama : on renvoie le message commencé en dernier, et le modèle continue
    // directement la même phrase (au lieu de recommencer sa réponse).
    const prefill = engineIsOllama(settings) && !askInWords
    const tail: ChatMessage[] = prefill
      ? []
      : [
          {
            role: 'user',
            content:
              "Ta réponse a été interrompue. Continue EXACTEMENT là où tu t'es arrêté, au caractère près, sans rien répéter et sans introduction.",
          },
        ]
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, paused: false } : m)))
    setBusy(true)
    streamingIdRef.current = id
    const ac = new AbortController()
    abortRef.current = ac
    let again = false
    let retryInWords = false
    try {
      const r = await streamChat(
        settings,
        [...systemMessages(), ...prior, ...tail],
        {
          signal: ac.signal,
          onToken: (chunk) => {
            cont += chunk
            show(false)
          },
        }
      )
      show(true)
      const final = mergeContinuation(existing, cont, true) ?? existing
      const nothing = cont.trim().length === 0
      // pas fini : coupé, bloc de code jamais refermé, ou le modèle n'a rien ajouté
      const stillCut = r.truncated || looksUnfinished(final) || nothing
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, truncated: stillCut } : m)))
      again = stillCut && auto < MAX_AUTO_CONTINUE
      // certains modèles ne savent pas continuer un message commencé : on leur demande en mots
      retryInWords = prefill && nothing
    } catch (e) {
      show(true) // garder ce qui a été écrit avant la pause
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        const err = e instanceof Error ? e.message : String(e)
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, content: `${m.content}\n\n> ⚠️ **Erreur du moteur** : ${err}` } : m))
        )
      }
    } finally {
      streamingIdRef.current = null
      setBusy(false)
    }
    if (again) await continueReply(id, auto + 1, askInWords || retryInWords)
  }

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim()
    if ((!text && attachments.length === 0) || busy) return
    const sentAttachments = attachments
    setInput('')
    setAttachments([])
    // messagesRef : toujours la conversation à jour (même pendant le mode projet automatique)
    const history: ChatMessage[] = messagesRef.current.map(({ role, content }) => ({ role, content }))
    const content = buildContent(text || 'Décrit ce que tu vois.')
    const userMsg: Msg = { id: nid(), role: 'user', content, attachments: sentAttachments }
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
      streamingIdRef.current = asstMsg.id
      if (reaOn && rea.ready && !projectRunRef.current) {
        streamingIdRef.current = null // une analyse ne se met pas en pause : on l'arrête
        const r = await reaChat(settings, [...systemMessages(), ...history, { role: 'user', content }], rea.decompile, {
          signal: ac.signal,
          onText: (full) => setMessages((prev) => prev.map((m) => (m.id === asstMsg.id ? { ...m, content: full } : m))),
        })
        if (!r.text.trim()) throw new Error("le modèle n'a rien répondu ; essaie un autre modèle")
        if (r.truncated) setMessages((prev) => prev.map((m) => (m.id === asstMsg.id ? { ...m, truncated: true } : m)))
        setBusy(false)
        return
      }
      const ask = (tools?: typeof ACTION_TOOLS) =>
        streamChat(settings, [...systemMessages(), ...history, { role: 'user', content }], {
          signal: ac.signal,
          tools,
          onToken: (chunk) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === asstMsg.id ? { ...m, content: m.content + chunk } : m))
            )
          },
        })
      const withTools = actionReady && actionAuto && !projectRunRef.current && !noToolsRef.current.has(settings.model)
      const r = await ask(withTools ? ACTION_TOOLS : undefined).catch((e: unknown) => {
        // ce modèle ne connaît pas les outils : on lui parle normalement
        if (!withTools || !(e instanceof Error) || !/tool/i.test(e.message)) throw e
        noToolsRef.current.add(settings.model)
        return ask()
      })
      streamingIdRef.current = null
      const requests = r.toolCalls.map(requestFromToolCall).filter((x): x is ActionRequest => x !== null)
      if (requests.length > 0) {
        await performActions(asstMsg.id, requests, sentAttachments, r.text.trim())
        return
      }
      if (r.truncated || (mode !== 'chat' && looksUnfinished(r.text))) {
        setMessages((prev) => prev.map((m) => (m.id === asstMsg.id ? { ...m, truncated: true } : m)))
        setBusy(false)
        // coupée faute de place : le moteur reprend tout seul où il était rendu
        await continueReply(asstMsg.id, 1)
        return
      }
      setBusy(false)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setBusy(false)
      } else {
        // Le moteur est en ligne mais a planté : on montre la vraie erreur
        // au lieu d'une fausse réponse « mode démo ».
        const err = e instanceof Error ? e.message : String(e)
        const hint = !settings.model
          ? ' — aucun modèle choisi : sélectionne-en un en haut du chat.'
          : Array.isArray(content)
            ? ' — ce modèle ne sait peut-être pas lire les images : prends un modèle « vision » (ex. llava, qwen2.5vl, gemma3).'
            : ' — vérifie que le modèle est bien chargé dans Ollama / LM Studio.'
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstMsg.id
              ? { ...m, content: `${m.content}${m.content ? '\n\n' : ''}> ⚠️ **Erreur du moteur** : ${err}${hint}` }
              : m
          )
        )
        setBusy(false)
      }
    }
  }

  const stop = () => {
    projectRunRef.current = false
    setProjectStep(0)
    abortRef.current?.abort()
  }

  // ─── Mode projet : écrire tous les fichiers, un après l'autre ─────────────
  // Les modèles locaux écrivent souvent un seul fichier puis s'arrêtent. Ici, on
  // leur redemande le fichier suivant jusqu'à ce qu'ils répondent « TERMINÉ ».
  const MAX_PROJECT_STEPS = 8
  const projectRunRef = useRef(false)
  const [projectStep, setProjectStep] = useState(0)

  const runProject = async () => {
    if (busy || projectRunRef.current) return
    projectRunRef.current = true
    for (let step = 1; step <= MAX_PROJECT_STEPS && projectRunRef.current; step++) {
      setProjectStep(step)
      const names = filesRef.current.map((f) => f.name).join(', ') || 'aucun'
      await send(
        `Mode projet (étape ${step}) — fichiers déjà écrits : ${names}.\n` +
          "Écris maintenant UN SEUL fichier qui manque pour que l'application fonctionne (ex. index.html, app.js, server.py…), complet, dans un bloc avec son nom. " +
          'Ne réécris pas les fichiers déjà faits. Si l\'application est complète, réponds seulement : TERMINÉ'
      )
      // laisser l'app créer le fichier avant l'étape suivante
      await new Promise((r) => setTimeout(r, 400))
      const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant')
      const text = typeof last?.content === 'string' ? last.content : ''
      if (!last || last.paused || last.truncated) break // pause, coupure ou arrêt : on attend l'utilisateur
      if (/TERMIN[ÉE]/i.test(text) && extractCodeBlocks(text).length === 0) break
      if (extractCodeBlocks(text).length === 0) break // le modèle n'a plus rien écrit
    }
    projectRunRef.current = false
    setProjectStep(0)
  }
  /** Pause : on arrête d'écrire, mais le message garde un bouton « Reprendre ». */
  const pause = () => {
    projectRunRef.current = false
    const id = streamingIdRef.current
    if (id) setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, truncated: true, paused: true } : m)))
    abortRef.current?.abort()
  }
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
    <div className="relative flex h-full min-h-0">
      {/* ─── Colonne conversation ─── */}
      <div className="flex min-w-0 flex-1 flex-col">
      {/* En-tête */}
      <header className="flex items-center justify-between border-b border-[#1c1c24] px-6 py-3">
        <div className="flex items-center gap-3">
          <AgentAvatar size={26} state={busy ? 'thinking' : 'idle'} />
          <h1 className="text-sm font-semibold tracking-wide text-white">{mode === 'chat' ? 'Chat' : 'Codex Chat'}</h1>
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              engineOnline
                ? 'border-[#ff6a00]/40 bg-[#ff6a00]/10 text-[#ff8534]'
                : 'border-[#3a3a45] bg-[#16161c] text-[#9c9aa6]'
            }`}
          >
            {engineOnline ? 'Moteur local connecté' : 'Mode démo'}
          </span>
          {engineOnline && <ModelPicker models={models} value={settings.model} onChange={onModelChange} />}
        </div>
        <button
          onClick={clear}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-white/5 hover:text-white"
        >
          <Eraser size={13} /> Effacer
        </button>
      </header>

      {/* Messages */}
      <div className="panel-grid min-h-0 flex-1 overflow-y-auto px-6 py-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-6">
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#ff6a00]/40 bg-[#ff6a00]/10 shadow-[0_0_30px_rgba(255,106,0,.25)]">
                <AgentAvatar size={44} state="idle" />
              </div>
              <p className="text-lg font-semibold text-white">{mode === 'chat' ? 'LEXOS Chat' : 'LEXOS Codex'}</p>
              <p className="mt-1 max-w-sm text-sm text-[#9c9aa6]">
                {mode === 'chat'
                  ? 'Discute avec LEXOS de n\'importe quel sujet — réponses en français.'
                  : <>Pose ta question — le code généré peut être envoyé directement dans le panneau<span className="text-[#ff8534]"> Fichiers</span>.</>}
              </p>
            </div>
            <div className="grid w-full max-w-2xl grid-cols-1 gap-2 md:grid-cols-2">
              {(mode === 'chat' ? SUGGESTIONS_CHAT : SUGGESTIONS).map((s) => (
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
                    <AgentAvatar
                      size={24}
                      state={busy && m.id === lastAssistantId ? 'thinking' : 'idle'}
                      glow={false}
                    />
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
                    <div className="space-y-2">
                      {Array.isArray(m.content) &&
                        m.content
                          .filter((p): p is { type: 'image_url'; image_url: { url: string } } => p.type === 'image_url')
                          .map((p, i) => (
                            <img
                              key={i}
                              src={p.image_url.url}
                              alt="Pièce jointe"
                              className="max-h-48 rounded-lg border border-[#2a2a33]"
                            />
                          ))}
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {Array.isArray(m.content)
                          ? (m.content.find((p) => p.type === 'text') as { type: 'text'; text: string } | undefined)?.text ?? ''
                          : m.content}
                      </p>
                      {m.attachments
                        ?.filter((a) => a.kind === 'video' || (a.kind === 'web' && a.thumb))
                        .map((a) =>
                          a.kind === 'video' && a.embed ? (
                            <iframe
                              key={a.id}
                              src={a.embed}
                              title={a.name}
                              allow="autoplay; fullscreen; picture-in-picture"
                              allowFullScreen
                              className="aspect-video w-full rounded-lg border border-[#2a2a33] bg-black"
                            />
                          ) : a.kind === 'video' ? (
                            <video
                              key={a.id}
                              src={a.src}
                              poster={a.thumb}
                              controls
                              preload="metadata"
                              className="max-h-64 w-full rounded-lg border border-[#2a2a33] bg-black"
                            />
                          ) : (
                            <img
                              key={a.id}
                              src={a.thumb}
                              alt={a.name}
                              className="max-h-48 rounded-lg border border-[#2a2a33]"
                            />
                          )
                        )}
                      {m.attachments && m.attachments.some((a) => a.kind !== 'image') && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {m.attachments
                            .filter((a) => a.kind !== 'image')
                            .map((a) => (
                              <span
                                key={a.id}
                                className="rounded-full border border-[#2a2a33] bg-black/30 px-2.5 py-0.5 font-mono text-[10px] text-[#9c9aa6]"
                                title={a.data.slice(0, 300)}
                              >
                                {a.kind === 'video' ? '🎬' : a.kind === 'web' ? '🌐' : '📄'} {a.name}
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Markdown
                      text={typeof m.content === 'string' ? m.content : ''}
                      onSave={saveCode}
                      editStatus={(i) => editStatus[`${m.id}:${i}`]}
                    />
                  )}
                  {m.medias && m.medias.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {m.medias.map((media) => (
                        <div key={media.chemin} title={media.chemin}>
                          {media.type === 'image' && (
                            <a href={media.url} target="_blank" rel="noreferrer">
                              <img src={media.url} alt={media.nom} className="max-h-96 rounded-lg border border-[#2a2a33]" />
                            </a>
                          )}
                          {media.type === 'video' && (
                            <video src={media.url} controls loop className="max-h-96 rounded-lg border border-[#2a2a33] bg-black" />
                          )}
                          {media.type === 'audio' && <audio src={media.url} controls className="w-72 max-w-full" />}
                        </div>
                      ))}
                    </div>
                  )}
                  {mode === 'codex' &&
                    m.role === 'assistant' &&
                    m.id === lastAssistantId &&
                    !m.truncated &&
                    !busy &&
                    typeof m.content === 'string' &&
                    extractCodeBlocks(m.content).length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-[#2a2a33] bg-black/20 px-3 py-2 text-xs text-[#9c9aa6]">
                        <span>Il manque des fichiers à ton app ?</span>
                        <button
                          onClick={() => void runProject()}
                          className="neon-btn flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold text-white transition-all duration-200 hover:brightness-110"
                        >
                          <Play size={12} /> Écrire les autres fichiers
                        </button>
                      </div>
                    )}
                  {m.role === 'assistant' && m.truncated && !busy && (
                    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-[#ff6a00]/30 bg-[#ff6a00]/8 px-3 py-2 text-xs text-[#ffb27a]">
                      <span>
                        {m.paused
                          ? '⏸ En pause.'
                          : "✂️ La réponse a été coupée (le modèle n'avait plus de place)."}
                      </span>
                      <button
                        onClick={() => void continueReply(m.id)}
                        className="neon-btn flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold text-white transition-all duration-200 hover:brightness-110"
                      >
                        <Play size={12} /> {m.paused ? 'Reprendre' : 'Continuer'}
                      </button>
                    </div>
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
        <div className="mx-auto max-w-3xl">
          {projectStep > 0 && (
            <p className="mb-2 rounded-lg border border-[#ff6a00]/30 bg-[#ff6a00]/8 px-3 py-1.5 text-[11px] text-[#ffb27a]">
              ⏩ Mode projet : fichier {projectStep} / {MAX_PROJECT_STEPS} — LEXOS écrit les fichiers un par un. ■ pour arrêter.
            </p>
          )}
          {/* Puces des pièces jointes */}
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {attachments.map((a) => (
                <span
                  key={a.id}
                  className="flex items-center gap-2 rounded-lg border border-[#ff6a00]/30 bg-[#ff6a00]/8 py-1 pl-1.5 pr-2 text-[11px] text-[#ffb27a]"
                >
                  {a.kind === 'image' || a.thumb ? (
                    <img src={a.kind === 'image' ? a.data : a.thumb} alt={a.name} className="h-6 w-6 rounded object-cover" />
                  ) : a.kind === 'video' ? (
                    <Video size={11} />
                  ) : (
                    <Paperclip size={11} />
                  )}
                  <span className="max-w-[200px] truncate">{a.name}</span>
                  <button
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                    title="Retirer"
                    className="cursor-pointer rounded p-0.5 text-[#9c9aa6] transition-colors duration-150 hover:text-white"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {toolError && (
            <p className="mb-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-300">
              {toolError}
            </p>
          )}

          {/* Popover outils : web / github / images / vidéo / météo */}
          {tool && (
            <div className="mb-2 rounded-xl border border-[#ff6a00]/30 bg-[#0d0d11] p-2 shadow-[0_0_20px_rgba(255,106,0,.12)]">
              <div className="flex items-center gap-2">
                {tool === 'web' && <Globe size={14} className="shrink-0 text-[#ff6a00]" />}
                {tool === 'github' && <GithubIcon />}
                {tool === 'images' && <Images size={14} className="shrink-0 text-[#ff6a00]" />}
                {tool === 'video' && <Video size={14} className="shrink-0 text-[#ff6a00]" />}
                {tool === 'meteo' && <CloudSun size={14} className="shrink-0 text-[#ff6a00]" />}
                {tool === 'action' && (
                  <>
                    <Clapperboard size={14} className="shrink-0 text-[#ff6a00]" />
                    <select
                      value={actionKind}
                      onChange={(e) => setActionKind(e.target.value as ActionKind)}
                      aria-label="Que faire avec 3-2-1 Action"
                      className="shrink-0 cursor-pointer rounded-lg border border-[#2a2a33] bg-[#16161c] px-2 py-1 text-xs text-white outline-none"
                    >
                      {ACTION_LABELS.map((a) => (
                        <option key={a.kind} value={a.kind}>{a.label}</option>
                      ))}
                    </select>
                    {actionKind === 'creer_image' && (
                      <select
                        value={actionFormat}
                        onChange={(e) => setActionFormat(e.target.value as ActionFormat)}
                        aria-label="Format de l'image"
                        className="shrink-0 cursor-pointer rounded-lg border border-[#2a2a33] bg-[#16161c] px-2 py-1 text-xs text-white outline-none"
                      >
                        <option value="carre">Carré</option>
                        <option value="vertical">Vertical</option>
                        <option value="horizontal">Horizontal</option>
                      </select>
                    )}
                  </>
                )}
                <input
                  autoFocus
                  value={toolInput}
                  onChange={(e) => setToolInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void runTool()
                    if (e.key === 'Escape') setTool(null)
                  }}
                  placeholder={
                    tool === 'action'
                      ? ACTION_LABELS.find((a) => a.kind === actionKind)!.hint
                      : tool === 'web'
                      ? 'Recherche web ou URL de page (ex : react hooks, github.com/…)…'
                      : tool === 'github'
                        ? 'URL GitHub (ex : github.com/owner/repo ou …/blob/main/src/app.ts)…'
                        : tool === 'images'
                          ? 'Chercher des images (ex : chat noir, paysage montagne…)…'
                          : tool === 'video'
                            ? 'Chercher des vidéos (ex : astronomie, océan…)…'
                            : 'Météo d\'une ville (ex : Paris, Marseille…)…'
                  }
                  className="min-w-0 flex-1 bg-transparent font-mono text-xs text-white placeholder-[#6b6975] outline-none"
                />
                <button
                  onClick={() => void runTool()}
                  disabled={!toolInput.trim() || toolBusy || (tool === 'action' && busy)}
                  className="neon-btn shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-all duration-200 hover:brightness-110 disabled:opacity-40"
                >
                  {toolBusy ? '…' : tool === 'action' ? 'Action !' : tool === 'images' || tool === 'video' ? 'Chercher' : 'Ajouter'}
                </button>
                <button
                  onClick={() => {
                    setTool(null)
                    setToolError('')
                    setMediaResults([])
                  }}
                  title="Fermer"
                  className="shrink-0 cursor-pointer rounded p-1 text-[#9c9aa6] transition-colors duration-150 hover:text-white"
                >
                  <X size={13} />
                </button>
              </div>

              {tool === 'action' && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9c9aa6]">
                  <span>
                    {actionKind === 'animer_image' || actionKind === 'retoucher_image'
                      ? "Image de départ : celle jointe au message, sinon la dernière de la conversation."
                      : 'Calculé sur ta carte graphique, gratuit.'}
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={actionAuto}
                      onChange={(e) => {
                        setActionAuto(e.target.checked)
                        localStorage.setItem(autoKey, e.target.checked ? 'oui' : 'non')
                      }}
                      className="accent-[#ff6a00]"
                    />
                    LEXOS peut s'en servir tout seul
                  </label>
                </div>
              )}
              {tool === 'video' && lastMediaQuery && (
                <a
                  href={youtubeSearchUrl(lastMediaQuery)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-block text-[11px] text-[#ff8534] underline-offset-2 hover:underline"
                >
                  ▶ Voir « {lastMediaQuery} » sur YouTube
                </a>
              )}
              {/* Résultats images / vidéos : grille de miniatures cliquables */}
              {mediaResults.length > 0 && (
                <p className="mt-2 text-[10px] text-[#6b6975]">
                  Clique sur {tool === 'video' ? 'une vidéo' : 'une image'} pour l'ajouter à ton message (tu peux en choisir plusieurs).
                </p>
              )}
              {mediaResults.length > 0 && (
                <div className="mt-1 grid max-h-64 grid-cols-4 gap-1.5 overflow-y-auto pr-1">
                  {mediaResults.map((m, i) => (
                    <button
                      key={i}
                      onClick={() => void pickMedia(m)}
                      disabled={pickingMedia === m.url}
                      title={`Ajouter : ${m.title}`}
                      className="group relative aspect-video cursor-pointer overflow-hidden rounded-lg border border-[#2a2a33] transition-all duration-150 hover:border-[#ff6a00]/60 hover:shadow-[0_0_12px_rgba(255,106,0,.25)]"
                    >
                      {m.thumb ? (
                        <img
                          src={m.thumb}
                          alt={m.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[#16161c] text-[#6b6975]">
                          <Video size={18} />
                        </div>
                      )}
                      {tool === 'video' && m.thumb && (
                        <span className="absolute inset-0 flex items-center justify-center text-lg text-white/90 drop-shadow">▶</span>
                      )}
                      {pickingMedia === m.url && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[10px] text-white">…</span>
                      )}
                      <span className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-1 py-0.5 text-left text-[8px] text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        {m.title}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="relative rounded-2xl border border-[#2a2a33] bg-[#101014] p-2 shadow-[0_0_0_1px_rgba(255,106,0,0)] transition-shadow duration-300 focus-within:border-[#ff6a00]/60 focus-within:shadow-[0_0_24px_rgba(255,106,0,.15)]">
            {/* ─── Barre d'outils horizontale ─── */}
            <div className="mb-1.5 flex items-center gap-1 border-b border-[#1c1c24] px-1 pb-1.5">
              <button
                onClick={() => imgRef.current?.click()}
                title="Ajouter une image"
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-[#6b6975] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
              >
                <ImagePlus size={13} /> Image
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                title="Joindre un fichier texte"
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-[#6b6975] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
              >
                <Paperclip size={13} /> Fichier
              </button>
              <button
                onClick={() => setTool(tool === 'web' ? null : 'web')}
                title="Recherche / page web"
                className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-200 ${
                  tool === 'web' ? 'bg-[#ff6a00]/15 text-[#ff8534]' : 'text-[#6b6975] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]'
                }`}
              >
                <Globe size={13} /> Web
              </button>
              <button
                onClick={() => setTool(tool === 'github' ? null : 'github')}
                title="Importer du code GitHub"
                className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-200 ${
                  tool === 'github' ? 'bg-[#ff6a00]/15 text-[#ff8534]' : 'text-[#6b6975] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]'
                }`}
              >
                <GithubIcon /> GitHub
              </button>
              <button
                onClick={() => {
                  setTool(tool === 'images' ? null : 'images')
                  setMediaResults([])
                }}
                title="Chercher des images sur Internet"
                className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-200 ${
                  tool === 'images' ? 'bg-[#ff6a00]/15 text-[#ff8534]' : 'text-[#6b6975] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]'
                }`}
              >
                <Images size={13} /> Images
              </button>
              <button
                onClick={() => {
                  setTool(tool === 'video' ? null : 'video')
                  setMediaResults([])
                }}
                title="Chercher des vidéos sur Internet"
                className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-200 ${
                  tool === 'video' ? 'bg-[#ff6a00]/15 text-[#ff8534]' : 'text-[#6b6975] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]'
                }`}
              >
                <Video size={13} /> Vidéo
              </button>
              <button
                onClick={() => setTool(tool === 'meteo' ? null : 'meteo')}
                title="Météo d'une ville"
                className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-200 ${
                  tool === 'meteo' ? 'bg-[#ff6a00]/15 text-[#ff8534]' : 'text-[#6b6975] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]'
                }`}
              >
                <CloudSun size={13} /> Météo
              </button>
              {rea.ready && (
                <button
                  onClick={() => setReaOn((v) => !v)}
                  aria-pressed={reaOn}
                  title="REA : le modèle analyse un programme ou un fichier de l'ordinateur, sans le lancer"
                  className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-200 ${
                    reaOn ? 'bg-[#ff6a00]/15 text-[#ff8534]' : 'text-[#6b6975] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]'
                  }`}
                >
                  <ScanSearch size={13} /> REA
                </button>
              )}
              {actionReady && (
                <button
                  onClick={() => setTool(tool === 'action' ? null : 'action')}
                  title="3-2-1 Action : créer des images, des vidéos et des voix sur ton ordinateur"
                  className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-200 ${
                    tool === 'action' ? 'bg-[#ff6a00]/15 text-[#ff8534]' : 'text-[#6b6975] hover:bg-[#ff6a00]/10 hover:text-[#ff8534]'
                  }`}
                >
                  <Clapperboard size={13} /> Action
                </button>
              )}
            </div>

            <div className="flex items-end gap-3">
            <textarea
              ref={taRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKey}
              rows={Math.min(6, Math.max(3, input.split('\n').length))}
              placeholder={reaOn ? 'Donne le chemin complet à analyser (ex : C:\\Jeux\\jeu.exe) et ta question…' : mode === 'chat' ? 'Discute avec LEXOS… (Entrée pour envoyer)' : 'Décris ce que LEXOS doit coder… (Entrée pour envoyer)'}
              className="max-h-40 flex-1 resize-none bg-transparent px-3 py-2 text-sm text-white placeholder-[#6b6975] outline-none"
            />
            {busy ? (
              <div className="flex gap-1.5">
              <button
                onClick={pause}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#2a2a33] bg-[#16161c] text-[#ff8534] transition-colors duration-200 hover:bg-[#ff6a00]/10"
                title="Pause (tu pourras reprendre où il était rendu)"
              >
                <Pause size={15} />
              </button>
              <button
                onClick={stop}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#2a2a33] bg-[#16161c] text-[#ff6a00] transition-colors duration-200 hover:bg-[#ff6a00]/10"
                title="Arrêter"
              >
                <Square size={15} />
              </button>
              </div>
            ) : (
              <button
                onClick={() => void send()}
                disabled={!input.trim() && attachments.length === 0}
                className="neon-btn flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-white transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-30 disabled:shadow-none"
                title="Envoyer"
              >
                <SendHorizonal size={16} />
              </button>
            )}
            </div>
          </div>
          <input
            ref={imgRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onImagePick(f)
              e.target.value = ''
            }}
          />
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.py,.js,.ts,.tsx,.jsx,.json,.css,.html,.xml,.yml,.yaml,.toml,.ini,.cfg,.sh,.bat,.sql,.rs,.go,.java,.c,.cpp,.h"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onFilePick(f)
              e.target.value = ''
            }}
          />
        </div>
      </div>
      </div>{/* fin colonne conversation */}

      {/* ─── Colonne droite : Fichiers + Studio (aperçu) — Codex seulement ─── */}
      {mode === 'codex' && (
      <aside className="flex min-h-0 w-80 shrink-0 flex-col border-l border-[#1c1c24] bg-[#0d0d11]">
        {/* Onglets */}
        <div className="flex items-center gap-1 border-b border-[#1c1c24] px-2 pt-2">
          <button
            onClick={() => setRightTab('files')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-t-lg px-3 py-2 text-[11px] font-semibold transition-colors duration-200 ${
              rightTab === 'files'
                ? 'bg-[#ff6a00]/10 text-white shadow-[inset_0_-2px_0_#ff6a00]'
                : 'text-[#6b6975] hover:text-white'
            }`}
          >
            <FileCode2 size={13} className={rightTab === 'files' ? 'text-[#ff6a00]' : ''} />
            Fichiers
            <span className="rounded-full bg-[#ff6a00]/15 px-1.5 py-0.5 font-mono text-[9px] text-[#ff8534]">{files.length}</span>
          </button>
          <button
            onClick={() => { setRightTab('studio'); setStudioNew(false) }}
            className={`relative flex cursor-pointer items-center gap-1.5 rounded-t-lg px-3 py-2 text-[11px] font-semibold transition-colors duration-200 ${
              rightTab === 'studio'
                ? 'bg-[#ff6a00]/10 text-white shadow-[inset_0_-2px_0_#ff6a00]'
                : 'text-[#6b6975] hover:text-white'
            }`}
          >
            <MonitorPlay size={13} className={rightTab === 'studio' ? 'text-[#ff6a00]' : ''} />
            Studio
            {studioNew && (
              <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#ff6a00] shadow-[0_0_8px_rgba(255,106,0,.9)]" />
            )}
          </button>
        </div>

        {/* Contenu de l'onglet actif */}
        {rightTab === 'files' ? (
          <div className="panel-grid min-h-0 flex-1 overflow-y-auto p-2">
            {files.length === 0 ? (
              <p className="px-3 py-6 text-center text-[11px] leading-relaxed text-[#6b6975]">
                Le code écrit par LEXOS dans le chat apparaît ici automatiquement.
              </p>
            ) : (
              files.map((f, idx) => (
                <button
                  key={f.id}
                  onClick={() => openFilePanel(f)}
                  className="mb-1 flex w-full cursor-pointer items-center gap-2 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors duration-150 hover:border-[#ff6a00]/30 hover:bg-[#ff6a00]/10"
                >
                  <FileCode2 size={13} className="shrink-0 text-[#ff8534]" />
                  <span className="min-w-0 flex-1">
                    <TypeText text={f.name} speed={22} startDelay={idx * 90} className="block truncate font-mono text-[11px] text-[#e8e6ef]" />
                    <span className="block text-[9px] uppercase text-[#6b6975]">{f.lang} · {f.content.length} car.</span>
                  </span>
                </button>
              ))
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {studioDoc ? (
              <>
                <div className="flex items-center justify-between border-b border-[#1c1c24] px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6b6975]">
                    Aperçu live
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setPreviewKey((k) => k + 1)}
                      title="Relancer l'aperçu"
                      className="cursor-pointer rounded p-1 text-[#6b6975] transition-colors duration-150 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
                    >
                      <RefreshCw size={12} />
                    </button>
                    <button
                      onClick={openPreviewFullscreen}
                      title="Ouvrir en pleine fenêtre"
                      className="cursor-pointer rounded p-1 text-[#6b6975] transition-colors duration-150 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
                    >
                      <Maximize2 size={12} />
                    </button>
                  </div>
                </div>
                <iframe
                  key={previewKey}
                  sandbox="allow-scripts"
                  srcDoc={studioDoc}
                  title="Aperçu Studio"
                  className="min-h-0 w-full flex-1 bg-white"
                />
              </>
            ) : (
              <p className="px-4 py-8 text-center text-[11px] leading-relaxed text-[#6b6975]">
                Dès que LEXOS écrit du HTML (avec CSS / JS), l'aperçu s'affiche ici
                automatiquement à la fin de sa réponse.
              </p>
            )}
          </div>
        )}
      </aside>
      )}

      <FileViewer
        file={openFile}
        panelOpen={panelOpen}
        onClose={closeFilePanel}
        onDelete={onDeleteFile}
        githubToken={settings.githubToken}
        githubRepo={settings.githubRepo}
      />
    </div>
  )
}

/** Petite icône GitHub en SVG (lucide n'en fournit pas). */
function GithubIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  )
}
