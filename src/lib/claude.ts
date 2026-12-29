// ─── Claude (API Anthropic) ──────────────────────────────────────────────────
// Moteur de la version téléphone : le chat parle directement à Claude, avec la
// recherche web et l'accès à GitHub (lecture libre, écriture avec confirmation).

import type { ChatMessage, EngineSettings, StreamResult } from '@/lib/engine'
import { GITHUB_TOOLS, githubToolLabel, runGithubTool } from '@/lib/githubTools'

export const CLAUDE_URL = 'https://api.anthropic.com/v1'
export const CLAUDE_DEFAULT_MODEL = 'claude-sonnet-5-6'

/** Modèles proposés, dans l'ordre d'affichage. */
export const CLAUDE_MODELS: Array<{ id: string; label: string }> = [
  { id: 'claude-sonnet-5-6', label: 'équilibré — recommandé' },
  { id: 'claude-haiku-5-5', label: 'rapide, le moins cher' },
  { id: 'claude-opus-5-6', label: 'plus fort, plus cher' },
  { id: 'claude-fable-5-2', label: 'le plus fort, le plus cher' },
]

/** Place pour la réflexion + la réponse (on paie seulement ce qui est écrit). */
const MAX_TOKENS = 32000
/** Garde-fou : nombre d'allers-retours d'outils pour un seul message. */
const MAX_ROUNDS = 25

export function isClaude(s: EngineSettings): boolean {
  try {
    return new URL(s.baseUrl).hostname === 'api.anthropic.com'
  } catch {
    return false
  }
}

/** Enlève les espaces et caractères invisibles collés avec la clé. */
export function cleanKey(key: string): string {
  return key.replace(/[^\x21-\x7e]/g, '')
}

export function claudeHeaders(s: EngineSettings): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': cleanKey(s.apiKey),
    'anthropic-version': '2023-06-01',
    // l'app appelle l'API sans serveur entre les deux : la clé reste sur le téléphone
    'anthropic-dangerous-direct-browser-access': 'true',
  }
}

/** Traduit une erreur de l'API en français simple. */
export function claudeError(status: number, body: string): string {
  let msg = body.slice(0, 300)
  try {
    msg = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? msg
  } catch {
    /* pas du JSON */
  }
  if (/credit balance/i.test(msg)) return "il n'y a plus de crédits sur ton compte API — ajoutes-en sur platform.claude.com (Billing)."
  if (status === 401) return 'clé Claude refusée — vérifie-la dans Paramètres.'
  if (status === 403) return `cette clé n'a pas la permission : ${msg}`
  if (status === 429) return 'limite atteinte pour le moment — attends une minute et réessaie.'
  if (status === 529 || status >= 500) return 'Claude est surchargé en ce moment — réessaie dans un instant.'
  return `Claude a répondu HTTP ${status} : ${msg}`
}

// ─── Format des messages ─────────────────────────────────────────────────────

type Block = Record<string, unknown> & { type: string }
interface ClaudeMessage {
  role: 'user' | 'assistant'
  content: Block[]
}

const ERROR_LINE = /^> ⚠️ \*\*Erreur du moteur\*\*.*$/gm

/** Convertit la conversation (format OpenAI) au format de Claude. */
export function toClaudeMessages(messages: ChatMessage[]): { system: string; messages: ClaudeMessage[] } {
  const system: string[] = []
  const out: ClaudeMessage[] = []
  for (const m of messages) {
    const parts = typeof m.content === 'string' ? [{ type: 'text' as const, text: m.content }] : m.content
    if (m.role === 'system') {
      for (const p of parts) if (p.type === 'text') system.push(p.text)
      continue
    }
    const content: Block[] = []
    for (const p of parts) {
      if (p.type === 'text') {
        const text = m.role === 'assistant' ? p.text.replace(ERROR_LINE, '').trim() : p.text
        if (text.trim()) content.push({ type: 'text', text })
      } else {
        const d = p.image_url.url.match(/^data:([^;,]+);base64,(.*)$/s)
        content.push({
          type: 'image',
          source: d ? { type: 'base64', media_type: d[1], data: d[2] } : { type: 'url', url: p.image_url.url },
        })
      }
    }
    // l'API refuse les messages vides, et la conversation doit commencer par l'utilisateur
    if (content.length === 0 || (out.length === 0 && m.role === 'assistant')) continue
    const last = out[out.length - 1]
    if (last?.role === m.role) last.content.push(...content)
    else out.push({ role: m.role, content })
  }
  return { system: system.join('\n\n'), messages: out }
}

