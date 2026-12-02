// ─── Aperçu Studio (chat) ────────────────────────────────────────────────────
// Assemble un document HTML complet à partir des blocs de code du dernier
// message de l'assistant : base HTML + <style> CSS injecté + <script> JS
// injecté avant </body>. Retourne null si rien n'est affichable.

export interface PreviewBlock {
  lang: string
  code: string
}

const norm = (l: string) => l.toLowerCase().trim()

export function buildPreviewDoc(blocks: PreviewBlock[]): string | null {
  const htmlBlock = blocks.find((b) => /^(html|htm)$/.test(norm(b.lang)))
  if (!htmlBlock) return null
  let doc = htmlBlock.code.trim()

  const css = blocks
    .filter((b) => norm(b.lang) === 'css')
    .map((b) => b.code)
    .join('\n\n')
  const js = blocks
    .filter((b) => /^(js|javascript)$/.test(norm(b.lang)))
    .map((b) => b.code)
    .join('\n\n')

  if (css.trim()) {
    const tag = `<style>\n${css}\n</style>`
    doc = doc.includes('</head>')
      ? doc.replace('</head>', `  ${tag}\n</head>`)
      : `${tag}\n${doc}`
  }
  if (js.trim()) {
    const tag = `<script>\n${js}\n</script>`
    doc = doc.includes('</body>')
      ? doc.replace('</body>', `  ${tag}\n</body>`)
      : `${doc}\n${tag}`
  }
  return doc
}
