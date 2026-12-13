// ─── Pont LEXOS CODEX ↔ 3-2-1 Action et REA ──────────────────────────────────
// Une page web ne peut pas lancer un programme : ce plugin Vite le fait pour elle.
// Il démarre 3-2-1-action (MCP, stdio) au premier besoin et le rend accessible à
// l'app seulement, sous /action321/. Aucun nouveau port n'est ouvert.
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { Plugin } from 'vite'

const PREFIXE = '/action321/'
const SORTIE = path.join(os.homedir(), 'Videos', '3-2-1-action')
const ENVOIS = path.join(SORTIE, 'lexos-images')
const MAX_CORPS = 25 * 1024 * 1024

/** Seuls outils que l'app peut appeler (pas de micro, pas de clonage de voix). */
const OUTILS = new Set([
  'verifier_configuration',
  'creer_image',
  'retoucher_image',
  'lancer_animation',
  'recuperer_video',
  'arreter_calcul',
  'faire_parler',
  'lister_voix',
])

/** Outils REA permis (lecture seule) : nom montré au modèle → outil REA et ses arguments. */
const OUTILS_REA: Record<string, { outil: string; ouvrir?: boolean; args: (a: Record<string, unknown>) => Record<string, unknown> }> = {
  rea_contenu: { outil: 'inspect_artifact', ouvrir: true, args: () => ({ detail: 'summary' }) },
  rea_protections: { outil: 'inspect_binary_hardening', args: (a) => ({ path: a.path }) },
  rea_imports: { outil: 'inspect_pe_imports', args: (a) => ({ path: a.path }) },
  rea_application: { outil: 'inspect_desktop_application', args: (a) => ({ path: a.path }) },
  rea_fonctions: { outil: 'search_procedures', ouvrir: true, args: (a) => ({ pattern: String(a.recherche ?? '') }) },
  rea_textes: { outil: 'search_strings', ouvrir: true, args: (a) => ({ pattern: String(a.recherche ?? '') }) },
  rea_code: { outil: 'procedure_pseudo_code', ouvrir: true, args: (a) => ({ procedure: String(a.fonction ?? '') }) },
}
const MAX_TEXTE_REA = 5000

/** Retire des réponses REA ce qui ne sert pas au modèle (empreintes, positions, champs vides). */
function alleger(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(alleger)
  if (!v || typeof v !== 'object') return v
  const sortie: Record<string, unknown> = {}
  for (const [cle, valeur] of Object.entries(v)) {
    if (valeur === null || /^(locations?|view|view_digest|offset|hint|ordinal|parent_.*|.*_rva|.*_thunk.*|time_date_stamp|forwarder_chain|next_probe)$/.test(cle)) continue
    sortie[cle] = alleger(valeur)
  }
  return sortie
}

function resumerRea(outil: string, r: ResultatMcp): Reponse {
  const texte = (r.content ?? []).map((c) => c.text ?? '').join('\n')
  let utile: unknown
  try {
    const j = JSON.parse(texte) as Record<string, unknown> & { error?: { message?: string } }
    if (r.isError) return { ok: false, texte: j.error?.message ?? texte.slice(0, 500) }
    utile = j.normalized_result ?? j.result ?? j
  } catch {
    return { ok: !r.isError, texte: texte.slice(0, MAX_TEXTE_REA) }
  }
  let court: string
  const imports = (utile as { imports?: Array<{ name?: string; functions?: Array<{ name?: string }> }> }).imports
  if (outil === 'rea_imports' && Array.isArray(imports)) {
    court = imports.map((d) => `${d.name} : ${(d.functions ?? []).map((f) => f.name ?? '?').join(', ')}`).join('\n') || 'Aucun import.'
  } else {
    court = JSON.stringify(alleger(utile))
  }
  return { ok: true, texte: court.length > MAX_TEXTE_REA ? `${court.slice(0, MAX_TEXTE_REA)}\n… [coupé : ${court.length} caractères au total]` : court }
}

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
}

/** Dossier de 3-2-1-action : variable, puis réglage écrit par le kit, puis dossier habituel. */
function dossierAction(reglages: Reglages): string {
  return process.env.ACTION_321_DIR || reglages.dossier || path.join(os.homedir(), '3-2-1-action-')
}

/** Réglages écrits par le kit (action321.config.json). */
interface Reglages {
  dossier?: string
  ghidra?: string
  java?: string
}

function lireReglages(racine: string): Reglages {
  try {
    return JSON.parse(fs.readFileSync(path.join(racine, 'action321.config.json'), 'utf8').replace(/^\uFEFF/, '')) as Reglages
  } catch {
    return {}
  }
}

