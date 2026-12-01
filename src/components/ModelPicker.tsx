import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Cpu } from 'lucide-react'
import { formatSize, type LocalModel } from '@/lib/engine'

/**
 * Sélecteur rapide de modèle local (en-tête du chat / du studio).
 * Bouton compact + liste déroulante avec recherche, taille et paramètres.
 */
export default function ModelPicker({
  models,
  value,
  onChange,
}: {
  models: LocalModel[]
  value: string
  onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const filtered = query.trim()
    ? models.filter((m) => m.id.toLowerCase().includes(query.toLowerCase()))
    : models

  const display = value || (models[0]?.id ?? 'aucun modèle')

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => {
          setOpen((o) => !o)
          setQuery('')
        }}
        title="Choisir le modèle local"
        className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition-all duration-200 ${
          open
            ? 'border-[#ff6a00]/60 bg-[#ff6a00]/10 text-[#ff8534] shadow-[0_0_14px_rgba(255,106,0,.2)]'
            : 'border-[#2a2a33] bg-[#101014] text-[#c9c7d1] hover:border-[#ff6a00]/40 hover:text-white'
        }`}
      >
        <Cpu size={12} className={open ? 'text-[#ff6a00]' : 'text-[#6b6975]'} />
        <span className="max-w-[180px] truncate">{display}</span>
        <ChevronDown size={12} className="text-[#6b6975]" />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-1.5 w-80 overflow-hidden rounded-xl border border-[#ff6a00]/25 bg-[#0d0d11] shadow-[0_8px_40px_rgba(0,0,0,.7),0_0_24px_rgba(255,106,0,.12)]">
          <div className="border-b border-[#1c1c24] p-2">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrer les modèles…"
              className="w-full rounded-lg border border-[#2a2a33] bg-[#0c0c0f] px-3 py-1.5 font-mono text-xs text-white placeholder-[#6b6975] outline-none focus:border-[#ff6a00]/60"
            />
          </div>
          <div className="max-h-72 overflow-y-auto p-1.5">
            {filtered.length === 0 && (
              <p className="px-3 py-4 text-center text-xs text-[#6b6975]">Aucun modèle ne correspond</p>
            )}
            {filtered.map((m) => {
              const active = m.id === display
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    onChange(m.id)
                    setOpen(false)
                  }}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors duration-150 ${
                    active ? 'bg-[#ff6a00]/12' : 'hover:bg-white/5'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      active ? 'border-[#ff6a00] bg-[#ff6a00]/20' : 'border-[#3a3a45]'
                    }`}
                  >
                    {active && <Check size={10} className="text-[#ff6a00]" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-mono text-xs ${active ? 'text-white' : 'text-[#c9c7d1]'}`}>
                      {m.id}
                    </span>
                    <span className="block text-[10px] text-[#6b6975]">
                      {[m.params, formatSize(m.size)].filter(Boolean).join(' · ') || 'modèle local'}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
