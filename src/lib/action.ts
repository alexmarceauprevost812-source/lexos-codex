// ─── 3-2-1 Action : images, vidéos et voix, calculées sur cet ordinateur ─────
// L'app parle au pont (pont-action.ts) ; le pont parle à 3-2-1-action.
import type { EngineSettings, ToolCall, ToolDef } from '@/lib/engine'

export interface ActionMedia {
  /** chemin sur le disque */
  chemin: string
  nom: string
  type: string
  /** adresse affichable dans la page */
  url: string
}

export type ActionKind = 'creer_image' | 'retoucher_image' | 'animer_image' | 'faire_parler'
export type ActionFormat = 'carre' | 'vertical' | 'horizontal'

export interface ActionRequest {
  kind: ActionKind
  /** description, ou phrase à dire pour faire_parler */
  prompt: string
  format?: ActionFormat
  duree?: number
  /** image de départ (retoucher, animer) */
  image?: string
}

const DESSIN = 'Description complète : sujet, décor, style, lumière. En anglais de préférence.'
const FORMAT = { type: 'string', enum: ['carre', 'vertical', 'horizontal'] }

/** Outils montrés au modèle local. Courts exprès : les petits modèles s'y perdent vite. */
export const ACTION_TOOLS: ToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'creer_image',
      description: "Crée une image. Seulement si l'utilisateur demande une image, un dessin ou un logo.",
      parameters: { type: 'object', properties: { prompt: { type: 'string', description: DESSIN }, format: FORMAT }, required: ['prompt'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'retoucher_image',
      description: "Modifie la dernière image de la conversation (couleur, accessoire, ambiance).",
      parameters: { type: 'object', properties: { prompt: { type: 'string', description: "En anglais : d'abord le changement demandé, puis TOUS les détails à garder de l'image (personnage, couleurs, vêtements, pose, décor, style). Un détail oublié disparaît." } }, required: ['prompt'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'animer_image',
      description: "Fait une vidéo à partir de la dernière image de la conversation. Sans image, appelle d'abord creer_image.",
      parameters: {
        type: 'object',
        properties: { prompt: { type: 'string', description: 'Le mouvement et les actions. En anglais de préférence.' }, duree: { type: 'integer', description: 'Secondes, de 3 à 15. 5 par défaut.' } },
        required: ['prompt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'faire_parler',
      description: 'Lit une phrase à voix haute en français (fichier audio).',
      parameters: { type: 'object', properties: { texte: { type: 'string', description: 'La phrase à dire.' } }, required: ['texte'] },
    },
  },
]

/** Appel du modèle → demande propre (null si l'outil est inconnu ou vide). */
export function requestFromToolCall(call: ToolCall): ActionRequest | null {
  const a = call.arguments
  if (!ACTION_TOOLS.some((t) => t.function.name === call.name)) return null
  const prompt = String(a.prompt ?? a.texte ?? '').trim()
  if (!prompt) return null
  const format = FORMAT.enum.includes(String(a.format)) ? (a.format as ActionFormat) : undefined
  const duree = Number(a.duree)
  return { kind: call.name as ActionKind, prompt, format, duree: Number.isFinite(duree) ? duree : undefined }
}

export async function post<T>(route: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/action321/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Lexos-Action': '1' },
    body: JSON.stringify(body),
    signal,
  })
  const data = (await res.json().catch(() => null)) as (T & { erreur?: string }) | null
  if (!res.ok || !data) throw new Error(data?.erreur ?? `3-2-1 Action ne répond pas (HTTP ${res.status})`)
  return data
}

/** 3-2-1 Action est-il installé et joignable ? */
export async function actionAvailable(): Promise<boolean> {
  try {
    return (await post<{ installe: boolean }>('etat', {})).installe
  } catch {
    return false
  }
}

/** Envoie une image jointe au chat et renvoie son chemin sur le disque. */
export async function uploadImage(dataUrl: string): Promise<string> {
  return (await post<{ chemin: string }>('image', { data: dataUrl })).chemin
}

interface CallResult {
  texte: string
  medias: ActionMedia[]
}

async function callTool(outil: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<CallResult> {
  const { id } = await post<{ id: string }>('appel', { outil, arguments: args }, signal)
  return waitJob(id, signal)
}

/** Attend la fin d'un travail confié au pont. */
export async function waitJob(id: string, signal?: AbortSignal): Promise<CallResult> {
  for (;;) {
    const r = await post<{ fini: boolean; ok?: boolean; texte?: string; medias?: ActionMedia[] }>('suite', { id }, signal)
    if (!r.fini) continue
    if (!r.ok) throw new Error(r.texte || "L'outil a répondu par une erreur.")
    return { texte: r.texte ?? '', medias: r.medias ?? [] }
  }
}

/**
 * Libère la carte graphique : sur 8 Go, le modèle du chat et celui des images ne tiennent
 * pas ensemble. Ollama le recharge tout seul au message suivant.
 */
async function freeEngine(s: EngineSettings): Promise<void> {
  try {
    const url = new URL(s.baseUrl)
    if (url.port !== '11434' || !s.model) return
    await fetch(`${url.origin}/api/generate`, { method: 'POST', body: JSON.stringify({ model: s.model, keep_alive: 0 }) })
  } catch {
    /* pas grave : ce sera juste plus lent */
  }
}

/** Format vidéo le plus proche de l'image de départ. */
function formatOf(src: string): Promise<ActionFormat> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const r = img.width / img.height
      resolve(r > 1.2 ? 'horizontal' : r < 0.83 ? 'vertical' : 'carre')
    }
    img.onerror = () => resolve('carre')
    img.src = src
  })
}

