// ─── LEXOS Engine ──────────────────────────────────────────────────────────────
// Client compatible API OpenAI (Ollama, LM Studio, llama.cpp, vLLM…)
// Tout reste 100 % local : l'application parle directement au serveur local.

import { adaptImages } from '@/lib/vision'

export interface EngineSettings {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  /** mémoire du modèle (tokens) : conversation + fichiers + réponse doivent y tenir */
  contextSize: number
  /** longueur max d'une réponse (tokens) */
  maxTokens: number
  /** token GitHub (optionnel) : dépôts privés + envoi de fichiers vers un dépôt */
  githubToken: string
  /** dépôt cible « owner/repo » pour l'envoi de fichiers */
  githubRepo: string
  /** clé Jina (optionnelle, jina.ai — gratuite) : recherche web */
  jinaKey: string
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | ContentPart[]
  /** outils demandés par l'assistant dans ce message */
  toolCalls?: ToolCall[]
  /** message « tool » : outil dont c'est le résultat */
  toolName?: string
}

/** Segment de contenu multimodal (texte ou image), format OpenAI. */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

/** Outil proposé au modèle (format commun à Ollama et OpenAI). */
export interface ToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

/** Outil que le modèle demande d'utiliser. */
export interface ToolCall {
  name: string
  arguments: Record<string, unknown>
}

export interface EngineInfo {
  ok: boolean
  models: string[]
  error?: string
}

export const DEFAULT_SETTINGS: EngineSettings = {
  baseUrl: 'http://localhost:11434/v1',
  apiKey: '',
  model: '',
  temperature: 0.7,
  contextSize: 16384,
  maxTokens: 8192,
  githubToken: '',
  githubRepo: '',
  jinaKey: '',
}

const SETTINGS_KEY = 'rea.settings'

export function loadSettings(): EngineSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<EngineSettings>) }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS }
}

export function saveSettings(s: EngineSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

function authHeaders(s: EngineSettings): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  if (s.apiKey) h['Authorization'] = `Bearer ${s.apiKey}`
  return h
}

function base(s: EngineSettings): string {
  return s.baseUrl.replace(/\/+$/, '')
}

/** Vérifie la connexion au moteur local et récupère la liste des modèles. */
export async function testConnection(s: EngineSettings): Promise<EngineInfo> {
  try {
    const res = await fetch(`${base(s)}/models`, { headers: authHeaders(s) })
    if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` }
    const data = (await res.json()) as { data?: Array<{ id?: string; name?: string }> }
    const models = (data.data ?? [])
      .map((m) => m.id ?? m.name)
      .filter((x): x is string => typeof x === 'string' && x.length > 0)
    return { ok: true, models }
  } catch (e) {
    return { ok: false, models: [], error: e instanceof Error ? e.message : String(e) }
  }
}

// ─── Modèles locaux détaillés ────────────────────────────────────────────────

export interface LocalModel {
  id: string
  /** taille sur disque en octets (si le moteur la fournit) */
  size?: number
  /** taille des paramètres, ex « 30.5B » (si fourni) */
  params?: string
}

export function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(1)} Go` : `${Math.round(bytes / 1024 ** 2)} Mo`
}

/**
 * Liste les modèles du moteur local avec, si possible, des détails supplémentaires
 * (taille, paramètres) récupérés via l'API native d'Ollama sur la même origine.
 */
export async function fetchLocalModels(s: EngineSettings): Promise<LocalModel[]> {
  const info = await testConnection(s)
  if (!info.ok) return []

  const details = new Map<string, { size?: number; params?: string }>()
  try {
    const origin = new URL(base(s)).origin
    const res = await fetch(`${origin}/api/tags`)
    if (res.ok) {
      const data = (await res.json()) as {
        models?: Array<{
          name?: string
          size?: number
          details?: { parameter_size?: string }
        }>
      }
      for (const m of data.models ?? []) {
        if (m.name) details.set(m.name, { size: m.size, params: m.details?.parameter_size })
      }
    }
  } catch {
    /* détails indisponibles (LM Studio, etc.) — on garde juste les ids */
  }

  return info.models.map((id) => ({ id, ...(details.get(id) ?? {}) }))
}

export interface StreamResult {
  text: string
  /** true si le modèle s'est arrêté parce qu'il n'avait plus de place (tokens) */
  truncated: boolean
  /** outils demandés par le modèle (vide si aucun) */
  toolCalls: ToolCall[]
}

export interface StreamOptions {
  signal?: AbortSignal
  onToken: (chunk: string) => void
  tools?: ToolDef[]
}

/** Arguments d'un appel d'outil : objet (Ollama) ou texte JSON (OpenAI). */
function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string') return (raw as Record<string, unknown> | undefined) ?? {}
  try {
    return (JSON.parse(raw) as Record<string, unknown> | null) ?? {}
  } catch {
    return {}
  }
}

