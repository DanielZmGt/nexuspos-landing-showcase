import { isIP } from "node:net"

// Rate-limit en memoria para endpoints públicos de la landing (chat, track).
// Es BEST-EFFORT: en serverless cada instancia tiene su propio
// Map, así que no es un límite global duro, pero sube la barra al abuso desde una
// sola fuente y es gratis (sin store externo). Para un límite duro haría falta un
// store compartido (KV/Postgres).
//
// OJO (misma clase que el H1 del worker): un Map sin poda crece sin límite y es un
// DoS de memoria. Acá se purga por dos vías: al tocar una clave se recicla su
// ventana vencida, y un barrido global se dispara cuando el Map supera MAX_CLAVES.

type Ventana = { inicio: number; conteo: number }

const CUBOS = new Map<string, Ventana>()
const MAX_CLAVES = 10_000

function barrer(ahora: number): void {
  for (const [k, v] of CUBOS) {
    // una ventana de más de 1h vencida es basura segura de tirar
    if (ahora - v.inicio > 3_600_000) CUBOS.delete(k)
  }
}

/** Devuelve true si la solicitud se permite; false si excede `max` en `ventanaMs`. */
export function limitar(clave: string, max: number, ventanaMs: number): boolean {
  const ahora = Date.now()
  if (CUBOS.size > MAX_CLAVES) barrer(ahora)
  const v = CUBOS.get(clave)
  if (!v || ahora - v.inicio >= ventanaMs) {
    CUBOS.set(clave, { inicio: ahora, conteo: 1 })
    return true
  }
  if (v.conteo >= max) return false
  v.conteo++
  return true
}

/** Solo para pruebas: limpia el estado entre casos. */
export function _resetRateLimit(): void {
  CUBOS.clear()
}

/**
 * IP del cliente desde headers CONFIABLES. En Vercel, `x-vercel-forwarded-for`
 * (o `x-real-ip`) los pone la plataforma y el cliente no puede falsificarlos; el
 * IZQUIERDO de `x-forwarded-for` sí es spoofeable, así que nunca se usa como
 * primera opción (si se cae a él, se toma el extremo derecho, el hop confiable).
 */
export function ipDeRequest(request: Request): string {
  const h = request.headers
  const vercel = h.get("x-vercel-forwarded-for")?.trim()
  if (vercel) return vercel.split(",")[0].trim()
  const real = h.get("x-real-ip")?.trim()
  if (real) return real
  const xff = h.get("x-forwarded-for")
  if (xff) {
    const partes = xff.split(",").map((s) => s.trim()).filter(Boolean)
    if (partes.length) return partes[partes.length - 1] // extremo derecho (confiable)
  }
  return "sin-ip"
}

/**
 * Clave de rate-limit para una IP. Una IPv6 se recorta a su /64 —quien tiene un /64
 * rota direcciones dentro de él y saltaría un límite por /128— y una IPv4 mapeada en
 * IPv6 vuelve a IPv4. Lo que no es IP pasa tal cual. Misma regla que `claveIpLimite`
 * del operador (backend del operador): un cliente no debe valer distinto
 * de un lado y del otro. Solo para CLAVES: lo que se registra sigue siendo la IP entera.
 */
export function claveIpLimite(ip: string): string {
  const crudo = ip.trim()
  const sinZona = crudo.split("%")[0]
  const fam = isIP(sinZona)
  if (fam === 4) return sinZona
  if (fam !== 6) return crudo
  const grupos = expandirIpv6(sinZona.toLowerCase())
  const mapeada = grupos.slice(0, 5).every((g) => g === 0) && grupos[5] === 0xffff
  if (mapeada) {
    return [grupos[6] >> 8, grupos[6] & 0xff, grupos[7] >> 8, grupos[7] & 0xff].join(".")
  }
  return grupos.slice(0, 4).map((g) => g.toString(16)).join(":") + "::/64"
}

/** Los 8 grupos de 16 bits de una IPv6 ya validada por isIP (admite "::" y cola IPv4). */
function expandirIpv6(ip: string): number[] {
  let txt = ip
  const cola4 = txt.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (cola4) {
    const [a, b, c, d] = cola4.slice(1).map(Number)
    txt = txt.slice(0, cola4.index) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16)
  }
  const [izq, der] = txt.includes("::") ? txt.split("::") : [txt, null]
  const parte = (t: string) => (t ? t.split(":").map((h) => parseInt(h, 16)) : [])
  const a = parte(izq)
  if (der === null) return a
  const b = parte(der)
  return [...a, ...new Array(8 - a.length - b.length).fill(0), ...b]
}
