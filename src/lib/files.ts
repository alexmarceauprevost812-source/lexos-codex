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
