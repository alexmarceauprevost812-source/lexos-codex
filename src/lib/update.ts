// ─── Système de mises à jour ─────────────────────────────────────────────────
// Compare le commit compilé dans le bundle avec le dernier commit du dépôt
// GitHub public. L'app ne se met pas à jour toute seule : elle détecte, affiche
// la nouveauté et donne la commande à coller dans le terminal.

export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'
export const COMMIT_SHA: string = typeof __COMMIT_SHA__ !== 'undefined' ? __COMMIT_SHA__ : 'dev'

const REPO = 'alexmarceauprevost812-source/lexos-codex'

export interface UpdateInfo {
  ok: boolean
  upToDate: boolean
  currentSha: string
  remoteSha: string
  remoteMessage: string
  remoteDate: string
  error?: string
}

export async function checkForUpdate(): Promise<UpdateInfo> {
  const base: UpdateInfo = {
    ok: false,
    upToDate: true,
    currentSha: COMMIT_SHA,
    remoteSha: '',
    remoteMessage: '',
    remoteDate: '',
  }
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, {
      headers: { Accept: 'application/vnd.github+json' },
    })
    if (!res.ok) return { ...base, error: `GitHub a répondu HTTP ${res.status}` }
    const data = (await res.json()) as {
      sha?: string
      commit?: { message?: string; committer?: { date?: string } }
    }
    const remoteSha = (data.sha ?? '').slice(0, 7)
    const remoteMessage = (data.commit?.message ?? '').split('\n')[0]
    const remoteDate = data.commit?.committer?.date ?? ''
    if (!remoteSha) return { ...base, error: 'Réponse GitHub inattendue' }
    return {
      ok: true,
      upToDate: remoteSha === COMMIT_SHA,
      currentSha: COMMIT_SHA,
      remoteSha,
      remoteMessage,
      remoteDate,
    }
  } catch (e) {
    return { ...base, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Commande à coller dans un terminal pour mettre à jour l'installation. */
export const UPDATE_COMMAND = 'cd $env:USERPROFILE\\lexos-codex; git pull; .\\install.bat'
