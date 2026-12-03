import { defineMiddleware } from "astro:middleware"
import { aplicarCabecerasSeguridad } from "@/lib/cabeceras-seguridad"

// Cabeceras de seguridad de las respuestas SSR (páginas con `prerender = false` y
// /api/*). Este middleware NO corre para las páginas estáticas: a esas las cubre la
// ruta de plataforma que `integraciones/cabeceras-seguridad.ts` escribe en
// .vercel/output/config.json. Las dos salen de CABECERAS_SEGURIDAD, así que si una
// respuesta SSR recibe las dos, los valores son idénticos. Una página que ya fija
// su propia cabecera (p. ej. una política de referrer más estricta) la conserva.
export const onRequest = defineMiddleware(async (_ctx, next) => {
  return aplicarCabecerasSeguridad(await next())
})
