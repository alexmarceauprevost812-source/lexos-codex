import { useCallback, useEffect, useState } from 'react'
import { Download, FolderOpen, MessageCircle, MessageSquareCode, MonitorPlay, PanelLeftClose, PanelLeftOpen, Settings2 } from 'lucide-react'
import ChatView from '@/sections/ChatView'
import TypeText from '@/components/TypeText'
import StudioView from '@/sections/StudioView'
import FilesView from '@/sections/FilesView'
import SettingsView from '@/sections/SettingsView'
import { fetchLocalModels, loadSettings, saveSettings, testConnection, type EngineSettings, type LocalModel } from '@/lib/engine'
import { loadFiles, persistFiles, upsertFile, type FileRecord } from '@/lib/files'
import { APP_VERSION, COMMIT_SHA } from '@/lib/update'

type View = 'chat' | 'codex' | 'studio' | 'files' | 'settings'

const NAV: Array<{ id: View; label: string; icon: typeof MonitorPlay }> = [
  { id: 'chat', label: 'Chat', icon: MessageCircle },
  { id: 'codex', label: 'Codex Chat', icon: MessageSquareCode },
  { id: 'studio', label: 'Studio', icon: MonitorPlay },
  { id: 'files', label: 'Fichiers', icon: FolderOpen },
  { id: 'settings', label: 'Paramètres', icon: Settings2 },
]

