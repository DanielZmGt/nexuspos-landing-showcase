import { readFile, writeFile } from "node:fs/promises"
import type { AstroIntegration } from "astro"
import { conCabecerasSeguridad } from "../src/lib/cabeceras-seguridad"

// El adapter de Vercel escribe .vercel/output/config.json y descarta los
// `headers`/`rewrites` de vercel.json (sólo propaga redirects), así que la forma de
// que una cabecera llegue a las páginas estáticas es escribirla en ese archivo. Astro
// corre el adapter primero (lo antepone a `integrations`), por eso este hook ve el
// config.json ya escrito. Si no está, el build falla: un sitio sin estas cabeceras
// no debe salir en silencio.
export default function cabecerasSeguridad(): AstroIntegration {
  let raiz: URL | undefined
  return {
    name: "nexus-cabeceras-seguridad",
    hooks: {
      "astro:config:done": ({ config }) => {
        raiz = config.root
      },
      "astro:build:done": async ({ logger }) => {
        // La misma ruta que usa el adapter para escribirlo.
        const ruta = new URL("./.vercel/output/config.json", raiz)
        const config = JSON.parse(await readFile(ruta, "utf8")) as { routes?: Record<string, unknown>[] }
        config.routes = conCabecerasSeguridad(config.routes ?? [])
        await writeFile(ruta, JSON.stringify(config, null, 2))
        logger.info("cabeceras de seguridad aplicadas a todas las rutas en config.json")
      },
    },
  }
}
