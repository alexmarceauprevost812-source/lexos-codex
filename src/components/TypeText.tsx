// ─── TypeText ────────────────────────────────────────────────────────────────
// Texte qui s'écrit seul, caractère par caractère, avec un curseur néon orange.
// Respecte prefers-reduced-motion (texte affiché directement).

import { useEffect, useState } from 'react'

const reduceMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function TypeText({
  text,
  speed = 30,
  startDelay = 0,
  caret = true,
  className = '',
}: {
  text: string
  /** Délai entre chaque caractère, en ms. */
  speed?: number
  /** Délai avant le début, en ms (pour enchaîner les lignes). */
  startDelay?: number
  /** Afficher le curseur néon pendant l'écriture. */
  caret?: boolean
  className?: string
}) {
  const [n, setN] = useState(0)

  useEffect(() => {
    if (reduceMotion()) {
      setN(text.length)
      return
    }
    setN(0)
    let i = 0
    let interval: number | undefined
    const timeout = window.setTimeout(() => {
      interval = window.setInterval(() => {
        i += 1
        setN(i)
        if (i >= text.length && interval !== undefined) window.clearInterval(interval)
      }, speed)
    }, startDelay)
    return () => {
      window.clearTimeout(timeout)
      if (interval !== undefined) window.clearInterval(interval)
    }
  }, [text, speed, startDelay])

  const done = n >= text.length
  return (
    <span className={className}>
      {text.slice(0, n)}
      {!done && caret && <span className="tk-caret" />}
    </span>
  )
}
