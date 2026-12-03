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
  try {
    localStorage.setItem(FILES_KEY, JSON.stringify(files))
  } catch {
    // stockage du navigateur plein : on ne fait pas planter l'app
    console.warn('LEXOS : stockage plein, fichiers non sauvegardés')
  }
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

const FILE_TOKEN = /^[\w./-]+\.[A-Za-z0-9]{1,8}$/
/** Nom de fichier n'importe où dans une ligne (ex. « **src/App.tsx** », « `main.py` : »). */
const FILE_IN_TEXT = /(?:^|[\s`*"'(«:])((?:[\w-]+\/)*[\w-][\w.-]*\.[A-Za-z][A-Za-z0-9]{0,7})(?=$|[\s`*"').,:;»])/g
/** Extensions qu'on accepte quand le nom vient du texte autour du bloc. */
const KNOWN_EXT = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'html', 'htm', 'css', 'scss', 'json', 'md', 'rs',
  'go', 'sql', 'sh', 'bash', 'bat', 'ps1', 'cmd', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'env', 'txt',
  'c', 'h', 'cpp', 'hpp', 'cs', 'java', 'kt', 'swift', 'vue', 'svelte', 'php', 'rb', 'lua', 'xml',
  'svg', 'csv', 'dart', 'gradle', 'r', 'pl',
])

const baseName = (p: string) => p.split('/').pop() ?? p

function nameFromText(line: string): string | undefined {
  let found: string | undefined
  for (const m of line.matchAll(FILE_IN_TEXT)) {
    const ext = m[1].split('.').pop()?.toLowerCase() ?? ''
    if (KNOWN_EXT.has(ext)) found = m[1] // on garde le dernier nom de la ligne
  }
  return found ? baseName(found) : undefined
}

/**
 * Extrait tous les blocs de code d'un message (```lang ... ```).
 * Cherche le nom du fichier, dans cet ordre :
 *  1. l'en-tête du bloc : ```tsx src/App.tsx  ou  ```main.py  ou  ```py:main.py
 *  2. la 1re ligne du code : « // main.py », « # fichier: main.py », « <!-- index.html --> »
 *  3. la dernière ligne de texte juste avant le bloc : « **main.py** », « ### `index.html` »,
 *     « Fichier : style.css »
 */
export function extractCodeBlocks(md: string): CodeBlock[] {
  const out: CodeBlock[] = []
  const re = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g
  let lastEnd = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(md)) !== null) {
    const before = md.slice(lastEnd, m.index)
    lastEnd = re.lastIndex
    const info = (m[1] || '').trim()
    const code = m[2].replace(/\n+$/, '')
    if (!code.trim()) continue

    const tokens = info ? info.split(/\s+/) : []
    let lang = 'txt'
    let name: string | undefined

    tokens.forEach((t, i) => {
      const clean = t.replace(/^[a-z+]+:/i, '').replace(/^(?:title|file|fichier)=["']?|["']$/gi, '') || t
      if (FILE_TOKEN.test(clean)) {
        name = baseName(clean)
        if (i === 0) lang = t.includes(':') ? t.split(':')[0] : extFromLang(clean.split('.').pop() ?? '')
      } else if (i === 0) {
        lang = t
      }
    })

    if (!name) {
      const firstLine = code.split('\n', 1)[0] ?? ''
      const fm = firstLine.match(
        /^\s*(?:\/\/|#|--|;|<!--|\/\*|REM\b|::)\s*(?:(?:fichier|file|filename|nom)\s*:\s*)?((?:[\w-]+\/)*[\w-][\w.-]*\.[A-Za-z][A-Za-z0-9]{0,7})\s*(?:-->|\*\/)?\s*$/i
      )
      if (fm && KNOWN_EXT.has(fm[1].split('.').pop()!.toLowerCase())) name = baseName(fm[1])
    }

    if (!name) {
      const prevLine = before.split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? ''
      // ligne courte seulement, pour ne pas prendre un nom cité au milieu d'un paragraphe
      if (prevLine.length <= 120) name = nameFromText(prevLine)
    }

    out.push({ lang, code, name })
  }
  return out
}

/** Retrouve le nom détecté pour un code donné dans une liste de messages. */
export function findBlockName(messages: string[], code: string): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const b = extractCodeBlocks(messages[i]).find((x) => x.code === code.replace(/\n+$/, ''))
    if (b?.name) return b.name
  }
  return undefined
}

/** Consigne à donner au modèle pour qu'il nomme toujours ses fichiers. */
export const FILE_NAMING_RULE =
  "Quand tu écris du code, mets TOUJOURS le nom du fichier dans l'en-tête du bloc, après le langage. " +
  'Exemple :\n```python main.py\nprint("salut")\n```\n' +
  'Un bloc = un fichier complet. Utilise des noms de fichiers clairs (ex. index.html, style.css, app.js, main.py).'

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
