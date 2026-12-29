import { useState, type ReactNode } from 'react'
import { Check, Copy, FilePlus2 } from 'lucide-react'
import { extractCodeBlocks } from '@/lib/files'
import { isEditLang, parseEdits } from '@/lib/edits'

// ─── Mini moteur Markdown (chat) ─────────────────────────────────────────────

export interface CodeSegment {
  lang: string
  code: string
}

/** Découpe le texte en segments alternés texte / blocs de code ```...```. */
export function splitSegments(text: string): Array<{ type: 'text' | 'code'; content: string; lang?: string }> {
  const parts = text.split('```')
  return parts.map((part, i) => {
    if (i % 2 === 0) return { type: 'text' as const, content: part }
    const nl = part.indexOf('\n')
    const lang = nl === -1 ? part.trim() : part.slice(0, nl).trim()
    const code = nl === -1 ? '' : part.slice(nl + 1)
    return { type: 'code' as const, content: code.replace(/\n$/, ''), lang: lang || 'code' }
  })
}

function inlineFormat(line: string, keyBase: string): ReactNode[] {
  // `code` → <code>, **gras** → <strong>, *italique* → <em>
  const nodes: ReactNode[] = []
  const re = /(`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|\*[^*]+\*)/g
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) nodes.push(line.slice(last, m.index))
    const tok = m[0]
    const key = `${keyBase}-${k++}`
    if (tok.startsWith('`')) {
      nodes.push(
        <code key={key} className="rounded bg-black/50 px-1.5 py-0.5 text-[13px] text-[#ffb27a] border border-[#2a2a33]">
          {tok.slice(1, -1)}
        </code>
      )
    } else if (tok.startsWith('[')) {
      const cut = tok.indexOf('](')
      nodes.push(
        <a key={key} href={tok.slice(cut + 2, -1)} target="_blank" rel="noreferrer" className="break-words text-[#ff8534] underline underline-offset-2">
          {tok.slice(1, cut)}
        </a>
      )
    } else if (tok.startsWith('**')) {
      nodes.push(<strong key={key} className="text-white font-semibold">{tok.slice(2, -2)}</strong>)
    } else {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>)
    }
    last = m.index + tok.length
  }
  if (last < line.length) nodes.push(line.slice(last))
  return nodes
}

function renderText(text: string): ReactNode {
  const lines = text.split('\n')
  const out: ReactNode[] = []
  let list: string[] | null = null
  let listOrdered = false

  const flushList = (key: string) => {
    if (!list || list.length === 0) {
      list = null
      return
    }
    const items = list
    out.push(
      listOrdered ? (
        <ol key={key} className="list-decimal list-inside space-y-1 text-[#c9c7d1]">
          {items.map((it, i) => <li key={i}>{inlineFormat(it, `${key}-${i}`)}</li>)}
        </ol>
      ) : (
        <ul key={key} className="list-disc list-inside space-y-1 text-[#c9c7d1]">
          {items.map((it, i) => <li key={i}>{inlineFormat(it, `${key}-${i}`)}</li>)}
        </ul>
      )
    )
    list = null
  }

  lines.forEach((line, idx) => {
    const key = `l${idx}`
    if (/^\s*$/.test(line)) {
      flushList(key)
      return
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      flushList(key)
      const level = h[1].length
      const cls =
        level === 1 ? 'text-xl font-bold text-white' :
        level === 2 ? 'text-lg font-bold text-white' :
        'text-base font-semibold text-white'
      out.push(<p key={key} className={`${cls} pt-2`}>{inlineFormat(h[2], key)}</p>)
      return
    }
    const quote = line.match(/^>\s?(.*)$/)
    if (quote) {
      flushList(key)
      out.push(
        <p key={key} className="border-l-2 border-[#ff6a00] pl-3 text-[13px] text-[#9c9aa6] italic">
          {inlineFormat(quote[1], key)}
        </p>
      )
      return
    }
    const ul = line.match(/^\s*[-*]\s+(.*)$/)
    if (ul) {
      if (listOrdered) flushList(key)
      list = list ?? []
      list.push(ul[1])
      return
    }
    const ol = line.match(/^\s*\d+\.\s+(.*)$/)
    if (ol) {
      if (list && !listOrdered) flushList(key)
      listOrdered = true
      list = list ?? []
      list.push(ol[1])
      return
    }
    flushList(key)
    out.push(<p key={key} className="text-[#d8d6e0] leading-relaxed">{inlineFormat(line, key)}</p>)
  })
  flushList('end')
  return <div className="space-y-2">{out}</div>
}

// ─── Coloration syntaxique néon ─────────────────────────────────────────────

type Group = 'js' | 'py' | 'html' | 'css' | 'sh' | 'gen'

function groupOf(lang: string): Group {
  const l = lang.toLowerCase()
  if (['js', 'jsx', 'ts', 'tsx', 'javascript', 'typescript', 'json'].includes(l)) return 'js'
  if (['py', 'python'].includes(l)) return 'py'
  if (['html', 'xml', 'vue', 'svelte', 'svg'].includes(l)) return 'html'
  if (['css', 'scss', 'less'].includes(l)) return 'css'
  if (['sh', 'bash', 'shell', 'zsh', 'bat', 'ps1'].includes(l)) return 'sh'
  return 'gen'
}

