import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { describe, it, expect } from "vitest"
import { CABECERAS_SEGURIDAD, aplicarCabecerasSeguridad, conCabecerasSeguridad } from "@/lib/cabeceras-seguridad"
import cabecerasSeguridad from "../integraciones/cabeceras-seguridad"

// Las páginas estáticas no pasan por el middleware de Astro: el adapter de Vercel
// las sirve desde el filesystem (también con edgeMiddleware). En producción /cuenta
// salía sin X-Frame-Options ni nosniff. Las cabeceras se escriben como ruta de
// plataforma en .vercel/output/config.json, antes de `handle: filesystem`.

const REQUERIDAS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

type Ruta = { src?: string; headers?: Record<string, string>; continue?: boolean; handle?: string }

function verificarRutas(routes: Ruta[]) {
  const i = routes.findIndex((r) => r.src === "^/(.*)$" && r.continue === true)
  expect(i, "falta la ruta ^/(.*)$ con las cabeceras").toBeGreaterThan(-1)
  expect(routes[i].headers).toEqual(REQUERIDAS)
  const fs = routes.findIndex((r) => r.handle === "filesystem")
  // Después del filesystem no tocaría lo que se sirve como archivo estático.
  if (fs !== -1) expect(i, "la ruta de cabeceras va antes de handle: filesystem").toBeLessThan(fs)
  expect(routes.filter((r) => r.src === "^/(.*)$" && r.headers?.["X-Frame-Options"]).length).toBe(1)
}

describe("cabeceras de seguridad: una sola fuente", () => {
  it("la fuente tiene las cuatro cabeceras requeridas", () => {
    expect(CABECERAS_SEGURIDAD).toEqual(REQUERIDAS)
  })

  it("el middleware las toma de la fuente, sin valores propios", () => {
    const mw = readFileSync("src/middleware.ts", "utf8")
    expect(mw).toMatch(/import \{ aplicarCabecerasSeguridad \} from "@\/lib\/cabeceras-seguridad"/)
    expect(mw).toMatch(/aplicarCabecerasSeguridad\(/)
    expect(mw, "el middleware no fija cabeceras por su cuenta").not.toMatch(/headers\.set\(|\.set\(/)
    for (const valor of Object.values(REQUERIDAS)) expect(mw).not.toContain(`"${valor}"`)
  })

  it("astro.config registra la integración", () => {
    expect(readFileSync("astro.config.mjs", "utf8")).toMatch(/integrations:\s*\[[^\]]*cabecerasSeguridad\(\)/)
  })
})

// Una ruta SSR puede devolver una Response con cabeceras inmutables (la de un
// `fetch()` reenviado, `Response.redirect()`). El middleware hacía `headers.set()`
// sobre ella y reventaba con `TypeError: immutable`: el chat dio 500 en producción.
describe("aplicarCabecerasSeguridad", () => {
  it("fija las cuatro en una Response normal y respeta una cabecera propia", () => {
    const res = aplicarCabecerasSeguridad(new Response("ok", { headers: { "Referrer-Policy": "no-referrer" } }))
    expect(res.headers.get("X-Frame-Options")).toBe("DENY")
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer")
  })

  it("no revienta con cabeceras inmutables: rehace la Response conservando estado y cabeceras", () => {
    const inmutable = Response.redirect("https://www.nexuspos.com.mx/cuenta", 302)
    expect(() => inmutable.headers.set("X-Frame-Options", "DENY")).toThrow()
    const res = aplicarCabecerasSeguridad(inmutable)
    expect(res.status).toBe(302)
    expect(res.headers.get("Location")).toBe("https://www.nexuspos.com.mx/cuenta")
    for (const [nombre, valor] of Object.entries(REQUERIDAS)) expect(res.headers.get(nombre)).toBe(valor)
  })

  it("conserva el cuerpo en streaming al rehacerla", async () => {
    const original = new Response("data: hola\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } })
    Object.defineProperty(original.headers, "set", { value: () => { throw new TypeError("immutable") } })
    const res = aplicarCabecerasSeguridad(original)
    expect(res.headers.get("Content-Type")).toBe("text/event-stream")
    expect(res.headers.get("X-Frame-Options")).toBe("DENY")
    expect(await res.text()).toBe("data: hola\n\n")
  })
})

describe("conCabecerasSeguridad", () => {
  it("la pone primero, antes del filesystem, y no la duplica", () => {
    const base: Ruta[] = [{ handle: "filesystem" }, { src: "^/api/chat/?$", dest: "_render" } as Ruta]
    const una = conCabecerasSeguridad(base) as Ruta[]
    verificarRutas(una)
    verificarRutas(conCabecerasSeguridad(una) as Ruta[])
    expect(una.slice(1)).toEqual(base)
  })
})

describe("la integración escribe config.json después del adapter", () => {
  it("corre el hook real sobre un config.json como el del adapter", async () => {
    const raiz = mkdtempSync(join(tmpdir(), "nx-cab-"))
    mkdirSync(join(raiz, ".vercel/output"), { recursive: true })
    const archivo = join(raiz, ".vercel/output/config.json")
    writeFileSync(archivo, JSON.stringify({ version: 3, routes: [{ handle: "filesystem" }] }))
    const integ = cabecerasSeguridad()
    const hooks = integ.hooks as Record<string, (o: unknown) => unknown>
    await hooks["astro:config:done"]({ config: { root: pathToFileURL(raiz + "/") } })
    await hooks["astro:build:done"]({ logger: { info: () => {} } })
    const config = JSON.parse(readFileSync(archivo, "utf8"))
    expect(config.version).toBe(3)
    verificarRutas(config.routes)
  })

  it("sin config.json el build falla en vez de salir sin cabeceras", async () => {
    const raiz = mkdtempSync(join(tmpdir(), "nx-cab-"))
    const hooks = cabecerasSeguridad().hooks as Record<string, (o: unknown) => unknown>
    await hooks["astro:config:done"]({ config: { root: pathToFileURL(raiz + "/") } })
    await expect(hooks["astro:build:done"]({ logger: { info: () => {} } })).rejects.toThrow()
  })
})

// Sobre el build real (`npx astro build`). Sin build previo se reporta como omitido, y
// un build VIEJO también: `.vercel/output` queda en disco entre corridas, y uno anterior
// al código que escribe las cabeceras fallaba con «falta la ruta» sobre código correcto.
const BUILD = ".vercel/output/config.json"
const FUENTES_DEL_BUILD = ["integraciones/cabeceras-seguridad.ts", "src/lib/cabeceras-seguridad.ts", "astro.config.mjs"]
const buildVigente =
  existsSync(BUILD) && FUENTES_DEL_BUILD.every((f) => statSync(f).mtimeMs <= statSync(BUILD).mtimeMs)
describe.skipIf(!buildVigente)("build real: .vercel/output/config.json (omitido si falta o es más viejo que sus fuentes; correr `npx astro build`)", () => {
  it("todas las rutas, estáticas incluidas, llevan las cabeceras", () => {
    verificarRutas(JSON.parse(readFileSync(BUILD, "utf8")).routes)
  })

  it("/cuenta (estática) y /claim-pos (SSR) caen bajo la ruta de cabeceras", () => {
    const re = new RegExp("^/(.*)$")
    expect(re.test("/cuenta")).toBe(true)
    expect(re.test("/claim-pos")).toBe(true)
    expect(existsSync(".vercel/output/static/cuenta/index.html")).toBe(true)
  })
})
