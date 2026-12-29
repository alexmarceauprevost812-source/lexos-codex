// ─── Outils Internet & GitHub ────────────────────────────────────────────────
// Donne au modèle local des yeux sur le web : recherche, lecture de pages,
// import de code GitHub. Passerelles keyless : Jina AI (r.jina.ai / s.jina.ai),
// API publique GitHub (CORS ouverte pour les ressources publiques).

const JINA_READ = 'https://r.jina.ai/'
const JINA_SEARCH = 'https://s.jina.ai/'
const MAX_CONTEXT = 15000 // caractères injectés dans le contexte du modèle

async function getText(url: string, timeoutMs = 25000, key?: string): Promise<string> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const headers: Record<string, string> = {}
    if (key) headers['Authorization'] = `Bearer ${key}`
    const res = await fetch(url, { signal: ctrl.signal, headers })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.text()
  } finally {
    clearTimeout(t)
  }
}

function clip(text: string): string {
  return text.length > MAX_CONTEXT ? text.slice(0, MAX_CONTEXT) + '\n… [tronqué]' : text
}

/** Recherche web (Jina). Nécessite une clé API Jina (gratuite, jina.ai). */
export async function searchWeb(query: string, key?: string): Promise<string> {
  if (!key) {
    throw new Error('Recherche web : ajoute ta clé Jina gratuite dans Paramètres → Internet (jina.ai). La lecture de pages, elle, fonctionne sans clé.')
  }
  return clip(await getText(`${JINA_SEARCH}${encodeURIComponent(query)}`, 25000, key))
}

/** Lit une page web et renvoie son contenu en texte propre (Jina, sans clé). */
export async function fetchPage(url: string, key?: string): Promise<string> {
  const target = /^https?:\/\//i.test(url) ? url : `https://${url}`
  return clip(await getText(`${JINA_READ}${target}`, 30000, key))
}

// ─── GitHub ──────────────────────────────────────────────────────────────────

export interface GithubResult {
  name: string
  content: string
}

