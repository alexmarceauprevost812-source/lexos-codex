// ─── Modifications ligne par ligne ──────────────────────────────────────────
// Au lieu de réécrire tout le fichier, LEXOS envoie des blocs « edit » :
//
// ```edit main.py
// <<<<<<< AVANT
// lignes actuelles à remplacer
// =======
// nouvelles lignes
// >>>>>>> APRÈS
// ```
//
// L'app retrouve les lignes AVANT dans le fichier et les remplace par APRÈS.
// AVANT vide = ajouter à la fin du fichier. APRÈS vide = supprimer les lignes.

export interface EditHunk {
  search: string
  replace: string
}

const HUNK_RE = /<{5,}[^\n]*\n([\s\S]*?)\n?={5,}[^\n]*\n([\s\S]*?)\n?>{5,}[^\n]*/g

export function isEditLang(lang: string): boolean {
  return /^(edit|patch|modif|modification)$/i.test(lang.trim())
}

export function parseEdits(code: string): EditHunk[] {
  const out: EditHunk[] = []
  for (const m of code.matchAll(HUNK_RE)) {
    out.push({ search: m[1] ?? '', replace: m[2] ?? '' })
  }
  return out
}

/** Cherche les lignes `search` dans `lines` : exact, puis sans espaces de fin, puis sans indentation. */
function findLines(lines: string[], search: string[]): number {
  const tries: Array<(s: string) => string> = [(s) => s, (s) => s.trimEnd(), (s) => s.trim()]
  for (const norm of tries) {
    const target = search.map(norm)
    for (let i = 0; i + target.length <= lines.length; i++) {
      let ok = true
      for (let j = 0; j < target.length; j++) {
        if (norm(lines[i + j]) !== target[j]) {
          ok = false
          break
        }
      }
      if (ok) return i
    }
  }
  return -1
}

export interface ApplyResult {
  content: string
  applied: number
  failed: number
}

export function applyEdits(content: string, hunks: EditHunk[]): ApplyResult {
  let lines = content.split('\n')
  let applied = 0
  let failed = 0
  for (const h of hunks) {
    const repl = h.replace === '' ? [] : h.replace.split('\n')
    if (!h.search.trim()) {
      // rien à chercher : on ajoute à la fin
      while (lines.length && lines[lines.length - 1] === '') lines.pop()
      lines = [...lines, ...repl, '']
      applied++
      continue
    }
    const search = h.search.split('\n')
    const at = findLines(lines, search)
    if (at === -1) {
      failed++
      continue
    }
    lines = [...lines.slice(0, at), ...repl, ...lines.slice(at + search.length)]
    applied++
  }
  return { content: lines.join('\n'), applied, failed }
}

/** Consigne donnée au modèle pour qu'il modifie les fichiers ligne par ligne. */
export const EDIT_RULE =
  'Pour MODIFIER un fichier qui existe déjà, ne le réécris PAS en entier : envoie seulement les lignes à changer, avec un bloc « edit » :\n' +
  '```edit nom-du-fichier.ext\n<<<<<<< AVANT\nles lignes actuelles, copiées exactement\n=======\nles nouvelles lignes\n>>>>>>> APRÈS\n```\n' +
  'Tu peux mettre plusieurs AVANT/APRÈS dans le même bloc. AVANT doit être copié mot pour mot du fichier actuel (2 à 3 lignes suffisent pour le repérer). ' +
  'Pour supprimer des lignes, laisse APRÈS vide. Pour ajouter à la fin, laisse AVANT vide. ' +
  'Écris un fichier complet seulement quand c\'est un NOUVEAU fichier.'