/** Ghidra et son Java, donnés à REA seulement (rien n'est changé dans Windows). */
function envGhidra(r: Reglages): Record<string, string> {
  const ghidra = process.env.GHIDRA_INSTALL_DIR || r.ghidra
  if (!ghidra || !fs.existsSync(ghidra)) return {}
  const env: Record<string, string> = { GHIDRA_INSTALL_DIR: ghidra }
  if (r.java && fs.existsSync(r.java)) env.JAVA_HOME = r.java
  return env
}

/** Lanceur de REA, installé avec « npm install -g rea-agents ». */
function lanceurRea(): string {
  if (process.env.REA_LANCEUR) return process.env.REA_LANCEUR
  const global = process.platform === 'win32' ? path.join(process.env.APPDATA ?? '', 'npm') : '/usr/local/lib'
  return path.join(global, 'node_modules', 'rea-agents', 'scripts', 'rea.mjs')
}

interface ResultatMcp {
  isError?: boolean
  content?: Array<{ type: string; text?: string }>
}

/** Petit client MCP : une ligne JSON par message, sur l'entrée/sortie du programme. */
class ClientMcp {
  private enfant: ChildProcess | null = null
  private pret: Promise<void> | null = null
  private attentes = new Map<number, { ok: (v: unknown) => void; non: (e: Error) => void }>()
  private numero = 0
  private nom: string
  private script: string
  private args: string[]
  private env: Record<string, string>

  constructor(nom: string, script: string, args: string[] = [], env: Record<string, string> = {}) {
    this.nom = nom
    this.script = script
    this.args = args
    this.env = env
  }

  installe() {
    return fs.existsSync(this.script)
  }

  private demarrer(): Promise<void> {
    if (this.pret) return this.pret
    if (!this.installe()) {
      return Promise.reject(new Error(`${this.nom} introuvable (${this.script}) : lance kit-action\\installer.bat.`))
    }
    const enfant = spawn(process.execPath, [this.script, ...this.args], {
      cwd: path.dirname(this.script),
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
      env: { ...process.env, ...this.env },
    })
    this.enfant = enfant
    const fini = (raison: string) => {
      if (this.enfant !== enfant) return
      this.enfant = null
      this.pret = null
      for (const a of this.attentes.values()) a.non(new Error(raison))
      this.attentes.clear()
    }
    enfant.on('error', (e) => fini(`${this.nom} n'a pas démarré : ${e.message}`))
    enfant.on('exit', () => fini(`${this.nom} s'est arrêté.`))
    enfant.stdin!.on('error', () => undefined)

    let tampon = ''
    enfant.stdout!.setEncoding('utf8')
    enfant.stdout!.on('data', (morceau: string) => {
      tampon += morceau
      const lignes = tampon.split('\n')
      tampon = lignes.pop() ?? ''
      for (const ligne of lignes) this.recevoir(ligne)
    })

    this.pret = this.demander('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'lexos-codex', version: '1.0.0' },
    }).then(() => this.ecrire({ method: 'notifications/initialized' }))
    return this.pret
  }

  private recevoir(ligne: string) {
    if (!ligne.trim()) return
    let m: { id?: number; method?: string; result?: unknown; error?: { message?: string } }
    try {
      m = JSON.parse(ligne)
    } catch {
      return
    }
    if (m.method) {
      if (m.method === 'ping' && m.id !== undefined) this.ecrire({ id: m.id, result: {} })
      return
    }
    const attente = this.attentes.get(m.id ?? -1)
    if (!attente) return
    this.attentes.delete(m.id!)
    if (m.error) attente.non(new Error(m.error.message ?? `Erreur de ${this.nom}`))
    else attente.ok(m.result)
  }

  private ecrire(message: Record<string, unknown>) {
    this.enfant?.stdin?.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  private demander(method: string, params: unknown): Promise<unknown> {
    const id = ++this.numero
    return new Promise((ok, non) => {
      this.attentes.set(id, { ok, non })
      this.ecrire({ id, method, params })
    })
  }

  async appeler(outil: string, args: Record<string, unknown>): Promise<ResultatMcp> {
    await this.demarrer()
    return (await this.demander('tools/call', { name: outil, arguments: args })) as ResultatMcp
  }

  arreter() {
    // Fermer l'entrée laisse le programme ranger ses affaires (dont ComfyUI) avant de partir.
    this.enfant?.stdin?.end()
  }
}

