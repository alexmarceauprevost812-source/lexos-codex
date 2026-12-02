// ─── Agent LEXOS ─────────────────────────────────────────────────────────────
// Avatar animé de l'assistant : orbe orange néon qui respire, yeux qui
// clignent et regardent autour. État « thinking » plus vif pendant la génération.

export default function AgentAvatar({
  state = 'idle',
  size = 32,
  glow = true,
}: {
  state?: 'idle' | 'thinking'
  size?: number
  glow?: boolean
}) {
  return (
    <span
      className={`aa-root inline-block ${state === 'thinking' ? 'aa-thinking' : ''}`}
      style={{ width: size, height: size, ...(glow ? { filter: 'drop-shadow(0 0 8px rgba(255,106,0,.55))' } : {}) }}
      role="img"
      aria-label={state === 'thinking' ? 'LEXOS réfléchit' : 'LEXOS'}
    >
      <svg viewBox="0 0 64 64" width={size} height={size} className="block">
        <defs>
          <radialGradient id="aa-body" cx="38%" cy="32%" r="75%">
            <stop offset="0%" stopColor="#ffd9a3" />
            <stop offset="45%" stopColor="#ff8c2b" />
            <stop offset="100%" stopColor="#d84e00" />
          </radialGradient>
          <radialGradient id="aa-eye" cx="40%" cy="35%" r="80%">
            <stop offset="0%" stopColor="#3d3d46" />
            <stop offset="100%" stopColor="#0b0b0e" />
          </radialGradient>
        </defs>

        {/* corps qui respire */}
        <g className="aa-breathe">
          <ellipse cx="32" cy="33" rx="25" ry="24" fill="url(#aa-body)" />
          <ellipse cx="32" cy="33" rx="25" ry="24" fill="none" stroke="#ffb066" strokeOpacity="0.55" strokeWidth="1.2" />
          {/* reflet supérieur */}
          <ellipse cx="24" cy="19" rx="9" ry="5" fill="#ffffff" opacity="0.28" />
        </g>

        {/* yeux : regard qui circule + clignement */}
        <g className="aa-eyes">
          <g className="aa-look">
            <ellipse cx="24" cy="33" rx="4.6" ry="6" fill="url(#aa-eye)" />
            <ellipse cx="40" cy="33" rx="4.6" ry="6" fill="url(#aa-eye)" />
            <circle cx="25.6" cy="30.6" r="1.5" fill="#ffffff" opacity="0.9" />
            <circle cx="41.6" cy="30.6" r="1.5" fill="#ffffff" opacity="0.9" />
          </g>
        </g>
      </svg>
    </span>
  )
}