/** Ollama tourne sur le port 11434 : on utilise alors son API native, qui permet de régler la mémoire (num_ctx). */
function isOllama(s: EngineSettings): boolean {
  try {
    return new URL(base(s)).port === '11434'
  } catch {
    return false
  }
}

/** Convertit les messages OpenAI (texte + images data URL) au format natif Ollama. */
function toOllamaMessages(messages: ChatMessage[]) {
  return messages.map((m) => {
    if (typeof m.content === 'string') {
      return {
        role: m.role,
        content: m.content,
        ...(m.toolCalls ? { tool_calls: m.toolCalls.map((t) => ({ function: t })) } : {}),
        ...(m.toolName ? { tool_name: m.toolName } : {}),
      }
    }
    const text = m.content
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
      .map((p) => p.text)
      .join('\n')
    const images = m.content
      .filter((p): p is { type: 'image_url'; image_url: { url: string } } => p.type === 'image_url')
      .map((p) => p.image_url.url.replace(/^data:[^,]*,/, ''))
    return images.length ? { role: m.role, content: text, images } : { role: m.role, content: text }
  })
}

/** Format OpenAI : chaque résultat d'outil doit porter le numéro de l'appel. */
function toOpenAiMessages(messages: ChatMessage[]) {
  let made = 0
  let answered = 0
  return messages.map((m) => {
    if (m.role === 'tool') return { role: 'tool', content: m.content, tool_call_id: `appel_${answered++}` }
    if (!m.toolCalls) return { role: m.role, content: m.content }
    return {
      role: m.role,
      content: m.content,
      tool_calls: m.toolCalls.map((t) => ({
        id: `appel_${made++}`,
        type: 'function',
        function: { name: t.name, arguments: JSON.stringify(t.arguments) },
      })),
    }
  })
}