// chaque règle : [classe CSS, source regex]
const RULES: Record<Group, Array<[string, string]>> = {
  js: [
    ['c', String.raw`\/\*[\s\S]*?\*\/|\/\/[^\n]*`],
    ['s', String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|` + '`(?:[^`\\\\]|\\\\.)*`'],
    ['n', String.raw`\b\d[\d_]*(?:\.\d+)?\b`],
    ['k', String.raw`\b(?:const|let|var|function|return|if|else|for|while|do|import|from|export|default|class|new|await|async|try|catch|finally|throw|switch|case|break|continue|typeof|instanceof|of|in|interface|type|extends|implements|this|super|null|undefined|true|false|void|delete|yield|static|get|set|as|readonly|public|private|protected|enum|declare|package)\b`],
    ['f', String.raw`[A-Za-z_$][\w$]*(?=\s*\()`],
  ],
  py: [
    ['c', String.raw`#[^\n]*`],
    ['s', String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|'''[\s\S]*?'''|"""[\s\S]*?"""`],
    ['n', String.raw`\b\d[\d_]*(?:\.\d+)?\b`],
    ['k', String.raw`\b(?:def|class|return|if|elif|else|for|while|in|not|and|or|import|from|as|with|try|except|finally|raise|lambda|pass|break|continue|global|nonlocal|assert|del|yield|async|await|True|False|None|self|print|is)\b`],
    ['f', String.raw`[A-Za-z_]\w*(?=\s*\()`],
  ],
  html: [
    ['c', String.raw`<!--[\s\S]*?-->`],
    ['s', String.raw`"[^"\n]*"|'[^'\n]*'`],
    ['k', String.raw`<!DOCTYPE[^>]*`],
    ['t', String.raw`<\/?[a-zA-Z][\w-]*|\/?>`],
    ['a', String.raw`[a-zA-Z-]+(?==)`],
  ],
  css: [
    ['c', String.raw`\/\*[\s\S]*?\*\/`],
    ['s', String.raw`"[^"\n]*"|'[^'\n]*'`],
    ['k', String.raw`@[\w-]+`],
    ['p', String.raw`[a-z-]+(?=\s*:)`],
    ['n', String.raw`#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms|deg|fr|ch|dvh)?\b`],
    ['f', String.raw`\.[\w-]+|::?[\w-]+`],
  ],
  sh: [
    ['c', String.raw`#[^\n]*`],
    ['s', String.raw`"[^"\n]*"|'[^'\n]*'`],
    ['k', String.raw`\b(?:if|then|else|elif|fi|for|while|do|done|case|esac|function|in|echo|cd|export|local|return|exit|source|alias|set|unset|read|printf)\b`],
    ['f', String.raw`\$\{?\w+\}?|[A-Za-z_][\w-]*(?=\s*\()`],
    ['n', String.raw`\b\d+\b`],
  ],
  gen: [
    ['c', String.raw`#[^\n]*|\/\/[^\n]*`],
    ['s', String.raw`"[^"\n]*"|'[^'\n]*'`],
    ['n', String.raw`\b\d+(?:\.\d+)?\b`],
  ],
}

/**
 * Colorise un bloc de code avec une palette néon sur fond sombre.
 * Renvoie un tableau de <span> — React échappe le texte automatiquement.
 */
export function Highlight({ code, lang }: { code: string; lang: string }): ReactNode {
  const rules = RULES[groupOf(lang)]
  const names = rules.map(([cls], i) => `${cls}${i}`)
  const re = new RegExp(rules.map(([, src], i) => `(?<${names[i]}>${src})`).join('|'), 'gms')
  const out: ReactNode[] = []
  let last = 0
  let m: RegExpExecArray | null
  let key = 0
  while ((m = re.exec(code)) !== null) {
    if (m.index > last) out.push(code.slice(last, m.index))
    const g = m.groups ?? {}
    for (const name of names) {
      if (g[name] !== undefined) {
        out.push(
          <span key={key++} className={`tk-${name.replace(/\d+$/, '')}`}>
            {g[name]}
          </span>
        )
        break
      }
    }
    last = m.index + m[0].length
    if (m[0].length === 0) re.lastIndex++ // sécurité anti-boucle infinie
  }
  if (last < code.length) out.push(code.slice(last))
  return <>{out}</>
}

// ─── Bloc de code avec boutons ───────────────────────────────────────────────

export function CodeBlock({
  lang,
  code,
  name,
  onSave,
}: {
  lang: string
  code: string
  name?: string
  onSave?: (code: string, lang: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = code
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="overflow-hidden rounded-xl border border-[#26262e] bg-[#0c0c0f] my-2">
      <div className="flex items-center justify-between border-b border-[#1e1e26] bg-[#121217] px-4 py-2">
        <span className="flex items-center gap-2 font-mono text-xs">
          <span className="uppercase tracking-widest text-[#ff8534]">{lang}</span>
          {name && <span className="text-[#c9c7d1]">{name}</span>}
        </span>
        <div className="flex items-center gap-1">
          {onSave && (
            <button
              onClick={() => onSave(code, lang)}
              title="Enregistrer en fichier"
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534]"
            >
              <FilePlus2 size={13} /> Fichier
            </button>
          )}
          <button
            onClick={copy}
            title="Copier le code"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#9c9aa6] transition-colors duration-200 hover:bg-white/5 hover:text-white"
          >
            {copied ? <Check size={13} className="text-[#4ade80]" /> : <Copy size={13} />}
            {copied ? 'Copié' : 'Copier'}
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-[#e8e6ef]">
        <code>
          <Highlight code={code} lang={lang} />
        </code>
      </pre>
    </div>
  )
}

// ─── Bloc de modification (lignes supprimées / ajoutées) ────────────────────

export interface EditBlockStatus {
  name: string
  applied: number
  failed: number
  missing?: boolean
}

function DiffBlock({ name, code, status }: { name?: string; code: string; status?: EditBlockStatus }) {
  const hunks = parseEdits(code)
  let badge: ReactNode = <span className="text-[#9c9aa6]">en attente…</span>
  if (status?.missing) badge = <span className="text-red-300">fichier « {status.name} » introuvable</span>
  else if (status && status.failed === 0) badge = <span className="text-[#4ade80]">✓ appliqué</span>
  else if (status && status.applied > 0)
    badge = <span className="text-yellow-300">{status.applied} appliqué(s), {status.failed} non trouvé(s)</span>
  else if (status) badge = <span className="text-red-300">✗ lignes introuvables dans le fichier</span>

  let added = 0
  let removed = 0
  hunks.forEach((h) => {
    if (h.search) removed += h.search.split('\n').length
    if (h.replace) added += h.replace.split('\n').length
  })

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-[#26262e] bg-[#0c0c0f]">
      <div className="flex items-center justify-between gap-2 border-b border-[#1e1e26] bg-[#121217] px-4 py-2 font-mono text-xs">
        <span className="flex items-center gap-2">
          <span className="uppercase tracking-widest text-[#ff8534]">modif</span>
          <span className="text-[#c9c7d1]">{name ?? status?.name ?? 'fichier'}</span>
          <span className="text-[#4ade80]">+{added}</span>
          <span className="text-red-400">−{removed}</span>
        </span>
        {badge}
      </div>
      <pre className="overflow-x-auto py-2 font-mono text-[13px] leading-relaxed">
        {hunks.length === 0 ? (
          <div className="px-4 text-[#e8e6ef]">{code}</div>
        ) : (
          hunks.map((h, i) => (
            <div key={i} className={i > 0 ? 'mt-2 border-t border-[#1e1e26] pt-2' : ''}>
              {h.search &&
                h.search.split('\n').map((l, j) => (
                  <div key={`r${j}`} className="bg-red-500/10 px-4 text-red-300">
                    <span className="mr-3 select-none text-red-500/70">−</span>
                    {l || ' '}
                  </div>
                ))}
              {h.replace &&
                h.replace.split('\n').map((l, j) => (
                  <div key={`a${j}`} className="bg-green-500/10 px-4 text-green-300">
                    <span className="mr-3 select-none text-green-500/70">+</span>
                    {l || ' '}
                  </div>
                ))}
            </div>
          ))
        )}
      </pre>
    </div>
  )
}

// ─── Rendu Markdown complet ──────────────────────────────────────────────────

export function Markdown({
  text,
  onSave,
  editStatus,
}: {
  text: string
  onSave?: (code: string, lang: string) => void
  /** statut d'un bloc « edit », par index de bloc de code */
  editStatus?: (blockIndex: number) => EditBlockStatus | undefined
}) {
  const segments = splitSegments(text)
  // noms de fichiers détectés (en-tête, commentaire ou texte juste avant le bloc)
  const blocks = extractCodeBlocks(text)
  let bi = 0
  return (
    <div>
      {segments.map((seg, i) => {
        if (seg.type !== 'code') return <div key={i}>{renderText(seg.content)}</div>
        let info = (seg.lang ?? 'code').split(/\s+/)[0].split(':')[0] || 'code'
        if (/\.[A-Za-z0-9]+$/.test(info)) info = info.split('.').pop() ?? info // ```main.py → py
        const code = seg.content.replace(/\n+$/, '')
        let name: string | undefined
        let idx = -1
        if (code.trim()) {
          idx = bi++
          const b = blocks[idx]
          if (b && b.code === code) name = b.name
        }
        if (isEditLang(info)) {
          return <DiffBlock key={i} name={name} code={seg.content} status={idx >= 0 ? editStatus?.(idx) : undefined} />
        }
        return <CodeBlock key={i} lang={info} code={seg.content} name={name} onSave={onSave} />
      })}
    </div>
  )
}