/** Met la conversation en cache : les tours suivants coûtent beaucoup moins cher. */
function withCache(messages: ClaudeMessage[]): ClaudeMessage[] {
  const last = messages[messages.length - 1]
  if (last?.role !== 'user') return messages
  const content = last.content.map((b, i) =>
    i === last.content.length - 1 ? { ...b, cache_control: { type: 'ephemeral' } } : b
  )
  return [...messages.slice(0, -1), { ...last, content }]
}

function systemPrompt(base: string, s: EngineSettings): string {
  const today = new Date().toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return [
    base,
    "Ton moteur est Claude, d'Anthropic. Tu es aussi un très bon programmeur : quand on te demande du code, donne-le complet, dans des blocs de code.",
    "Tu es affiché sur un petit écran de téléphone : va droit au but et n'utilise pas de tableaux.",
    s.githubToken.trim()
      ? `Tu es branché au compte GitHub de l'utilisateur avec les outils github_*. Lis un fichier avant de le modifier. ${s.githubRepo.trim() ? `Son dépôt par défaut est ${s.githubRepo.trim()}. ` : ''}Chaque envoi affiche une confirmation sur son téléphone : s'il refuse, n'insiste pas.`
      : "GitHub n'est pas branché : si l'utilisateur en a besoin, dis-lui d'ajouter son token GitHub dans Paramètres.",
    `Nous sommes le ${today}.`,
  ].join('\n\n')
}

// ─── Lecture du flux ─────────────────────────────────────────────────────────

interface Round {
  content: Block[]
  /** null : la connexion a coupé avant la fin */
  stop: string | null
}

interface StreamEvent {
  type: string
  index?: number
  content_block?: Block
  delta?: Record<string, unknown> & { type?: string; stop_reason?: string }
  error?: { message?: string }
}

async function readRound(res: Response, onText: (t: string) => void): Promise<Round> {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  const blocks: Block[] = []
  const json: Record<number, string> = {}
  let buffer = ''
  let stop: string | null = null
  let finished = false

  const handle = (ev: StreamEvent) => {
    const i = ev.index ?? 0
    if (ev.type === 'content_block_start' && ev.content_block) {
      blocks[i] = { ...ev.content_block }
      json[i] = ''
    } else if (ev.type === 'content_block_delta' && ev.delta && blocks[i]) {
      const b = blocks[i]
      const d = ev.delta
      if (d.type === 'text_delta') {
        b.text = String(b.text ?? '') + String(d.text)
        onText(String(d.text))
      } else if (d.type === 'input_json_delta') json[i] += String(d.partial_json ?? '')
      else if (d.type === 'thinking_delta') b.thinking = String(b.thinking ?? '') + String(d.thinking)
      else if (d.type === 'signature_delta') b.signature = String(b.signature ?? '') + String(d.signature)
      else if (d.type === 'citations_delta') b.citations = [...((b.citations as unknown[] | null) ?? []), d.citation]
    } else if (ev.type === 'content_block_stop' && json[i]) {
      blocks[i].input = JSON.parse(json[i])
    } else if (ev.type === 'message_delta' && ev.delta?.stop_reason) {
      stop = ev.delta.stop_reason
    } else if (ev.type === 'message_stop') {
      finished = true
    } else if (ev.type === 'error') {
      throw new Error(ev.error?.message ?? 'erreur pendant la réponse')
    }
  }

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (line.startsWith('data:')) handle(JSON.parse(line.slice(5)) as StreamEvent)
    }
  }
  return { content: blocks.filter(Boolean), stop: finished ? stop : null }
}