async function streamOllamaNative(
  s: EngineSettings,
  messages: ChatMessage[],
  opts: StreamOptions
): Promise<StreamResult | null> {
  const origin = new URL(base(s)).origin
  const res = await fetch(`${origin}/api/chat`, {
    method: 'POST',
    headers: authHeaders(s),
    signal: opts.signal,
    body: JSON.stringify({
      model: s.model,
      messages: toOllamaMessages(messages),
      ...(opts.tools?.length ? { tools: opts.tools } : {}),
      stream: true,
      options: {
        temperature: s.temperature,
        num_ctx: s.contextSize || DEFAULT_SETTINGS.contextSize,
        num_predict: s.maxTokens || DEFAULT_SETTINGS.maxTokens,
      },
    }),
  })
  if (res.status === 404 && !(await res.clone().text()).includes('model')) return null // pas d'API native
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw new Error(`Moteur HTTP ${res.status}${text ? ` — ${text.slice(0, 200)}` : ''}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''
  let truncated = false
  let finished = false
  const toolCalls: ToolCall[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const json = JSON.parse(line) as {
          message?: { content?: string; tool_calls?: Array<{ function?: { name?: string; arguments?: unknown } }> }
          done?: boolean
          done_reason?: string
          error?: string
        }
        if (json.error) throw new Error(json.error)
        const chunk = json.message?.content ?? ''
        if (chunk) {
          full += chunk
          opts.onToken(chunk)
        }
        for (const t of json.message?.tool_calls ?? []) {
          if (t.function?.name) toolCalls.push({ name: t.function.name, arguments: parseToolArgs(t.function.arguments) })
        }
        if (json.done) finished = true
        if (json.done && json.done_reason === 'length') truncated = true
      } catch (e) {
        if (e instanceof Error && !(e instanceof SyntaxError)) throw e
      }
    }
  }
  // connexion coupée avant la fin (Ollama planté, mémoire vidéo pleine…) : on reprendra
  if (!finished) truncated = true
  return { text: full, truncated, toolCalls }
}

/**
 * Stream une conversation et appelle onToken par morceau.
 * Ollama : API native (mémoire num_ctx réglable). Autres moteurs : API OpenAI (SSE).
 */
export async function streamChat(
  s: EngineSettings,
  messages: ChatMessage[],
  opts: StreamOptions
): Promise<StreamResult> {
  if (isOllama(s)) {
    // image envoyée à un modèle qui ne voit pas : on lui donne une description au lieu d'une erreur
    const readable = await adaptImages(new URL(base(s)).origin, s.model, messages, opts.signal)
    const r = await streamOllamaNative(s, readable, opts)
    if (r) return r
  }

  const res = await fetch(`${base(s)}/chat/completions`, {
    method: 'POST',
    headers: authHeaders(s),
    signal: opts.signal,
    body: JSON.stringify({
      model: s.model,
      messages: toOpenAiMessages(messages),
      ...(opts.tools?.length ? { tools: opts.tools } : {}),
      temperature: s.temperature,
      max_tokens: s.maxTokens || DEFAULT_SETTINGS.maxTokens,
      stream: true,
    }),
  })
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw new Error(`Moteur HTTP ${res.status}${text ? ` — ${text.slice(0, 200)}` : ''}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''
  let truncated = false
  // OpenAI envoie les appels d'outils en morceaux, à recoller par numéro
  const partial = new Map<number, { name: string; args: string }>()

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (payload === '[DONE]') continue
      try {
        const json = JSON.parse(payload) as {
          choices?: Array<{
            delta?: { content?: string; tool_calls?: Array<{ index?: number; function?: { name?: string; arguments?: string } }> }; message?: { content?: string }; finish_reason?: string | null }>
        }
        const chunk = json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.message?.content ?? ''
        if (chunk) {
          full += chunk
          opts.onToken(chunk)
        }
        for (const t of json.choices?.[0]?.delta?.tool_calls ?? []) {
          const p = partial.get(t.index ?? 0) ?? { name: '', args: '' }
          p.name += t.function?.name ?? ''
          p.args += t.function?.arguments ?? ''
          partial.set(t.index ?? 0, p)
        }
        if (json.choices?.[0]?.finish_reason === 'length') truncated = true
      } catch {
        /* ligne SSE incomplète, ignorée */
      }
    }
  }
  const toolCalls = [...partial.values()].filter((p) => p.name).map((p) => ({ name: p.name, arguments: parseToolArgs(p.args) }))
  return { text: full, truncated, toolCalls }
}

// ─── Mode démo ───────────────────────────────────────────────────────────────
// Quand aucun moteur local ne répond, LEXOS simule un moteur pour que l'interface
// reste démontrable de bout en bout (bien signalé dans l'UI).

export function demoReply(prompt: string): string {
  const short = prompt.length > 80 ? prompt.slice(0, 80) + '…' : prompt
  return [
    `> **Mode démo** — aucun moteur local détecté (Ollaria/LM Studio introuvable). Voici la réponse simulée de LEXOS pour : « ${short} »`,
    '',
    'Voici une structure de réponse type, avec le code extrait dans le panneau **Fichiers** :',
    '',
    '```ts',
    `// rea-demo.ts`,
    `export function solve(input: string): string {`,
    `  // ${short}`,
    `  return input.trim().toUpperCase()`,
    `}`,
    '```',
    '',
    '### Étapes',
    '',
    '1. **Analyser** la demande et le contexte du projet',
    '2. **Proposer** un plan de code découpé en fichiers',
    '3. **Écrire** le code, testé et commenté',
    '',
    'Active un vrai moteur local dans **Paramètres** pour obtenir des réponses réelles.',
  ].join('\n')
}

