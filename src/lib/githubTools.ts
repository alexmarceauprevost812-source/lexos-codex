// ─── Outils GitHub pour Claude ───────────────────────────────────────────────
// Lecture libre ; chaque écriture passe par une confirmation sur l'écran.

import { ghHeaders, listGithubRepos, pushToGithub } from '@/lib/web'

const API = 'https://api.github.com'
const MAX_FILE = 100_000

const repoProp = { type: 'string', description: 'Dépôt au format owner/nom' }
const branchProp = { type: 'string', description: 'Branche (facultatif : branche par défaut du dépôt)' }

export const GITHUB_TOOLS = [
  {
    name: 'github_list_repos',
    description: "Liste les dépôts GitHub de l'utilisateur, du plus récent au plus ancien.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'github_list_files',
    description: "Liste tous les fichiers d'un dépôt.",
    input_schema: { type: 'object', properties: { repo: repoProp, branch: branchProp }, required: ['repo'], additionalProperties: false },
  },
  {
    name: 'github_read_file',
    description: "Lit un fichier texte d'un dépôt.",
    input_schema: {
      type: 'object',
      properties: { repo: repoProp, path: { type: 'string', description: 'Chemin du fichier' }, branch: branchProp },
      required: ['repo', 'path'],
      additionalProperties: false,
    },
  },
  {
    name: 'github_write_file',
    description:
      "Crée ou remplace un fichier dans un dépôt (un commit). Donne le contenu COMPLET du fichier. L'utilisateur doit confirmer. Si la branche n'existe pas, elle est créée à partir de la branche par défaut.",
    input_schema: {
      type: 'object',
      properties: {
        repo: repoProp,
        path: { type: 'string', description: 'Chemin du fichier' },
        content: { type: 'string', description: 'Contenu complet du fichier' },
        message: { type: 'string', description: 'Message de commit, en français' },
        branch: branchProp,
      },
      required: ['repo', 'path', 'content', 'message'],
      additionalProperties: false,
    },
  },
] as const

export function githubToolLabel(name: string, input: Record<string, unknown>): string {
  const where = [input.repo, input.path].filter(Boolean).join('/')
  if (name === 'github_list_repos') return '📂 GitHub : liste de tes dépôts'
  if (name === 'github_list_files') return `📂 GitHub : fichiers de ${where}`
  if (name === 'github_read_file') return `📄 GitHub : lecture de ${where}`
  if (name === 'github_write_file') return `✏️ GitHub : envoi de ${where}`
  return `🔧 ${name}`
}

function text(input: Record<string, unknown>, key: string): string {
  const v = input[key]
  if (typeof v !== 'string' || !v.trim()) throw new Error(`Paramètre manquant : ${key}`)
  return v
}

function repoOf(input: Record<string, unknown>): string {
  const repo = text(input, 'repo').trim()
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some((p) => /^\.+$/.test(p))) {
    throw new Error(`Dépôt invalide : ${repo}`)
  }
  return repo
}

function pathOf(input: Record<string, unknown>): string {
  const path = text(input, 'path').trim().replace(/^\/+/, '')
  if (path.split('/').some((p) => p === '' || p === '.' || p === '..')) throw new Error(`Chemin invalide : ${path}`)
  return path
}

const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/')

async function gh(path: string, token: string, init: RequestInit = {}, accept?: string): Promise<Response> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    cache: 'no-store',
    headers: { ...ghHeaders(token), ...(accept ? { Accept: accept } : {}) },
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(`GitHub a répondu HTTP ${res.status}${body?.message ? ` : ${body.message}` : ''}`)
  }
  return res
}

async function defaultBranch(repo: string, token: string): Promise<string> {
  return ((await (await gh(`/repos/${repo}`, token)).json()) as { default_branch: string }).default_branch
}

async function branchExists(repo: string, branch: string, token: string): Promise<boolean> {
  try {
    await gh(`/repos/${repo}/branches/${encodeURIComponent(branch)}`, token)
    return true
  } catch (e) {
    if (e instanceof Error && e.message.includes('HTTP 404')) return false
    throw e
  }
}

export async function runGithubTool(
  name: string,
  input: Record<string, unknown>,
  token: string,
  signal?: AbortSignal
): Promise<string> {
  if (name === 'github_list_repos') return (await listGithubRepos(token)).join('\n') || 'Aucun dépôt.'

  const repo = repoOf(input)
  const asked = typeof input.branch === 'string' ? input.branch.trim() : ''

  if (name === 'github_list_files') {
    const ref = asked || (await defaultBranch(repo, token))
    const res = await gh(`/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, token, { signal })
    const data = (await res.json()) as { tree?: Array<{ path: string; type: string }>; truncated?: boolean }
    const files = (data.tree ?? []).filter((t) => t.type === 'blob').map((t) => t.path)
    const more = files.length > 1500 || data.truncated ? '\n… [liste incomplète]' : ''
    return `Branche ${ref}, ${files.length} fichiers :\n${files.slice(0, 1500).join('\n')}${more}`
  }

  const path = pathOf(input)

  if (name === 'github_read_file') {
    const q = asked ? `?ref=${encodeURIComponent(asked)}` : ''
    const res = await gh(`/repos/${repo}/contents/${encodePath(path)}${q}`, token, { signal }, 'application/vnd.github.raw')
    const body = await res.text()
    if (body.includes('\u0000')) return 'Fichier binaire : pas lisible en texte.'
    if (body.length <= MAX_FILE) return body || '[fichier vide]'
    return `${body.slice(0, MAX_FILE)}\n… [COUPÉ : fichier trop long. Ne le réécris pas, tu en perdrais la fin.]`
  }

  if (name === 'github_write_file') {
    if (typeof input.content !== 'string') throw new Error('Paramètre manquant : content')
    const main = await defaultBranch(repo, token)
    const branch = asked || main
    const exists = branch === main || (await branchExists(repo, branch, token))
    signal?.throwIfAborted()
    const ok = window.confirm(
      `Claude veut envoyer un fichier sur GitHub.\n\nDépôt : ${repo}\nFichier : ${path}\nBranche : ${branch}${exists ? '' : ' (nouvelle)'}\nTaille : ${input.content.length} caractères\n\nSi le fichier existe déjà, il sera remplacé. Envoyer ?`
    )
    if (!ok) throw new Error("Envoi refusé par l'utilisateur.")
    if (!exists) {
      const head = (await (await gh(`/repos/${repo}/git/ref/heads/${encodePath(main)}`, token)).json()) as { object: { sha: string } }
      await gh(`/repos/${repo}/git/refs`, token, {
        method: 'POST',
        body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: head.object.sha }),
      })
    }
    const message = typeof input.message === 'string' && input.message.trim() ? input.message : undefined
    return `Envoyé : ${await pushToGithub(repo, path, input.content, token, message, branch)}`
  }

  throw new Error(`Outil inconnu : ${name}`)
}