/** Envoie la conversation à Claude et exécute les outils qu'il demande. */
export async function streamClaude(
  s: EngineSettings,
  chat: ChatMessage[],
  opts: { signal?: AbortSignal; onToken: (chunk: string) => void }
): Promise<StreamResult> {
  if (!cleanKey(s.apiKey)) throw new Error('ajoute ta clé Claude dans Paramètres.')
  const conv = toClaudeMessages(chat)
  const messages = conv.messages
  const system = systemPrompt(conv.system, s)
  const tools: Block[] = []
  if (s.webSearch) {
    tools.push({
      type: 'web_search_20260318',
      name: 'web_search',
      max_uses: 5,
      allowed_callers: ['direct'],
      user_location: { type: 'approximate', country: 'CA', region: 'Quebec', timezone: 'America/Toronto' },
    })
  }
  if (s.githubToken.trim()) tools.push(...(GITHUB_TOOLS as unknown as Block[]))

  let full = ''
  const emit = (t: string) => {
    full += t
    opts.onToken(t)
  }
  /** Ligne d'information (outil utilisé), séparée du texte de Claude. */
  const note = (t: string) => emit(`${full && !full.endsWith('\n') ? '\n\n' : ''}> ${t}\n\n`)

  const sources = new Map<string, string>()

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let res: Response
    try {
      res = await fetch(`${CLAUDE_URL}/messages`, {
        method: 'POST',
        headers: claudeHeaders(s),
        signal: opts.signal,
        body: JSON.stringify({
          model: s.model || CLAUDE_DEFAULT_MODEL,
          max_tokens: MAX_TOKENS,
          stream: true,
          system,
          messages: withCache(messages),
          ...(tools.length ? { tools } : {}),
        }),
      })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e
      throw new Error('pas de connexion Internet — Claude a besoin du réseau.')
    }
    if (!res.ok || !res.body) throw new Error(claudeError(res.status, await res.text().catch(() => '')))

    const r = await readRound(res, emit)
    for (const b of r.content) {
      for (const c of (b.citations as Array<{ url?: string; title?: string }> | null | undefined) ?? []) {
        if (c.url && !sources.has(c.url)) sources.set(c.url, c.title || c.url)
      }
    }

    if (r.stop === null || r.stop === 'max_tokens') return { text: full, truncated: true }

    if (r.stop === 'pause_turn') {
      messages.push({ role: 'assistant', content: r.content })
      continue
    }

    if (r.stop === 'tool_use') {
      messages.push({ role: 'assistant', content: r.content })
      const results: Block[] = []
      for (const b of r.content.filter((x) => x.type === 'tool_use')) {
        opts.signal?.throwIfAborted()
        const name = String(b.name)
        const input = (b.input ?? {}) as Record<string, unknown>
        note(githubToolLabel(name, input))
        try {
          results.push({ type: 'tool_result', tool_use_id: b.id, content: await runGithubTool(name, input, s.githubToken, opts.signal) })
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') throw e
          const msg = e instanceof Error ? e.message : String(e)
          note(`❌ ${msg}`)
          results.push({ type: 'tool_result', tool_use_id: b.id, content: msg, is_error: true })
        }
      }
      messages.push({ role: 'user', content: results })
      continue
    }

    if (r.stop === 'refusal') note('⚠️ Claude a refusé de répondre à cette demande.')
    if (r.stop === 'model_context_window_exceeded') note('⚠️ Conversation trop longue : commence une nouvelle session.')
    if (sources.size > 0) {
      const list = [...sources].slice(0, 8).map(([url, title]) => `- [${title.replace(/[[\]]/g, '')}](${url})`)
      emit(`\n\n**Sources**\n${list.join('\n')}`)
    }
    return { text: full, truncated: false }
  }
  note("⏸ J'ai fait beaucoup d'étapes. Écris « continue » pour que je poursuive.")
  return { text: full, truncated: false }
}