/** Le fichier est-il bien dans le dossier des créations ? (liens symboliques compris) */
function dansSortie(chemin: string): string | null {
  try {
    const reel = fs.realpathSync(chemin)
    const relatif = path.relative(fs.realpathSync(SORTIE), reel)
    if (!relatif || relatif.startsWith('..') || path.isAbsolute(relatif)) return null
    return reel
  } catch {
    return null
  }
}

async function lireCorps(req: IncomingMessage): Promise<Record<string, unknown>> {
  const morceaux: Buffer[] = []
  let taille = 0
  for await (const m of req) {
    taille += (m as Buffer).length
    if (taille > MAX_CORPS) throw new Error('Envoi trop lourd (25 Mo au plus).')
    morceaux.push(m as Buffer)
  }
  return morceaux.length ? (JSON.parse(Buffer.concat(morceaux).toString('utf8')) as Record<string, unknown>) : {}
}

function repondre(res: ServerResponse, code: number, corps: unknown) {
  res.statusCode = code
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(corps))
}

function envoyerMedia(req: IncomingMessage, res: ServerResponse, demande: string) {
  const fichier = dansSortie(path.resolve(SORTIE, demande))
  const type = fichier ? TYPES[path.extname(fichier).toLowerCase()] : undefined
  if (!fichier || !type) return repondre(res, 404, { erreur: 'Fichier introuvable.' })
  const taille = fs.statSync(fichier).size
  res.setHeader('Content-Type', type)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Accept-Ranges', 'bytes')
  let debut = 0
  let fin = taille - 1
  // « Range » : nécessaire pour avancer dans une vidéo
  const plage = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  if (plage) {
    debut = Number(plage[1])
    if (plage[2]) fin = Math.min(fin, Number(plage[2]))
    if (debut > fin) {
      res.statusCode = 416
      res.setHeader('Content-Range', `bytes */${taille}`)
      return res.end()
    }
    res.statusCode = 206
    res.setHeader('Content-Range', `bytes ${debut}-${fin}/${taille}`)
  }
  res.setHeader('Content-Length', fin - debut + 1)
  fs.createReadStream(fichier, { start: debut, end: fin })
    .on('error', () => res.destroy())
    .pipe(res)
}

type Reponse = { ok: boolean; texte: string }

