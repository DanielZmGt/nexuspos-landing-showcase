import { ipVisitanteConfiable } from "@/lib/operador"

// Saneo del beacon de analítica antes de reenviarlo al worker (M3). El worker
// escribe `landing_eventos` confiando en el secreto compartido, así que el
// navegador NO puede dictar campos arbitrarios: se conserva solo una lista blanca,
// con topes de longitud, y `country/city/device` los pone el servidor (no acá).

const CAMPOS_STR = ["evento", "session", "path", "referrer", "utm_source", "utm_medium", "utm_campaign"] as const
const MAX_STR = 512
const MAX_META_BYTES = 1024

// Campos que son una URL o una ruta: se guardan sin query ni fragmento. Ahí viajan
// credenciales — el código de equipo de `/claim-pos?codigo=…`, que basta para
// vincular un POS a una cuenta — y tokens de auth (`#access_token=…`). Ningún
// evento de analítica necesita más que el origen y la ruta.
const CAMPOS_URL = new Set<string>(["path", "referrer"])

export function sinQueryNiFragmento(v: string): string {
  const corte = v.search(/[?#]/)
  return corte === -1 ? v : v.slice(0, corte)
}

export type EventoTrack = {
  evento: string
  session?: string
  path?: string
  referrer?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  meta?: Record<string, unknown>
}

// Eventos de descarga: los únicos que llevan IP y UA al worker (que aplica la misma lista,
// EVENTOS_CON_CLIENTE en el backend del operador). La IP sale solo de
// x-vercel-forwarded-for, la cabecera de la plataforma (ver ipVisitanteConfiable).
export const EVENTOS_CON_CLIENTE: ReadonlySet<string> = new Set(["descarga_instalador_web", "descarga"])

export function clienteParaDescarga(evento: string, h: Headers, ua: string): { ip?: string; ua?: string } {
  if (!EVENTOS_CON_CLIENTE.has(evento)) return {}
  const out: { ip?: string; ua?: string } = {}
  const ip = ipVisitanteConfiable(h)
  if (ip) out.ip = ip
  const u = ua.trim().slice(0, 256)
  if (u) out.ua = u
  return out
}

export function sanitizeEventoTrack(raw: unknown): EventoTrack | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>

  const evento = typeof p.evento === "string" ? p.evento.trim() : ""
  if (!evento) return null

  const out: EventoTrack = { evento: evento.slice(0, 64) }
  for (const k of CAMPOS_STR) {
    if (k === "evento") continue
    const v = p[k]
    if (typeof v !== "string") continue
    const limpio = (CAMPOS_URL.has(k) ? sinQueryNiFragmento(v.trim()) : v.trim()).slice(0, MAX_STR)
    if (limpio) out[k] = limpio
  }

  // meta: objeto plano y chico, o nada.
  if (p.meta && typeof p.meta === "object" && !Array.isArray(p.meta)) {
    try {
      const s = JSON.stringify(p.meta)
      if (s.length <= MAX_META_BYTES) out.meta = p.meta as Record<string, unknown>
    } catch {
      /* meta con referencias cíclicas → se descarta */
    }
  }
  return out
}
