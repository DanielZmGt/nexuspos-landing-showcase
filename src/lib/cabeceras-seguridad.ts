// Cabeceras de seguridad de TODA respuesta del sitio. Única fuente: las aplican el
// middleware (respuestas SSR) y la integración `integraciones/cabeceras-seguridad.ts`,
// que las escribe como ruta de plataforma en .vercel/output/config.json para que
// cubran también las páginas estáticas. El middleware de Astro NO corre para las
// páginas prerenderizadas: el adapter de Vercel las sirve desde el filesystem, con
// o sin `edgeMiddleware` (sólo enruta al middleware lo que no está prerenderizado).
//
// Deliberadamente NO se fuerza un Content-Security-Policy completo: el sitio carga
// Supabase, el worker, Tailwind y scripts inline de Astro, así que una CSP mal
// armada rompe la página. Queda como seguimiento, con allowlist verificada.
export const CABECERAS_SEGURIDAD: Readonly<Record<string, string>> = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
})

/**
 * Fija las cabeceras de seguridad que la respuesta no traiga ya (una página que fija
 * la suya, p. ej. una política de referrer más estricta, la conserva).
 *
 * Una ruta SSR puede devolver una Response con cabeceras INMUTABLES —la de un
 * `fetch()` reenviado o `Response.redirect()`—, y `headers.set()` sobre ella lanza
 * `TypeError: immutable`: el chat dio 500 en cuanto NVIDIA respondió de verdad. En
 * ese caso se rehace la Response con el mismo cuerpo (sin leerlo: el stream sigue
 * fluyendo), estado y cabeceras.
 */
export function aplicarCabecerasSeguridad(res: Response): Response {
  const faltantes = Object.entries(CABECERAS_SEGURIDAD).filter(([nombre]) => !res.headers.has(nombre))
  if (faltantes.length === 0) return res
  try {
    for (const [nombre, valor] of faltantes) res.headers.set(nombre, valor)
    return res
  } catch {
    const headers = new Headers(res.headers)
    for (const [nombre, valor] of faltantes) headers.set(nombre, valor)
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
  }
}

/** La ruta de Build Output API que aplica las cabeceras a todo, antes del filesystem. */
export function rutaCabecerasSeguridad() {
  return { src: "^/(.*)$", headers: { ...CABECERAS_SEGURIDAD }, continue: true }
}

type Ruta = Record<string, unknown>

/**
 * Inserta la ruta de cabeceras al principio de `routes` (antes de `handle:
 * filesystem`: una ruta posterior no tocaría lo que se sirve como archivo). Si ya
 * estaba, la reemplaza: nunca hay dos.
 */
export function conCabecerasSeguridad(routes: Ruta[]): Ruta[] {
  const propia = rutaCabecerasSeguridad()
  const resto = routes.filter((r) => !(r.src === propia.src && r.continue === true && "X-Frame-Options" in ((r.headers as object) ?? {})))
  return [propia, ...resto]
}