export function ghHeaders(token?: string): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/vnd.github+json' }
  // enlève espaces, retours de ligne et caractères invisibles collés avec le token
  const clean = token?.replace(/[\s\u200B-\u200D\uFEFF\u00A0"'`]/g, '')
  if (clean) h['Authorization'] = `Bearer ${clean}`
  return h
}

/** Extrait owner/repo/(blob|tree)/branch/chemin d'une URL GitHub. */
export function parseGithubUrl(url: string): {
  owner: string
  repo: string
  kind: 'repo' | 'blob' | 'tree'
  ref?: string
  path?: string
} | null {
  const m = url.match(/github\.com\/([^/]+)\/([^/]+?)(?:\/(?:blob|tree)\/([^/]+)(?:\/(.+?))?)?(?:[/?#].*)?$/)
  if (!m) return null
  const kind = url.includes('/blob/') ? 'blob' : url.includes('/tree/') ? 'tree' : 'repo'
  return { owner: m[1], repo: m[2], kind, ref: m[3], path: m[4] }
}

/** Récupère le contenu d'une URL GitHub (fichier, dossier ou dépôt). */
export async function fetchGithub(url: string, token?: string): Promise<GithubResult> {
  const parsed = parseGithubUrl(url)
  if (!parsed) throw new Error('URL GitHub non reconnue (attendu : github.com/owner/repo/…)')

  const root = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`

  if (parsed.kind === 'blob' && parsed.ref && parsed.path) {
    const res = await fetch(
      `${root}/contents/${parsed.path}?ref=${encodeURIComponent(parsed.ref)}`,
      { headers: { ...ghHeaders(token), Accept: 'application/vnd.github.raw' } }
    )
    if (!res.ok) throw new Error(`GitHub a répondu HTTP ${res.status}`)
    return { name: parsed.path.split('/').pop() ?? 'fichier', content: clip(await res.text()) }
  }

  if (parsed.kind === 'tree' && parsed.ref) {
    const res = await fetch(`${root}/contents/${parsed.path ?? ''}?ref=${encodeURIComponent(parsed.ref)}`, {
      headers: ghHeaders(token),
    })
    if (!res.ok) throw new Error(`GitHub a répondu HTTP ${res.status}`)
    const items = (await res.json()) as Array<{ type: string; path: string; size?: number }>
    const listing = items.map((i) => `${i.type === 'dir' ? '📁' : '📄'} ${i.path}${i.size ? ` (${Math.round(i.size / 1024)} Ko)` : ''}`).join('\n')
    return { name: `${parsed.repo}/${parsed.path ?? ''}`, content: clip(`Contenu de ${parsed.owner}/${parsed.repo}/${parsed.path ?? ''} :\n\n${listing}`) }
  }

  // Dépôt racine : README + arborescence
  const parts: string[] = []
  try {
    const readme = await fetch(`${root}/readme`, {
      headers: { ...ghHeaders(token), Accept: 'application/vnd.github.raw' },
    })
    if (readme.ok) parts.push(`# README\n\n${clip(await readme.text())}`)
  } catch {
    /* pas de README */
  }
  const tree = await fetch(`${root}/git/trees/HEAD?recursive=1`, { headers: ghHeaders(token) })
  if (tree.ok) {
    const data = (await tree.json()) as { tree?: Array<{ path: string; type: string }> }
    const files = (data.tree ?? []).filter((t) => t.type === 'blob').map((t) => t.path)
    parts.push(`Arborescence (${files.length} fichiers) :\n\n${files.slice(0, 300).join('\n')}`)
  }
  if (parts.length === 0) throw new Error('Dépôt inaccessible (privé ? token GitHub requis dans Paramètres)')
  return { name: `${parsed.owner}/${parsed.repo}`, content: parts.join('\n\n') }
}

/** Envoie un fichier dans un dépôt GitHub (crée ou met à jour). */
export async function pushToGithub(
  repo: string,
  path: string,
  content: string,
  token: string,
  message = 'Mise à jour depuis LEXOS CODEX',
  branch?: string
): Promise<string> {
  // accepte « owner/repo », « https://github.com/owner/repo », « …/repo.git »
  const clean = repo
    .trim()
    .replace(/\s+/g, '')
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
  const [owner, name] = clean.split('/')
  if (!owner || !name || /[/\s]/.test(name)) {
    throw new Error(`Dépôt invalide « ${repo} » — format attendu : owner/repo (ex : alexmarceauprevost812-source/lexos-codex)`)
  }
  const api = `https://api.github.com/repos/${owner}/${name}/contents/${path.split('/').map(encodeURIComponent).join('/')}`

  let sha: string | undefined
  const existing = await fetch(branch ? `${api}?ref=${encodeURIComponent(branch)}` : api, {
    headers: ghHeaders(token),
    cache: 'no-store',
  })
  if (existing.ok) {
    const data = (await existing.json()) as { sha?: string }
    sha = data.sha
  } else if (existing.status !== 404) {
    const body = await existing.json().catch(() => null)
    throw new Error(`GitHub a répondu HTTP ${existing.status}${body?.message ? ` : ${body.message}` : ''}`)
  }

  const res = await fetch(api, {
    method: 'PUT',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      content: btoa(unescape(encodeURIComponent(content))),
      ...(sha ? { sha } : {}),
      ...(branch ? { branch } : {}),
    }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const msg = body?.message ?? ''
    if (res.status === 404) {
      throw new Error(`Dépôt « ${owner}/${name} » introuvable — vérifie le nom dans Paramètres → GitHub`)
    }
    if (res.status === 401 || res.status === 403) {
      const hint = /not accessible|personal access token/i.test(msg)
        ? ' — ton token peut lire mais pas écrire : sur github.com → Settings → Developer settings → Fine-grained tokens, passe « Contents » sur « Read and write » (ou utilise gh auth token)'
        : ' — régénère le token dans Paramètres'
      throw new Error(`Token refusé par GitHub (HTTP ${res.status})${msg ? ` : ${msg}` : ''}${hint}`)
    }
    throw new Error(`Envoi échoué (HTTP ${res.status})${msg ? ` : ${msg}` : ''}`)
  }
  const data = (await res.json()) as { content?: { html_url?: string } }
  return data.content?.html_url ?? `https://github.com/${owner}/${name}/blob/main/${path}`
}

/** Liste les dépôts du compte (pour le sélecteur dans Paramètres). */
export async function listGithubRepos(token: string): Promise<string[]> {
  const res = await fetch('https://api.github.com/user/repos?per_page=100&sort=updated', {
    headers: ghHeaders(token),
  })
  if (!res.ok) throw new Error(`GitHub a répondu HTTP ${res.status}`)
  const data = (await res.json()) as { full_name?: string }[]
  return data.map((r) => r.full_name).filter((n): n is string => !!n)
}

export interface PushAllResult {
  pushed: string[]
  failed: { name: string; error: string }[]
}

/** Envoie tous les fichiers donnés dans un dépôt GitHub, un par un. */
export async function pushAllToGithub(
  repo: string,
  files: { name: string; content: string }[],
  token: string,
  onProgress?: (done: number, total: number, name: string) => void
): Promise<PushAllResult> {
  const result: PushAllResult = { pushed: [], failed: [] }
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    onProgress?.(i + 1, files.length, f.name)
    try {
      await pushToGithub(repo, f.name, f.content, token)
      result.pushed.push(f.name)
    } catch (e) {
      result.failed.push({ name: f.name, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return result
}

// ─── Images & vidéos (Wikimedia Commons, sans clé, CORS ouvert) ─────────────

export interface MediaResult {
  title: string
  url: string
  thumb: string
  page?: string
  /** vidéo : source jouable dans le navigateur (WebM/MP4 transcodé) */
  playable?: string
  /** vidéo : lecteur intégrable (iframe), ex. Dailymotion */
  embed?: string
}

type CommonsInfo = {
  url?: string
  thumburl?: string
  descriptionurl?: string
  derivatives?: { src?: string; type?: string; width?: number }[]
}

async function commonsSearch(query: string, video: boolean): Promise<MediaResult[]> {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `${query} filetype:${video ? 'video' : 'bitmap'}`,
    gsrnamespace: '6',
    gsrlimit: '20',
    format: 'json',
    origin: '*',
  })
  if (video) {
    // videoinfo donne aussi les versions transcodées (WebM/MP4) que le navigateur sait lire
    params.set('prop', 'videoinfo')
    params.set('viprop', 'url|mime|derivatives')
    params.set('viurlwidth', '400')
  } else {
    params.set('prop', 'imageinfo')
    params.set('iiprop', 'url|mime')
    params.set('iiurlwidth', '400')
  }
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`)
  if (!res.ok) throw new Error(`Wikimedia a répondu HTTP ${res.status}`)
  const data = (await res.json()) as {
    query?: {
      pages?: Record<string, { title?: string; index?: number; imageinfo?: CommonsInfo[]; videoinfo?: CommonsInfo[] }>
    }
  }
  const pages = Object.values(data.query?.pages ?? {})
  // l'API renvoie les pages dans le désordre : on remet l'ordre de pertinence
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  return pages
    .map((p) => {
      const info = (video ? p.videoinfo : p.imageinfo)?.[0]
      const derivs = info?.derivatives ?? []
      const pick =
        derivs.find((d) => /webm/i.test(d.type ?? '') && (d.width ?? 0) <= 720) ??
        derivs.find((d) => /mp4|webm/i.test(d.type ?? '')) ??
        undefined
      return {
        title: (p.title ?? '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, ''),
        url: info?.url ?? '',
        thumb: info?.thumburl ?? (video ? '' : info?.url ?? ''),
        page: info?.descriptionurl,
        playable: video ? pick?.src ?? info?.url : undefined,
      }
    })
    .filter((m) => m.url)
}

/** Openverse (api.openverse.org) : banque d'images libres, sans clé, bien plus pertinente que Commons seul. */
async function openverseSearch(query: string): Promise<MediaResult[]> {
  const params = new URLSearchParams({ q: query, page_size: '20', mature: 'false' })
  const res = await fetch(`https://api.openverse.org/v1/images/?${params}`)
  if (!res.ok) throw new Error(`Openverse a répondu HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: { title?: string; url?: string; thumbnail?: string; foreign_landing_url?: string }[]
  }
  return (data.results ?? [])
    .map((r) => ({
      title: r.title || query,
      url: r.url ?? '',
      thumb: r.thumbnail ?? r.url ?? '',
      page: r.foreign_landing_url,
    }))
    .filter((m) => m.url && m.thumb)
}

/** Cherche des images sur Openverse + Wikimedia Commons (les deux en même temps). */
export async function searchImages(query: string): Promise<MediaResult[]> {
  const [ov, cm] = await Promise.allSettled([openverseSearch(query), commonsSearch(query, false)])
  const out = [
    ...(ov.status === 'fulfilled' ? ov.value : []),
    ...(cm.status === 'fulfilled' ? cm.value : []),
  ]
  if (out.length === 0 && ov.status === 'rejected' && cm.status === 'rejected') {
    throw new Error('Recherche d\'images impossible : Internet inaccessible ou services hors ligne.')
  }
  const seen = new Set<string>()
  return out.filter((m) => (seen.has(m.url) ? false : (seen.add(m.url), true)))
}

/**
 * Télécharge une image (miniature) et la convertit en data URL JPEG,
 * le seul format d'image que les moteurs locaux (Ollama, LM Studio) acceptent.
 */
export async function imageToDataUrl(url: string, maxSize = 768): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Image inaccessible (HTTP ${res.status})`)
  const blob = await res.blob()
  const bmp = await createImageBitmap(blob)
  const scale = Math.min(1, maxSize / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

/** Dailymotion : grosse banque de vidéos (autos, sport, musique…), API publique sans clé. */
async function dailymotionSearch(query: string): Promise<MediaResult[]> {
  const params = new URLSearchParams({
    search: query,
    fields: 'id,title,thumbnail_360_url,url',
    limit: '24',
    sort: 'relevance',
  })
  const res = await fetch(`https://api.dailymotion.com/videos?${params}`)
  if (!res.ok) throw new Error(`Dailymotion a répondu HTTP ${res.status}`)
  const data = (await res.json()) as {
    list?: { id?: string; title?: string; thumbnail_360_url?: string; url?: string }[]
  }
  return (data.list ?? [])
    .filter((v) => v.id)
    .map((v) => ({
      title: v.title || query,
      url: v.url ?? `https://www.dailymotion.com/video/${v.id}`,
      thumb: v.thumbnail_360_url ?? '',
      page: v.url,
      embed: `https://www.dailymotion.com/embed/video/${v.id}`,
    }))
}

/** Cherche des vidéos sur Dailymotion + Wikimedia Commons. */
export async function searchVideos(query: string): Promise<MediaResult[]> {
  const [dm, cm] = await Promise.allSettled([dailymotionSearch(query), commonsSearch(query, true)])
  const out = [
    ...(dm.status === 'fulfilled' ? dm.value : []),
    ...(cm.status === 'fulfilled' ? cm.value : []),
  ]
  if (out.length === 0 && dm.status === 'rejected' && cm.status === 'rejected') {
    throw new Error('Recherche de vidéos impossible : Internet inaccessible ou services hors ligne.')
  }
  return out
}

/** Lien de recherche YouTube (YouTube n'a pas d'API sans clé : on ouvre la recherche). */
export function youtubeSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
}

// ─── Météo (Open-Meteo, sans clé, CORS ouvert) ───────────────────────────────

const WMO: Record<number, string> = {
  0: 'ciel dégagé', 1: 'plutôt dégagé', 2: 'partiellement nuageux', 3: 'couvert',
  45: 'brouillard', 48: 'brouillard givrant',
  51: 'bruine légère', 53: 'bruine', 55: 'bruine dense', 56: 'bruine verglaçante', 57: 'bruine verglaçante dense',
  61: 'pluie légère', 63: 'pluie', 65: 'pluie forte', 66: 'pluie verglaçante', 67: 'pluie verglaçante forte',
  71: 'neige légère', 73: 'neige', 75: 'neige forte', 77: 'grésil',
  80: 'averses légères', 81: 'averses', 82: 'averses violentes',
  85: 'averses de neige légères', 86: 'averses de neige fortes',
  95: 'orage', 96: 'orage avec grêle', 99: 'orage fort avec grêle',
}

const wmo = (code: number) => WMO[code] ?? `code météo ${code}`

/** Météo d'une ville : géocodage + prévisions, résumé en français. */
export async function getWeather(city: string): Promise<string> {
  const geoRes = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr`
  )
  if (!geoRes.ok) throw new Error(`Géocodage impossible (HTTP ${geoRes.status})`)
  const geo = (await geoRes.json()) as { results?: { name: string; country?: string; latitude: number; longitude: number }[] }
  const loc = geo.results?.[0]
  if (!loc) throw new Error(`Ville introuvable : « ${city} »`)

  const wRes = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}` +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4'
  )
  if (!wRes.ok) throw new Error(`Prévisions indisponibles (HTTP ${wRes.status})`)
  const w = (await wRes.json()) as {
    current?: { temperature_2m?: number; apparent_temperature?: number; relative_humidity_2m?: number; weather_code?: number; wind_speed_10m?: number }
    daily?: { time?: string[]; weather_code?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[] }
  }
  const c = w.current
  if (!c) throw new Error('Données météo vides')
  const d = w.daily
  const lines = [
    `Météo pour ${loc.name}${loc.country ? ` (${loc.country})` : ''} — actuellement ${c.temperature_2m}°C, ${wmo(c.weather_code ?? -1)}.`,
    `Ressenti ${c.apparent_temperature}°C · humidité ${c.relative_humidity_2m}% · vent ${c.wind_speed_10m} km/h.`,
  ]
  if (d?.time && d.weather_code && d.temperature_2m_max && d.temperature_2m_min) {
    lines.push('Prévisions :')
    d.time.slice(1).forEach((t, i) => {
      const date = new Date(t + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
      lines.push(`- ${date} : ${wmo(d.weather_code![i + 1])}, ${d.temperature_2m_min![i + 1]}°C à ${d.temperature_2m_max![i + 1]}°C`)
    })
  }
  return lines.join('\n')
}
