import { isIP } from "node:net"

// Una sola definición de dónde vive el backend del operador (backend del operador, repo aparte).
// La usan el proxy /api-op/* del navegador y los endpoints /api/ia/* del servidor.
// [showcase] URL real del operador redactada; en producción es un proyecto de Vercel aparte.
export const OPERADOR = process.env.OPERADOR_URL ?? "https://operador.example.com"

// I4 / M2: /api-op/[...path].ts reenviaba CUALQUIER path y CUALQUIER cuerpo tal
// cual al operador. La primera corrección validaba solo el PRIMER segmento, así
// que `checkout/<lo-que-sea>` y `trial/../admin` seguían pasando. Ahora la lista
// es de RUTAS EXACTAS (las que de verdad llama el navegador) y además se rechaza
// cualquier dot-segment o separador codificado antes de comparar. El candado
// principal sigue viviendo en el operador (crearCheckout exige LANDING_TOKEN para
// el producto por-fp); esto es defensa en profundidad del lado del landing.
const RUTAS_PERMITIDAS = new Set([
  "descarga", // DescargaForm
  "descarga/instalador", // Instalar Nexus (descargador estable)
  "activar", // activación de compra
  "checkout", // Stripe Checkout de pago único — Planes.astro
  "trial/registro", // DemoForm: alta de prueba
  "trial/verificar", // enlace del correo de verificación
])

export function rutaProxyPermitida(path: string): boolean {
  if (!path) return false
  // Nada de traversal ni separadores codificados: la ruta debe ser literal.
  if (path.includes("..") || path.includes("%") || path.includes("\\")) return false
  return RUTAS_PERMITIDAS.has(path)
}

// IP del visitante hacia el operador. El operador vive en Vercel y su borde
// SOBRESCRIBE x-real-ip / x-forwarded-for con quien conecta, que para /api-op es la
// función de la landing y no el visitante: reenviar `x-real-ip` nunca llega. La única
// forma es una cabecera PROPIA, autenticada con un secreto compartido que solo
// conocen la landing y el operador (OPERADOR_PROXY_SECRET); el operador la honra
// únicamente si el secreto coincide. Es un secreto aparte de OPERADOR_TOKEN a
// propósito: este solo acredita "la IP la puso la landing", no autoriza checkout.
export const CABECERA_IP_CLIENTE = "x-nexus-ip-cliente"
export const CABECERA_PROXY_SECRETO = "x-nexus-proxy-secreto"
// Por el mismo motivo el operador no ve el user agent ni la geo del visitante (ve los de esta
// función). Viajan junto a la IP y bajo el mismo secreto; el operador los ignora sin él. Sirven
// para rastrear Instalar-Nexus.exe (`NexusInstalar/1.0`) frente a sondas y bots. La city va tal
// cual la da Vercel (URI-encoded, ASCII); el operador la decodifica.
export const CABECERA_UA_CLIENTE = "x-nexus-ua-cliente"
export const CABECERA_PAIS_CLIENTE = "x-nexus-pais-cliente"
export const CABECERA_CIUDAD_CLIENTE = "x-nexus-ciudad-cliente"
const MAX_UA = 256

/**
 * IP del visitante SOLO desde `x-vercel-forwarded-for`, que pone la plataforma.
 * Sin caída a `x-forwarded-for` / `x-real-ip`: fuera de Vercel esas las escribe el
 * cliente, y lo que se manda aquí el operador lo trata como autoridad.
 */
export function ipVisitanteConfiable(h: Headers): string | null {
  const v = h.get("x-vercel-forwarded-for")
  if (!v) return null
  const primero = v.split(",")[0].trim()
  // isIP, igual que el operador: una regex de clase de caracteres aceptaba "....".
  return isIP(primero) ? primero : null
}

/**
 * Cabeceras de la petición reenviada al operador. Se arman desde cero: nada que
 * mande el navegador (ni `authorization` ni una `x-nexus-*` falsificada) se copia.
 * La IP viaja solo junto con el secreto; si falta cualquiera de los dos, no va
 * ninguno (una cabecera vacía no es "sin dato", es un dato falso).
 */
export function cabecerasHaciaOperador(request: Request, secreto: string): Record<string, string> {
  const cabeceras: Record<string, string> = {
    "content-type": request.headers.get("content-type") ?? "application/json",
  }
  const ip = ipVisitanteConfiable(request.headers)
  if (ip && secreto) {
    cabeceras[CABECERA_IP_CLIENTE] = ip
    cabeceras[CABECERA_PROXY_SECRETO] = secreto
    const ua = (request.headers.get("user-agent") ?? "").trim().slice(0, MAX_UA)
    const pais = (request.headers.get("x-vercel-ip-country") ?? "").trim().slice(0, 8)
    const ciudad = (request.headers.get("x-vercel-ip-city") ?? "").trim().slice(0, 256)
    if (ua) cabeceras[CABECERA_UA_CLIENTE] = ua
    if (pais) cabeceras[CABECERA_PAIS_CLIENTE] = pais
    if (ciudad) cabeceras[CABECERA_CIUDAD_CLIENTE] = ciudad
  }
  return cabeceras
}
