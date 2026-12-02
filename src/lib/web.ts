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

/**
 * Nettoie un token collé : enlève espaces, retours de ligne, guillemets et
 * préfixes « Bearer » / « token ». Un seul espace ou « \n » en trop suffit
 * à faire refuser le token par GitHub (HTTP 401).
 */
export function cleanToken(token?: string): string {
  return (token ?? '')
    .replace(/^\s*(bearer|token)\s+/i, '')
    .replace(/["'`\s]/g, '')
}

/**
 * Accepte « owner/repo », une URL github.com, une URL .git ou git@github.com:…
 * et renvoie { owner, name } — ou null si le format est invalide.
 */
export function normalizeRepo(repo: string): { owner: string; name: string } | null {
  const s = repo
    .trim()
    .replace(/\s+/g, '')
    .replace(/^git@github\.com:/i, '')
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')
  const parts = s.split('/')
  if (parts.length < 2 || !parts[0] || !parts[1]) return null
  return { owner: parts[0], name: parts[1] }
}

/** Chemin de fichier → segment d'URL (les « / » des sous-dossiers sont gardés). */
export function encodeRepoPath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/|\/)+/, '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/')
}

function ghHeaders(token?: string): Record<string, string> {
  const h: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
  const t = cleanToken(token)
  if (t) h['Authorization'] = `Bearer ${t}`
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
  message = 'Mise à jour depuis LEXOS CODEX'
): Promise<string> {
  const parsed = normalizeRepo(repo)
  if (!parsed) {
    throw new Error(`Dépôt invalide « ${repo} » — format attendu : owner/repo (ex : alexmarceauprevost812-source/lexos-codex)`)
  }
  const { owner, name } = parsed
  if (!cleanToken(token)) throw new Error('Token GitHub manquant — renseigne-le dans Paramètres.')
  const filePath = encodeRepoPath(path)
  if (!filePath) throw new Error('Nom de fichier vide — renomme le fichier avant de l\'envoyer.')
  const api = `https://api.github.com/repos/${owner}/${name}/contents/${filePath}`

  const getSha = async (): Promise<string | undefined> => {
    const existing = await fetch(api, { headers: ghHeaders(token), cache: 'no-store' })
    if (existing.ok) {
      const data = (await existing.json()) as { sha?: string } | unknown[]
      if (Array.isArray(data)) throw new Error(`« ${path} » est un dossier dans le dépôt — choisis un autre nom de fichier`)
      return data.sha
    }
    if (existing.status === 404) return undefined
    const body = await existing.json().catch(() => null)
    if (existing.status === 401) {
      throw new Error('Token refusé par GitHub (HTTP 401 : token invalide ou expiré) — génère un nouveau token et colle-le dans Paramètres')
    }
    throw new Error(`GitHub a répondu HTTP ${existing.status}${body?.message ? ` : ${body.message}` : ''}`)
  }

  const put = async (sha?: string) =>
    fetch(api, {
      method: 'PUT',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        content: btoa(unescape(encodeURIComponent(content))),
        ...(sha ? { sha } : {}),
      }),
    })

  let res = await put(await getSha())
  // 409 / 422 « sha » : le fichier a changé entre-temps → on relit le sha et on réessaie une fois
  if (res.status === 409 || res.status === 422) {
    const body = await res.clone().json().catch(() => null)
    if (res.status === 409 || /sha/i.test(body?.message ?? '')) res = await put(await getSha())
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const msg = body?.message ?? ''
    if (res.status === 404) {
      throw new Error(
        `GitHub répond 404 pour « ${owner}/${name} » : soit le nom du dépôt est faux, soit ton token n'a pas le droit d'écrire dedans. ` +
          'Token classique (ghp_…) : coche la case « repo ». Token fine-grained (github_pat_…) : ajoute ce dépôt dans « Repository access » et mets « Contents » sur « Read and write ».'
      )
    }
    if (res.status === 401) {
      throw new Error('Token refusé par GitHub (HTTP 401 : token invalide ou expiré) — génère un nouveau token et colle-le dans Paramètres')
    }
    if (res.status === 403) {
      const hint = /not accessible|personal access token|permission/i.test(msg)
        ? ' — ton token peut lire mais pas écrire : sur github.com → Settings → Developer settings → Fine-grained tokens, passe « Contents » sur « Read and write »'
        : ' — vérifie les permissions du token (case « repo » pour un token classique)'
      throw new Error(`Accès refusé par GitHub (HTTP 403)${msg ? ` : ${msg}` : ''}${hint}`)
    }
    throw new Error(`Envoi échoué (HTTP ${res.status})${msg ? ` : ${msg}` : ''}`)
  }
  const data = (await res.json()) as { content?: { html_url?: string } }
  return data.content?.html_url ?? `https://github.com/${owner}/${name}/blob/HEAD/${filePath}`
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
