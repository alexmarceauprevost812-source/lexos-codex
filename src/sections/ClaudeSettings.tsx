import { useState } from 'react'
import { Check, ExternalLink, Globe, KeyRound, RefreshCw, Sparkles } from 'lucide-react'
import { testConnection, type EngineSettings } from '@/lib/engine'
import { CLAUDE_MODELS } from '@/lib/claude'
import { listGithubRepos } from '@/lib/web'

const card = 'rounded-2xl border border-[#23232b] bg-[#101014]/80 p-4'
const title = 'flex items-center gap-2 text-sm font-semibold text-white'
const field =
  'mt-3 w-full rounded-xl border border-[#2a2a33] bg-[#0c0c0f] px-4 py-2.5 font-mono text-sm text-white outline-none transition-colors duration-200 focus:border-[#ff6a00]/60'
const link = 'inline-flex items-center gap-1 text-[#ff8534] underline underline-offset-2'
const button =
  'neon-btn mt-3 flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40'

type Status = { ok: boolean; msg: string } | null

function StatusLine({ status }: { status: Status }) {
  if (!status) return null
  return (
    <p
      className={`mt-3 rounded-xl border px-3 py-2 text-[13px] ${
        status.ok ? 'border-[#ff6a00]/40 bg-[#ff6a00]/10 text-[#ffb27a]' : 'border-red-500/40 bg-red-500/10 text-red-300'
      }`}
    >
      {status.msg}
    </p>
  )
}

/** Paramètres de l'APK : Claude, recherche web et GitHub. */
export default function ClaudeSettings({
  settings,
  onChange,
}: {
  settings: EngineSettings
  onChange: (s: EngineSettings) => void
}) {
  const set = (patch: Partial<EngineSettings>) => onChange({ ...settings, ...patch })
  const [testing, setTesting] = useState<'claude' | 'github' | null>(null)
  const [claude, setClaude] = useState<Status>(null)
  const [github, setGithub] = useState<Status>(null)

  const testClaude = async () => {
    setTesting('claude')
    const info = await testConnection(settings)
    setClaude(info.ok ? { ok: true, msg: '✓ Claude est branché.' } : { ok: false, msg: info.error ?? 'Erreur' })
    setTesting(null)
  }

  const testGithub = async () => {
    setTesting('github')
    try {
      const repos = await listGithubRepos(settings.githubToken)
      setGithub({ ok: true, msg: `✓ GitHub est branché — ${repos.length === 100 ? '100 dépôts ou plus' : `${repos.length} dépôts`}.` })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setGithub({ ok: false, msg: msg.includes('401') ? 'Token GitHub refusé — vérifie-le.' : msg })
    }
    setTesting(null)
  }

  return (
    <div className="space-y-4 px-4 py-4 text-[13px] leading-relaxed text-[#9c9aa6]">
      <section className={card}>
        <h2 className={title}>
          <KeyRound size={15} className="text-[#ff6a00]" /> Clé Claude
        </h2>
        <p className="mt-2">
          Crée une clé sur{' '}
          <a className={link} href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">
            platform.claude.com <ExternalLink size={11} />
          </a>{' '}
          et colle-la ici. Elle reste sur ton téléphone. L'API se paie à l'usage, à part de l'abonnement Claude.
        </p>
        <input
          type="password"
          aria-label="Clé Claude"
          autoComplete="off"
          value={settings.apiKey}
          onChange={(e) => {
            set({ apiKey: e.target.value })
            setClaude(null)
          }}
          className={field}
          placeholder="sk-ant-…"
        />
        <button onClick={() => void testClaude()} disabled={testing !== null || !settings.apiKey.trim()} className={button}>
          {testing === 'claude' ? <RefreshCw size={15} className="animate-spin" /> : <Check size={15} />} Tester Claude
        </button>
        <StatusLine status={claude} />
      </section>

      <section className={card}>
        <h2 className={title}>
          <Sparkles size={15} className="text-[#ff6a00]" /> Modèle
        </h2>
        <div className="mt-3 space-y-1.5">
          {CLAUDE_MODELS.map((m) => {
            const active = m.id === settings.model
            return (
              <button
                key={m.id}
                onClick={() => set({ model: m.id })}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left ${
                  active ? 'border-[#ff6a00]/60 bg-[#ff6a00]/10' : 'border-[#23232b] bg-[#0c0c0f]'
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    active ? 'border-[#ff6a00] bg-[#ff6a00]/25' : 'border-[#3a3a45]'
                  }`}
                >
                  {active && <Check size={10} className="text-[#ff6a00]" />}
                </span>
                <span>
                  <span className={`block font-mono text-xs ${active ? 'text-white' : 'text-[#c9c7d1]'}`}>{m.id}</span>
                  <span className="block text-[11px] text-[#8a8894]">{m.label}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className={card}>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className={title}>
            <Globe size={15} className="text-[#ff6a00]" /> Recherche web
          </span>
          <input
            type="checkbox"
            checked={settings.webSearch}
            onChange={(e) => set({ webSearch: e.target.checked })}
            className="h-5 w-5 accent-[#ff6a00]"
          />
        </label>
        <p className="mt-2">Claude cherche sur Internet quand il en a besoin et donne ses sources (environ 1 ¢ US par recherche).</p>
      </section>

      <section className={card}>
        <h2 className={title}>
          <span className="text-[#ff6a00]">⌥</span> GitHub <span className="font-normal text-[#8a8894]">(facultatif)</span>
        </h2>
        <p className="mt-2">
          Claude peut voir tes dépôts, lire tes fichiers et en envoyer. Il te demande toujours avant d'envoyer. Crée un token sur{' '}
          <a className={link} href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer">
            github.com <ExternalLink size={11} />
          </a>{' '}
          avec « Contents » à « Read and write ».
        </p>
        <input
          type="password"
          aria-label="Token GitHub"
          autoComplete="off"
          value={settings.githubToken}
          onChange={(e) => {
            set({ githubToken: e.target.value })
            setGithub(null)
          }}
          className={field}
          placeholder="github_pat_…"
        />
        <input
          aria-label="Dépôt par défaut"
          value={settings.githubRepo}
          onChange={(e) => set({ githubRepo: e.target.value })}
          autoCapitalize="none"
          spellCheck={false}
          className={field}
          placeholder="dépôt par défaut : owner/nom"
        />
        <button onClick={() => void testGithub()} disabled={testing !== null || !settings.githubToken.trim()} className={button}>
          {testing === 'github' ? <RefreshCw size={15} className="animate-spin" /> : <Check size={15} />} Tester GitHub
        </button>
        <StatusLine status={github} />
      </section>
    </div>
  )
}