export function demoStudioHtml(prompt: string): string {
  const safe = prompt.replace(/[<>&"]/g, '').slice(0, 60) || 'Application générée'
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>${safe}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; font-family:'Segoe UI',system-ui,sans-serif; }
  body { min-height:100vh; background:#0a0a0c; color:#f4f2ee; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:24px; padding:40px; }
  h1 { font-size:clamp(28px,5vw,52px); font-weight:700; text-align:center; }
  h1 span { color:#ff6a00; text-shadow:0 0 24px rgba(255,106,0,.6); }
  p { color:#9c9aa6; text-align:center; max-width:60ch; line-height:1.6; }
  button { background:#ff6a00; color:#fff; border:none; padding:14px 32px; border-radius:10px; font-size:16px; font-weight:600; cursor:pointer; box-shadow:0 0 16px rgba(255,106,0,.5); transition:transform .2s ease, box-shadow .2s ease; }
  button:hover { transform:translateY(-2px); box-shadow:0 0 28px rgba(255,106,0,.8); }
  #count { font-family:monospace; font-size:14px; color:#ff6a00; }
</style>
</head>
<body>
  <h1>${safe} <span>· LEXOS Studio</span></h1>
  <p>Page générée en mode démo par LEXOS Studio. Connecte Ollama ou LM Studio dans les paramètres pour des générations réelles.</p>
  <button id="b">Clique ici</button>
  <div id="count">0 clic</div>
<script>
  let n = 0;
  document.getElementById('b').addEventListener('click', () => {
    n++;
    document.getElementById('count').textContent = n + ' clic' + (n > 1 ? 's' : '');
  });
</script>
</body>
</html>`
}

// ─── Reprise d'une réponse interrompue ──────────────────────────────────────

/** true si le moteur est Ollama (API native : il sait continuer un message commencé). */
export function engineIsOllama(s: EngineSettings): boolean {
  return isOllama(s)
}

/**
 * Colle la suite (`cont`) au texte déjà écrit (`existing`) sans doublon.
 * Les petits modèles recommencent souvent au début du fichier ou répètent les
 * dernières lignes : on repère où la suite rejoint le texte existant et on
 * reprend à partir de là.
 * Renvoie null tant qu'on n'a pas assez de texte pour décider.
 */
export function mergeContinuation(existing: string, cont: string, done: boolean): string | null {
  const KEY = 80
  if (!done && cont.length < KEY) return null
  if (!cont) return existing

  // 1. le modèle a recommencé plus haut (ex. au début du fichier), parfois après
  //    une petite phrase (« Voici la suite : ») : on cherche, à chaque début de
  //    ligne des premiers caractères, un morceau déjà écrit, et on aligne dessus.
  const starts = [0]
  for (let i = 0; i < Math.min(cont.length, 300); i++) if (cont[i] === '\n') starts.push(i + 1)
  for (const i of starts) {
    const key = cont.slice(i, i + KEY)
    if (key.trim().length < 20 || (key.length < KEY && !done)) continue
    // le même morceau peut exister plusieurs fois (CSS, code répétitif) : on garde
    // seulement un endroit où la suite recopie vraiment tout le reste du texte
    for (let p = existing.indexOf(key); p !== -1; p = existing.indexOf(key, p + 1)) {
      const rest = existing.slice(p)
      const tail = cont.slice(i)
      let common = 0
      while (common < rest.length && common < tail.length && rest[common] === tail[common]) common++
      if (common === rest.length || common >= 300) return existing.slice(0, p) + tail
    }
  }

  // 2. petit chevauchement : la fin du texte existant est répétée au début de la suite
  const max = Math.min(existing.length, cont.length, 400)
  for (let n = max; n >= 8; n--) {
    if (existing.endsWith(cont.slice(0, n))) return existing + cont.slice(n)
  }
  return existing + cont
}

/** Réponse visiblement pas finie : un bloc de code ouvert (```) jamais refermé. */
export function looksUnfinished(text: string): boolean {
  const fences = text.match(/^\s*```/gm)?.length ?? 0
  return fences % 2 === 1
}
