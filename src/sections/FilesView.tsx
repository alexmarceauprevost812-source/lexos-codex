import { useState } from 'react'
import { Eraser, FileCode2, FolderOpen, Github, Loader2 } from 'lucide-react'
import FileViewer from '@/components/FileViewer'
import type { FileRecord } from '@/lib/files'
import { pushAllToGithub } from '@/lib/web'

// ─── Vue Fichiers ────────────────────────────────────────────────────────────
// Les fichiers produits par le chat / le studio s'accumulent ici.
// Un clic ouvre le panneau de code animé (glissé depuis la droite).

export default function FilesView({
  files,
  onDelete,
  githubToken,
  githubRepo,
}: {
  files: FileRecord[]
  onDelete: (id: string) => void
  githubToken: string
  githubRepo: string
}) {
  const [openFile, setOpenFile] = useState<FileRecord | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)

  // ─── Push global vers GitHub ─────────────────────────────────────────────
  const [pushState, setPushState] = useState<
    | { kind: 'idle' }
    | { kind: 'running'; done: number; total: number; current: string }
    | { kind: 'done'; pushed: number; failed: { name: string; error: string }[] }
  >({ kind: 'idle' })

  const pushAll = async () => {
    if (!githubToken || !githubRepo || files.length === 0 || pushState.kind === 'running') return
    setPushState({ kind: 'running', done: 0, total: files.length, current: files[0].name })
    const result = await pushAllToGithub(githubRepo, files, githubToken, (done, total, current) =>
      setPushState({ kind: 'running', done, total, current })
    )
    setPushState({ kind: 'done', pushed: result.pushed.length, failed: result.failed })
  }

  const open = (f: FileRecord) => {
    setOpenFile(f)
    // double rAF : la transition CSS se déclenche proprement
    requestAnimationFrame(() => requestAnimationFrame(() => setPanelOpen(true)))
  }

  // ─── Doublons : détecter et nettoyer (même contenu = doublon) ────────────
  const hasDuplicates =
    files.length > 0 &&
    new Set(files.map((f) => f.content)).size < files.length

  const cleanDuplicates = () => {
    const seen = new Set<string>()
    const keep = new Set<string>()
    // garder le fichier le plus ancien de chaque contenu
    for (const f of [...files].sort((a, b) => a.createdAt - b.createdAt)) {
      if (seen.has(f.content)) continue
      seen.add(f.content)
      keep.add(f.id)
    }
    files.filter((f) => !keep.has(f.id)).forEach((f) => onDelete(f.id))
  }

  const close = () => {
    setPanelOpen(false)
    window.setTimeout(() => setOpenFile(null), 280)
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[#1c1c24] px-6 py-3">
        <div className="flex items-center gap-3">
          <FolderOpen size={18} className="text-[#ff6a00]" />
          <h1 className="text-sm font-semibold tracking-wide text-white">Fichiers</h1>
          <span className="rounded-full border border-[#2a2a33] bg-[#16161c] px-2 py-0.5 text-[11px] text-[#9c9aa6]">
            {files.length} fichier{files.length > 1 ? 's' : ''}
          </span>
        </div>
        {files.length > 0 && (
          <div className="flex items-center gap-2">
            {hasDuplicates && (
              <button
                onClick={cleanDuplicates}
                title="Supprimer les fichiers dont le contenu est identique à un autre"
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#2a2a33] bg-[#16161c] px-3 py-1.5 text-[11px] font-medium text-[#9c9aa6] transition-colors duration-200 hover:border-[#ff6a00]/40 hover:text-[#ff8534]"
              >
                <Eraser size={13} />
                Nettoyer les doublons
              </button>
            )}
            <button
              onClick={() => void pushAll()}
              disabled={!githubToken || !githubRepo || pushState.kind === 'running'}
              title={
                !githubToken || !githubRepo
                  ? 'Renseigne le token et le dépôt dans Paramètres'
                  : `Pousser tous les fichiers sur ${githubRepo}`
              }
              className="neon-btn flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              {pushState.kind === 'running' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Github size={13} />
              )}
              {pushState.kind === 'running'
                ? `${pushState.done}/${pushState.total}…`
                : 'Tout pousser sur GitHub'}
            </button>
          </div>
        )}
      </header>

      {/* Barre de progression / résultat du push global */}
      {pushState.kind === 'running' && (
        <div className="border-b border-[#1c1c24] bg-[#101014] px-6 py-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1c1c24]">
            <div
              className="h-full rounded-full bg-[#ff6a00] shadow-[0_0_10px_rgba(255,106,0,.7)] transition-all duration-300"
              style={{ width: `${(pushState.done / pushState.total) * 100}%` }}
            />
          </div>
          <p className="mt-1 truncate font-mono text-[10px] text-[#9c9aa6]">
            Envoi de {pushState.current}… ({pushState.done}/{pushState.total})
          </p>
        </div>
      )}
      {pushState.kind === 'done' && (
        <button
          onClick={() => setPushState({ kind: 'idle' })}
          title="Fermer"
          className={`border-b px-6 py-2 text-left text-[11px] transition-colors duration-150 ${
            pushState.failed.length === 0
              ? 'cursor-pointer border-[#1c1c24] bg-[#4ade80]/5 text-[#4ade80] hover:bg-[#4ade80]/10'
              : 'cursor-pointer border-[#1c1c24] bg-red-500/5 text-red-300 hover:bg-red-500/10'
          }`}
        >
          {pushState.failed.length === 0 ? (
            <>✓ {pushState.pushed} fichier{pushState.pushed > 1 ? 's' : ''} envoyé{pushState.pushed > 1 ? 's' : ''} sur github.com/{githubRepo}</>
          ) : (
            <>
              ⚠ {pushState.pushed} envoyé{pushState.pushed > 1 ? 's' : ''}, {pushState.failed.length} en échec :
              {' '}{pushState.failed.map((f) => `${f.name} (${f.error})`).join(' · ')}
            </>
          )}
        </button>
      )}

      <div className="panel-grid flex-1 overflow-y-auto px-6 py-6">
        {files.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <FileCode2 size={32} className="text-[#3a3a45]" />
            <p className="text-sm font-medium text-[#c9c7d1]">Aucun fichier pour l'instant</p>
            <p className="max-w-sm text-xs leading-relaxed text-[#6b6975]">
              Le code généré dans le Chat ou dans le Studio apparaît ici automatiquement.
            </p>
          </div>
        ) : (
          <div className="grid max-w-4xl grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {files.map((f) => (
              <button
                key={f.id}
                onClick={() => open(f)}
                className="group cursor-pointer rounded-xl border border-[#23232b] bg-[#101014]/80 p-4 text-left transition-all duration-200 hover:border-[#ff6a00]/50 hover:bg-[#161014] hover:shadow-[0_0_20px_rgba(255,106,0,.12)]"
              >
                <div className="flex items-start justify-between">
                  <FileCode2 size={18} className="text-[#ff8534]" />
                  <span className="rounded bg-[#ff6a00]/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#ff8534]">
                    {f.lang}
                  </span>
                </div>
                <p className="mt-3 truncate font-mono text-sm font-medium text-white">{f.name}</p>
                <p className="mt-1 text-[11px] text-[#6b6975]">
                  {f.source === 'chat' ? 'Depuis le chat' : f.source === 'studio' ? 'Depuis le studio' : 'Manuel'}
                  {' · '}
                  {new Date(f.createdAt).toLocaleString('fr-FR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                  {' · '}
                  {f.content.length} car.
                </p>
              </button>
            ))}
          </div>
        )}
      </div>

      <FileViewer
        file={openFile}
        panelOpen={panelOpen}
        onClose={close}
        onDelete={onDelete}
        githubToken={githubToken}
        githubRepo={githubRepo}
      />
    </div>
  )
}
