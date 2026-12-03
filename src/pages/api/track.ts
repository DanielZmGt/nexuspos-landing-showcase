import type { APIRoute } from "astro"
import { sanitizeEventoTrack } from "@/lib/track-sanitize"
import { limitar, ipDeRequest, claveIpLimite } from "@/lib/ratelimit"
import { clienteParaDescarga } from "@/lib/track-sanitize"

export const prerender = false

// Recibe el beacon del sitio (mismo origen), agrega geo (headers de Vercel) y el
// tipo de dispositivo, y lo reenvía al worker con el secreto compartido. El worker
// es el único que escribe la BD; aquí no hay credenciales de Postgres.
//
// M3: antes se hacía `{...payload}` con el cuerpo crudo del cliente, así que el
// endpoint era un relay abierto para forjar filas de `landing_eventos` con el
// secreto de confianza. Ahora: mismo origen + rate-limit + lista blanca de campos.
const WORKER = process.env.WORKER_ENDPOINT || "https://worker.example.com" // [showcase] host real redactado
const SECRET = process.env.TRACK_SECRET || ""

function device(ua: string): "desktop" | "mobile" | "tablet" {
  if (/tablet|ipad/i.test(ua)) return "tablet"
  if (/mobi|android|iphone/i.test(ua)) return "mobile"
  return "desktop"
}
const dec = (v: string) => { try { return decodeURIComponent(v) } catch { return v } }

export const POST: APIRoute = async ({ request }) => {
  // Mismo origen: el beacon siempre viene de la propia página. Sin esto el
  // endpoint es un relay anónimo hacia el worker.
  const origin = request.headers.get("origin")
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(request.url).host) {
        return new Response(null, { status: 204 }) // se descarta en silencio
      }
    } catch {
      return new Response(null, { status: 204 })
    }
  }

  // Tope anti-abuso: la analítica no necesita ráfagas altas por IP.
  if (!limitar(`track:${claveIpLimite(ipDeRequest(request))}`, 60, 60_000)) {
    return new Response(null, { status: 204 })
  }

  let payload: unknown
  try { payload = await request.json() } catch { /* body vacío */ }

  const limpio = sanitizeEventoTrack(payload)
  if (!limpio) return new Response(null, { status: 204 })

  const ua = request.headers.get("user-agent") ?? ""
  const body = {
    ...limpio,
    country: request.headers.get("x-vercel-ip-country") ?? "",
    city: dec(request.headers.get("x-vercel-ip-city") ?? ""),
    device: device(ua),
    // IP y UA solo para las descargas (el worker además las descarta en cualquier otro
    // evento): enlazan el clic con la ejecución de Instalar-Nexus.exe y la activación.
    // Las pone el servidor, después del saneo: el navegador no las puede dictar.
    ...clienteParaDescarga(limpio.evento, request.headers, ua),
  }

  // Fire-and-forget hacia el worker; el visitante nunca espera ni ve errores.
  if (SECRET) {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 2000)
    try {
      await fetch(`${WORKER}/track`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-track-secret": SECRET },
        body: JSON.stringify(body),
        signal: ctl.signal,
      })
    } catch { /* silencioso */ } finally { clearTimeout(t) }
  }
  return new Response(null, { status: 204 })
}