export default function App() {
  const [view, setView] = useState<View>('chat')
  const [settings, setSettings] = useState<EngineSettings>(loadSettings)
  const [engineOnline, setEngineOnline] = useState(false)
  const [modelCount, setModelCount] = useState(0)
  const [models, setModels] = useState<LocalModel[]>([])
  const [files, setFiles] = useState<FileRecord[]>(loadFiles)

  useEffect(() => {
    persistFiles(files)
  }, [files])

  useEffect(() => {
    saveSettings(settings)
  }, [settings])

  const checkEngine = useCallback(async () => {
    const [info, list] = await Promise.all([testConnection(settings), fetchLocalModels(settings)])
    setEngineOnline(info.ok)
    setModelCount(info.models.length)
    setModels(list)
    // Si aucun modèle configuré, prends le premier disponible sur le moteur local
    if (info.ok && info.models.length > 0 && !settings.model) {
      setSettings((prev) => ({ ...prev, model: info.models[0] }))
    }
  }, [settings])

  useEffect(() => {
    void checkEngine()
    const t = window.setInterval(() => void checkEngine(), 20000)
    return () => window.clearInterval(t)
  }, [checkEngine])

  const saveFile = useCallback((f: Omit<FileRecord, 'id' | 'createdAt'>) => {
    setFiles((prev) => upsertFile(prev, f))
  }, [])

  const changeModel = useCallback((id: string) => {
    setSettings((prev) => ({ ...prev, model: id }))
  }, [])

  // Installation PWA : capte l'événement du navigateur pour proposer l'installation
  const [installEvt, setInstallEvt] = useState<{ prompt: () => Promise<void> } | null>(null)
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setInstallEvt(e as unknown as { prompt: () => Promise<void> })
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  const installApp = async () => {
    if (!installEvt) return
    await installEvt.prompt()
    setInstallEvt(null)
  }

  // Menu latéral repliable (mémorisé)
  const [navOpen, setNavOpen] = useState(() => localStorage.getItem('lexos-nav') !== 'closed')
  const toggleNav = () => {
    setNavOpen((prev) => {
      localStorage.setItem('lexos-nav', prev ? 'closed' : 'open')
      return !prev
    })
  }

  return (
    <div className="flex h-screen min-h-0 bg-[#0a0a0c] text-[#f4f2ee]">
      {/* ─── Barre latérale ─── */}
      <aside
        className={`flex shrink-0 flex-col overflow-hidden border-r border-[#1c1c24] bg-[#0d0d11] transition-[width] duration-300 ease-in-out ${
          navOpen ? 'w-60' : 'w-16'
        }`}
      >
        <div className={`flex items-center gap-2.5 border-b border-[#1c1c24] py-4 ${navOpen ? 'px-5' : 'justify-center px-0'}`}>
          <img
            src="/icon-192.png"
            alt="LEXOS"
            className="h-9 w-9 shrink-0 rounded-xl border border-[#ff6a00]/50 shadow-[0_0_18px_rgba(255,106,0,.35)]"
          />
          {navOpen && (
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-wide text-white">
                LEXOS<span className="text-[#ff6a00]">·</span>CODEX
              </p>
              <p className="text-[10px] uppercase tracking-widest text-[#6b6975]">moteur IA local</p>
            </div>
          )}
        </div>

        {/* Bouton replier / déplier */}
        <div className={`border-b border-[#1c1c24] p-2 ${navOpen ? '' : 'flex justify-center'}`}>
          <button
            onClick={toggleNav}
            title={navOpen ? 'Replier le menu' : 'Déplier le menu'}
            className={`flex cursor-pointer items-center gap-2 rounded-lg text-[11px] font-medium text-[#9c9aa6] transition-colors duration-200 hover:bg-[#ff6a00]/10 hover:text-[#ff8534] ${navOpen ? 'w-full px-3 py-1.5' : 'h-8 w-8 justify-center'}`}
          >
            {navOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
            {navOpen && 'Replier'}
          </button>
        </div>

        <nav className={`flex-1 space-y-1 p-3 ${navOpen ? '' : 'flex flex-col items-center'}`}>
          {NAV.map(({ id, label, icon: Icon }, idx) => (
            <button
              key={id}
              onClick={() => setView(id)}
              title={navOpen ? undefined : label}
              className={`relative flex cursor-pointer items-center gap-3 rounded-xl text-sm transition-all duration-200 ${navOpen ? 'w-full px-4 py-2.5' : 'h-10 w-10 justify-center'} ${
                view === id
                  ? 'bg-[#ff6a00]/10 font-semibold text-white'
                  : 'text-[#9c9aa6] hover:bg-white/5 hover:text-white'
              }`}
            >
              {view === id && (
                <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-[#ff6a00] shadow-[0_0_8px_rgba(255,106,0,.8)]" />
              )}
              <Icon size={16} className={`shrink-0 ${view === id ? 'text-[#ff6a00]' : ''}`} />
              {navOpen && <TypeText text={label} startDelay={idx * 150} className="truncate" />}
              {navOpen && id === 'files' && files.length > 0 && (
                <span className="ml-auto rounded-full bg-[#ff6a00]/15 px-2 py-0.5 font-mono text-[10px] text-[#ff8534]">
                  {files.length}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* État du moteur */}
        <div className={`rounded-xl border border-[#23232b] bg-[#101014] p-3 ${navOpen ? 'm-3' : 'm-2 flex flex-col items-center'}`}>
          <div className={`flex items-center gap-2 ${navOpen ? '' : 'flex-col'}`}>
            <span className={`status-dot ${engineOnline ? 'online' : 'offline'}`} />
            {navOpen && (
              <p className="text-xs font-semibold text-white">
                {engineOnline ? 'Moteur local en ligne' : 'Mode démo'}
              </p>
            )}
          </div>
          {navOpen && (
            <>
              <p className="mt-1 truncate font-mono text-[10px] text-[#6b6975]" title={settings.baseUrl}>
                {settings.baseUrl}
              </p>
              {engineOnline && (
                <p className="mt-0.5 text-[10px] text-[#ff8534]">{modelCount} modèle{modelCount > 1 ? 's' : ''}</p>
              )}
            </>
          )}
          {!engineOnline && (
            <button
              onClick={() => setView('settings')}
              title="Configurer le moteur"
              className={`cursor-pointer rounded-lg border border-[#ff6a00]/40 bg-[#ff6a00]/10 font-medium text-[#ff8534] transition-colors duration-200 hover:bg-[#ff6a00]/20 ${navOpen ? 'mt-2 w-full px-2 py-1.5 text-[11px]' : 'mt-2 flex h-8 w-8 items-center justify-center'}`}
            >
              {navOpen ? 'Configurer le moteur' : <Settings2 size={14} />}
            </button>
          )}
          {installEvt && (
            <button
              onClick={() => void installApp()}
              title="Installer l'app"
              className={`neon-btn cursor-pointer items-center justify-center gap-2 rounded-lg font-semibold text-white transition-all duration-200 hover:brightness-110 ${navOpen ? 'mt-2 flex w-full px-2 py-2 text-[11px]' : 'mt-2 flex h-8 w-8'}`}
            >
              <Download size={12} /> {navOpen && "Installer l'app"}
            </button>
          )}
        </div>

        {/* Tagline LEXOS */}
        <div className={`border-t border-[#1c1c24] py-3 ${navOpen ? 'px-5' : 'flex justify-center'}`}>
          {navOpen ? (
            <>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6b6975]">
                LEXOS Terminal Pro
              </p>
              <p className="mt-0.5 text-[9px] uppercase tracking-wider text-[#3f3e49]">
                Développement · Cybersécurité · IA
              </p>
              <p className="mt-1 font-mono text-[9px] text-[#3f3e49]">
                v{APP_VERSION} · {COMMIT_SHA}
              </p>
            </>
          ) : (
            <p className="font-mono text-[9px] text-[#3f3e49]">v{APP_VERSION}</p>
          )}
        </div>
      </aside>

      {/* ─── Vue principale ─── */}
      <main className="min-w-0 flex-1">
        {view === 'chat' && (
          <ChatView
            mode="chat"
            settings={settings}
            engineOnline={engineOnline}
            files={files}
            models={models}
            onModelChange={changeModel}
            onSaveFile={saveFile}
            onDeleteFile={(id) => setFiles((p) => p.filter((f) => f.id !== id))}
          />
        )}
        {view === 'codex' && (
          <ChatView
            mode="codex"
            settings={settings}
            engineOnline={engineOnline}
            files={files}
            models={models}
            onModelChange={changeModel}
            onSaveFile={saveFile}
            onDeleteFile={(id) => setFiles((p) => p.filter((f) => f.id !== id))}
          />
        )}
        {view === 'studio' && (
          <StudioView
            settings={settings}
            engineOnline={engineOnline}
            files={files}
            models={models}
            onModelChange={changeModel}
            onSaveFile={saveFile}
          />
        )}
        {view === 'files' && (
          <FilesView
            files={files}
            onDelete={(id) => setFiles((p) => p.filter((f) => f.id !== id))}
            githubToken={settings.githubToken}
            githubRepo={settings.githubRepo}
          />
        )}
        {view === 'settings' && <SettingsView settings={settings} models={models} onChange={setSettings} />}
      </main>
    </div>
  )
}
