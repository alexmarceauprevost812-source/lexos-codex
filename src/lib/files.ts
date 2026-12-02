// ─── Store fichiers (localStorage) ───────────────────────────────────────────

export interface FileRecord {
  id: string
  name: string
  lang: string
  content: string
  source: 'chat' | 'studio' | 'manuel'
  createdAt: number
}

const FILES_KEY = 'rea.files'

export function loadFiles(): FileRecord[] {
  try {
    const raw = localStorage.getItem(FILES_KEY)
    if (raw) return JSON.parse(raw) as FileRecord[]
  } catch {
    /* ignore */
  }
  return []
}

export function persistFiles(files: FileRecord[]): void {
  localStorage.setItem(FILES_KEY, JSON.stringify(files))
}

export function addFile(files: FileRecord[], f: Omit<FileRecord, 'id' | 'createdAt'>): FileRecord[] {
  const rec: FileRecord = {
    ...f,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  }
  return [rec, ...files]
}

/** Ajoute le fichier, ou met à jour le contenu si un fichier porte déjà le même nom. */
export function upsertFile(files: FileRecord[], f: Omit<FileRecord, 'id' | 'createdAt'>): FileRecord[] {
  const idx = files.findIndex((x) => x.name === f.name)
  if (idx === -1) return addFile(files, f)
  const next = [...files]
  next[idx] = { ...next[idx], ...f }
  return next
}

export interface CodeBlock {
  lang: string
  code: string
  name?: string
}

const FILE_TOKEN = /^[\w./-]+\.[\w]{1,8}$/

/**
 * Extrait tous les blocs de code d'un message (```lang ... ```).
 * Détecte le nom du fichier dans l'en-tête (```tsx src/App.tsx) ou dans un
 * premier commentaire « fichier: nom.ext ».
 */
export function extractCodeBlocks(md: string): CodeBlock[] {
  const out: CodeBlock[] = []
  const re = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(md)) !== null) {
    const info = (m[1] || '').trim()
    const code = m[2].replace(/\n+$/, '')
    if (!code.trim()) continue

    const tokens = info ? info.split(/\s+/) : []
    let lang = 'txt'
    let name: string | undefined

    tokens.forEach((t, i) => {
      const clean = t.replace(/^[a-z]+:/i, '') || t
      if (FILE_TOKEN.test(clean)) {
        name = clean.split('/').pop()
        if (i === 0) lang = extFromLang(clean.split('.').pop() ?? '')
      } else if (i === 0) {
        lang = t
      }
    })

    if (!name) {
      const firstLine = code.split('\n', 1)[0] ?? ''
      const fm = firstLine.match(/^\s*(?:\/\/|#|<!--|\/\*)\s*fichier\s*:\s*([\w./-]+\.[\w]+)/i)
      if (fm) name = fm[1].split('/').pop()
    }

    out.push({ lang, code, name })
  }
  return out
}

export function nextFileName(files: FileRecord[], ext: string): string {
  let i = 1
  for (;;) {
    const name = `fichier-${i}.${ext}`
    if (!files.some((f) => f.name === name)) return name
    i++
  }
}

export function extFromLang(lang: string): string {
  const map: Record<string, string> = {
    ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx', py: 'py', python: 'py', html: 'html',
    css: 'css', json: 'json', md: 'md', rs: 'rs', go: 'go', sql: 'sql',
    sh: 'sh', shell: 'sh', bash: 'sh', zsh: 'sh', yml: 'yml', yaml: 'yaml',
    c: 'c', cpp: 'cpp', 'c++': 'cpp', java: 'java', kt: 'kt', swift: 'swift',
    javascript: 'js', typescript: 'ts', vue: 'vue', svelte: 'svelte',
  }
  return map[lang.toLowerCase()] ?? 'txt'
}

export function downloadFile(name: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
