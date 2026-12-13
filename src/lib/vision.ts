// ─── Des yeux pour les modèles qui ne voient pas ─────────────────────────────
// Ollama répond par une erreur si on envoie une image à un modèle de texte. Ici, un
// modèle de vision installé à côté décrit l'image, et le modèle choisi reçoit le texte.
import type { ChatMessage } from '@/lib/engine'

const capabilities = new Map<string, Promise<string[]>>()

function capabilitiesOf(origin: string, model: string): Promise<string[]> {
  const key = `${origin} ${model}`
  let known = capabilities.get(key)
  if (!known) {
    known = fetch(`${origin}/api/show`, { method: 'POST', body: JSON.stringify({ model }) })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return ((await r.json()) as { capabilities?: string[] }).capabilities ?? []
      })
      .catch(() => {
        capabilities.delete(key) // on redemandera la prochaine fois
        return []
      })
    capabilities.set(key, known)
  }
  return known
}

/** Plus petit modèle installé qui voit les images. */
async function findEyes(origin: string): Promise<string | null> {
  const res = await fetch(`${origin}/api/tags`)
  if (!res.ok) return null
  const { models = [] } = (await res.json()) as { models?: Array<{ name: string; size?: number }> }
  for (const m of models.sort((a, b) => (a.size ?? 0) - (b.size ?? 0))) {
    if ((await capabilitiesOf(origin, m.name)).includes('vision')) return m.name
  }
  return null
}

/** image → description, pour ne pas la regarder deux fois */
const seen = new Map<string, string>()

async function describe(origin: string, eyes: string, image: string, signal?: AbortSignal): Promise<string> {
  const known = seen.get(image)
  if (known) return known
  const res = await fetch(`${origin}/api/chat`, {
    method: 'POST',
    signal,
    body: JSON.stringify({
      model: eyes,
      stream: false,
      keep_alive: 0, // laisse la place au modèle du chat
      options: { temperature: 0.2, num_ctx: 8192, num_predict: 700 },
      messages: [
        {
          role: 'user',
          content:
            "Décris cette image en français, précisément : sujet principal, apparence, couleurs, vêtements, pose, décor, style, cadrage. Recopie tout texte visible. N'invente rien.",
          images: [image.replace(/^data:[^,]*,/, '')],
        },
      ],
    }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const text = ((await res.json()) as { message?: { content?: string } }).message?.content?.trim() ?? ''
  if (!text) throw new Error('description vide')
  seen.set(image, text)
  return text
}

/** Remplace les images par leur description si le modèle choisi ne voit pas. */
export async function adaptImages(origin: string, model: string, messages: ChatMessage[], signal?: AbortSignal): Promise<ChatMessage[]> {
  const hasImage = (m: ChatMessage) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url')
  const last = messages.map(hasImage).lastIndexOf(true)
  if (last === -1) return messages
  if ((await capabilitiesOf(origin, model)).includes('vision')) return messages

  const eyes = await findEyes(origin).catch(() => null)
  const out: ChatMessage[] = []
  for (const [i, m] of messages.entries()) {
    if (!Array.isArray(m.content) || !hasImage(m)) {
      out.push(m)
      continue
    }
    const parts: string[] = []
    for (const p of m.content) {
      if (p.type === 'text') {
        parts.push(p.text)
        continue
      }
      let text = seen.get(p.image_url.url)
      // seules les images du dernier message illustré sont regardées ; les plus vieilles, si c'est déjà fait
      if (!text && eyes && i === last) {
        try {
          text = await describe(origin, eyes, p.image_url.url, signal)
        } catch (e) {
          if (signal?.aborted) throw e
        }
      }
      parts.push(
        text
          ? `<image_jointe>\nVoici ce que montre l'image jointe par l'utilisateur :\n${text}\n</image_jointe>`
          : "<image_jointe>\nL'utilisateur a joint une image que tu ne peux pas voir. Ne devine pas son contenu. Tes outils d'image, si tu en as, peuvent quand même s'en servir.\n</image_jointe>"
      )
    }
    out.push({ ...m, content: parts.join('\n\n') })
  }
  return out
}
