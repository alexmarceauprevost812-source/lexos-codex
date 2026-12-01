import { useState } from 'react'
import { Check, Cpu, PlugZap, RefreshCw, Settings2 } from 'lucide-react'
import { testConnection, type EngineInfo, type EngineSettings } from '@/lib/engine'

export default function SettingsView({
  settings,
  onChange,
}: {
  settings: EngineSettings
  onChange: (s: EngineSettings) => void
}) {
  const [info, setInfo] = useState<EngineInfo | null>(null)
  const [testing, setTesting] = useState(false)

  const set = (patch: Partial<EngineSettings>) => onChange({ ...settings, ...patch })

  const test = async () => {
    setTesting(true)
    setInfo(await testConnection(settings))
    setTesting(false)
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-[#1c1c24] px-6 py-3">
        <Settings2 size={18} className="text-[#ff6a00]" />
        <h1 className="text-sm font-semibold tracking-wide text-white">Paramètres du moteur</h1>
      </header>

      <div className="panel-grid flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-2xl space-y-6">
          {/* Connexion */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <PlugZap size={15} className="text-[#ff6a00]" /> Connexion locale
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9c9aa6]">
              LEXOS parle à un serveur compatible OpenAI sur ta machine. Aucune donnée ne quitte ton
              poste. Laisse le champ clé vide pour Ollama.
            </p>
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              URL du moteur
            </label>
            <input
              value={settings.baseUrl}
              onChange={(e) => set({ baseUrl: e.target.value })}
              spellCheck={false}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="http://localhost:11434/v1"
            />
            <div className="mt-2 flex gap-2">
              {[
                { label: 'Ollama · 11434', url: 'http://localhost:11434/v1' },
                { label: 'LM Studio · 1234', url: 'http://localhost:1234/v1' },
              ].map((p) => (
                <button
                  key={p.url}
                  onClick={() => set({ baseUrl: p.url })}
                  className="cursor-pointer rounded-full border border-[#2a2a33] bg-[#101014] px-3 py-1.5 text-xs text-[#9c9aa6] transition-all duration-200 hover:border-[#ff6a00]/50 hover:text-[#ff8534]"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Clé API <span className="normal-case text-[#6b6975]">(optionnel)</span>
            </label>
            <input
              type="password"
              value={settings.apiKey}
              onChange={(e) => set({ apiKey: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="—"
            />
            <button
              onClick={() => void test()}
              disabled={testing}
              className="neon-btn mt-4 flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:brightness-110 disabled:opacity-50"
            >
              {testing ? <RefreshCw size={15} className="animate-spin" /> : <PlugZap size={15} />}
              Tester la connexion
            </button>
            {info && (
              <div
                className={`mt-3 rounded-xl border px-4 py-3 text-sm ${
                  info.ok
                    ? 'border-[#ff6a00]/40 bg-[#ff6a00]/10 text-[#ffb27a]'
                    : 'border-red-500/40 bg-red-500/10 text-red-300'
                }`}
              >
                {info.ok ? (
                  <p className="flex items-center gap-2">
                    <Check size={14} /> Moteur en ligne — {info.models.length} modèle
                    {info.models.length > 1 ? 's' : ''} détecté{info.models.length > 1 ? 's' : ''}.
                  </p>
                ) : (
                  <p>Moteur injoignable : {info.error}. L'application fonctionne en mode démo.</p>
                )}
                {info.ok && info.models.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {info.models.slice(0, 12).map((m) => (
                      <button
                        key={m}
                        onClick={() => set({ model: m })}
                        className="cursor-pointer rounded-full border border-[#ff6a00]/30 bg-black/30 px-2.5 py-1 font-mono text-[11px] text-[#ffb27a] transition-colors duration-200 hover:bg-[#ff6a00]/20"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Modèle */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu size={15} className="text-[#ff6a00]" /> Modèle
            </h2>
            <label className="mt-4 block text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Nom du modèle
            </label>
            <input
              value={settings.model}
              onChange={(e) => set({ model: e.target.value })}
              spellCheck={false}
              className="mt-1.5 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60"
              placeholder="ex : qwen2.5-coder:7b, llama3.1:8b…"
            />
            <label className="mt-4 flex items-center justify-between text-xs font-medium uppercase tracking-widest text-[#6b6975]">
              Température <span className="font-mono text-[#ff8534]">{settings.temperature.toFixed(2)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={settings.temperature}
              onChange={(e) => set({ temperature: Number(e.target.value) })}
              className="mt-2 w-full accent-[#ff6a00]"
            />
          </section>

          {/* Aide */}
          <section className="rounded-2xl border border-[#23232b] bg-[#101014]/80 p-5 text-xs leading-relaxed text-[#9c9aa6]">
            <h2 className="text-sm font-semibold text-white">Démarrer un moteur local</h2>
            <ol className="mt-2 list-decimal list-inside space-y-1">
              <li>Installe <span className="font-mono text-[#ffb27a]">Ollama</span> (ollama.com) ou <span className="font-mono text-[#ffb27a]">LM Studio</span></li>
              <li>Télécharge un modèle : <span className="font-mono text-[#ffb27a]">ollama pull qwen2.5-coder:7b</span></li>
              <li>Lance le serveur, puis reviens ici et clique « Tester la connexion »</li>
            </ol>
          </section>
        </div>
      </div>
    </div>
  )
}