function mediaUrl(chemin: string): string {
  const rel = chemin.split(/[\\/]3-2-1-action[\\/]/).pop() ?? ''
  return `/action321/media?f=${encodeURIComponent(rel)}`
}

/** À 0.75 (défaut de 3-2-1 Action), un objet demandé, comme un chapeau, n'apparaît presque pas ; à 0.9, le personnage change trop. */
const FORCE_RETOUCHE = 0.84

/** Lance une création et attend le résultat. `onProgress` reçoit une courte phrase. */
export async function runAction(
  req: ActionRequest,
  settings: EngineSettings,
  opts: { signal?: AbortSignal; onProgress: (text: string) => void }
): Promise<ActionMedia[]> {
  const { signal, onProgress } = opts
  if (req.kind === 'faire_parler') {
    onProgress('🎙️ Je prépare la voix…')
    return (await callTool('faire_parler', { texte: req.prompt }, signal)).medias
  }
  if (req.kind !== 'creer_image' && !req.image) {
    throw new Error("il me faut une image de départ : joins-en une, ou demande-moi d'abord d'en créer une.")
  }
  await freeEngine(settings)

  if (req.kind === 'creer_image') {
    onProgress('🎨 Je crée ton image… (la première fois, compte quelques minutes)')
    return (await callTool('creer_image', { prompt: req.prompt, format: req.format ?? 'carre' }, signal)).medias
  }
  if (req.kind === 'retoucher_image') {
    onProgress("🖌️ Je retouche l'image…")
    return (await callTool('retoucher_image', { prompt: req.prompt, image_path: req.image, force: FORCE_RETOUCHE }, signal)).medias
  }

  onProgress('🎬 Je lance la vidéo… (quelques minutes)')
  const duree = Math.min(15, Math.max(3, Math.round(req.duree ?? 5)))
  const format = req.format ?? (await formatOf(mediaUrl(req.image!)))
  // Le lancement n'est pas interruptible : sans le numéro, impossible d'arrêter le calcul ensuite.
  const start = await callTool('lancer_animation', { image_path: req.image, prompt: req.prompt, duree, format })
  const numero = (JSON.parse(start.texte) as { numero?: string }).numero
  if (!numero) throw new Error("la vidéo n'a pas reçu de numéro de suivi.")
  const t0 = Date.now()
  try {
    for (;;) {
      signal?.throwIfAborted()
      const r = await callTool('recuperer_video', { numero, attente_secondes: 15 }, signal)
      if (r.medias.length) return r.medias
      const s = Math.round((Date.now() - t0) / 1000)
      onProgress(`🎬 Vidéo en cours… ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`)
    }
  } catch (e) {
    // ■ ou pause : on arrête aussi le calcul, pour libérer la carte graphique
    if (signal?.aborted) void callTool('arreter_calcul', { numero }).catch(() => undefined)
    throw e
  }
}