function creerTraitement(client: ClientMcp, rea: ClientMcp, decompile: boolean) {
  // Une création dure des minutes : l'app reçoit un numéro, puis redemande où c'est rendu.
  const travaux = new Map<string, Promise<Reponse>>()

  // REA garde un seul fichier ouvert : ses demandes passent une à la fois.
  let fileRea: Promise<unknown> = Promise.resolve()
  const analyser = (nom: string, args: Record<string, unknown>): Promise<Reponse> => {
    const { outil, ouvrir, args: preparer } = OUTILS_REA[nom]
    const travail = fileRea.then(async () => {
      if (ouvrir) {
        const o = resumerRea(nom, await rea.appeler('open_binary', { path: args.path }))
        if (!o.ok) return o
      }
      return resumerRea(nom, await rea.appeler(outil, preparer(args)))
    })
    fileRea = travail.catch(() => undefined)
    return travail
  }

  const creer = async (outil: string, args: Record<string, unknown>): Promise<Reponse> => {
    const r = await client.appeler(outil, args)
    return { ok: !r.isError, texte: (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n') }
  }

  const lancer = (demande: Promise<Reponse>) => {
    const id = randomUUID()
    const travail = demande.catch(
      (e: unknown) => ({ ok: false, texte: e instanceof Error ? e.message : String(e) })
    )
    travaux.set(id, travail)
    void travail.then(() => setTimeout(() => travaux.delete(id), 10 * 60_000).unref())
    return id
  }

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith(PREFIXE)) return next()
    const hote = (req.headers.host ?? '').replace(/:\d+$/, '')
    if (hote !== 'localhost' && hote !== '127.0.0.1') return repondre(res, 403, { erreur: 'Accès local seulement.' })
    const route = url.pathname.slice(PREFIXE.length)

    try {
      if (req.method === 'GET' && route === 'media') return envoyerMedia(req, res, url.searchParams.get('f') ?? '')
      // Cet en-tête empêche un autre site ouvert dans le navigateur de lancer des calculs.
      if (req.method !== 'POST' || req.headers['x-lexos-action'] !== '1') {
        return repondre(res, 403, { erreur: 'Requête refusée.' })
      }
      const corps = await lireCorps(req)

      if (route === 'etat') return repondre(res, 200, { installe: client.installe(), rea: rea.installe(), decompile })

      if (route === 'image') {
        const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(corps.data ?? ''))
        if (!m) return repondre(res, 400, { erreur: 'Image non reconnue.' })
        fs.mkdirSync(ENVOIS, { recursive: true })
        const chemin = path.join(ENVOIS, `image-${randomUUID()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`)
        fs.writeFileSync(chemin, Buffer.from(m[2], 'base64'))
        return repondre(res, 200, { chemin })
      }

      if (route === 'appel') {
        const outil = String(corps.outil ?? '')
        if (!OUTILS.has(outil)) return repondre(res, 400, { erreur: `Outil non permis : ${outil}` })
        const args = { ...((corps.arguments as Record<string, unknown> | undefined) ?? {}) }
        delete args.output_path // toujours dans le dossier des créations
        for (const cle of Object.keys(args).filter((c) => c.endsWith('_path'))) {
          const sur = dansSortie(String(args[cle]))
          if (!sur) return repondre(res, 400, { erreur: "Ce fichier n'est pas dans le dossier des créations." })
          args[cle] = sur
        }
        return repondre(res, 200, { id: lancer(creer(outil, args)) })
      }

      if (route === 'rea') {
        const outil = String(corps.outil ?? '')
        if (!Object.hasOwn(OUTILS_REA, outil)) return repondre(res, 400, { erreur: `Outil non permis : ${outil}` })
        const args = (corps.arguments as Record<string, unknown> | undefined) ?? {}
        const cible = String(args.path ?? '')
        // Disques de cet ordinateur seulement : pas de \\\\serveur\\partage
        if (!(process.platform === 'win32' ? /^[A-Za-z]:[\\/]/ : /^\//).test(cible) || !fs.existsSync(cible)) {
          return repondre(res, 400, { erreur: `Fichier introuvable : ${cible}` })
        }
        return repondre(res, 200, { id: lancer(analyser(outil, { ...args, path: path.resolve(cible) })) })
      }

      if (route === 'suite') {
        const travail = travaux.get(String(corps.id ?? ''))
        if (!travail) return repondre(res, 404, { erreur: 'Travail inconnu (LEXOS a peut-être redémarré).' })
        let minuterie: NodeJS.Timeout | undefined
        const patience = new Promise<null>((ok) => {
          minuterie = setTimeout(() => ok(null), 20_000)
        })
        const r = await Promise.race([travail, patience])
        clearTimeout(minuterie)
        if (!r) return repondre(res, 200, { fini: false })
        // Chemins → adresses que la page peut afficher
        const medias = [...new Set([...r.texte.matchAll(/"fichier_local":\s*("(?:[^"\\]|\\.)*")/g)].map((x) => JSON.parse(x[1]) as string))]
          .map((chemin) => ({ chemin, reel: dansSortie(chemin) }))
          .filter((x) => x.reel)
          .map(({ chemin, reel }) => ({
            chemin,
            nom: path.basename(chemin),
            type: (TYPES[path.extname(chemin).toLowerCase()] ?? '').split('/')[0],
            url: `${PREFIXE}media?f=${encodeURIComponent(path.relative(fs.realpathSync(SORTIE), reel!))}`,
          }))
        return repondre(res, 200, { fini: true, ...r, medias })
      }
      return repondre(res, 404, { erreur: 'Adresse inconnue.' })
    } catch (e) {
      if (!res.headersSent) repondre(res, 500, { erreur: e instanceof Error ? e.message : String(e) })
    }
  }
}

export function pontAction(racine: string): Plugin {
  const reglages = lireReglages(racine)
  const ghidra = envGhidra(reglages)
  // Les médias sont lus sur le disque : inutile de les faire passer dans les réponses de 3-2-1 Action.
  const client = new ClientMcp('3-2-1 Action', path.join(dossierAction(reglages), 'dist', 'index.js'), [], {
    SORTIE_VIDEOS: SORTIE,
    IMAGE_DANS_CHAT: 'non',
    VIDEO_DANS_CHAT_MAX_MB: '0',
  })
  const rea = new ClientMcp('REA', lanceurRea(), ['mcp'], ghidra)
  const traitement = creerTraitement(client, rea, 'GHIDRA_INSTALL_DIR' in ghidra)
  const arreter = () => {
    client.arreter()
    rea.arreter()
  }
  return {
    name: 'lexos-pont-3-2-1-action',
    configureServer(serveur) {
      serveur.middlewares.use((req, res, next) => void traitement(req, res, next))
      serveur.httpServer?.on('close', arreter)
    },
    configurePreviewServer(serveur) {
      serveur.middlewares.use((req, res, next) => void traitement(req, res, next))
      serveur.httpServer.on('close', arreter)
    },
  }
}
