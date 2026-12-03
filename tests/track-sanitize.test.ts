import { readFileSync } from "node:fs"
import { describe, it, expect } from "vitest"
import { sanitizeEventoTrack, clienteParaDescarga } from "@/lib/track-sanitize"

// M3: /api/track hacía `{...payload}` y lo mandaba al worker con el secreto de
// confianza, así que un atacante forjaba filas arbitrarias (cualquier campo) e
// inyectaba texto en logs. El saneo deja SOLO los campos permitidos, con topes.

describe("sanitizeEventoTrack", () => {
  it("conserva solo los campos permitidos y descarta los demás", () => {
    const out = sanitizeEventoTrack({
      evento: "demo",
      session: "s1",
      path: "/precios",
      referrer: "https://g.com",
      utm_source: "fb",
      // intrusos: no deben pasar
      country: "XX",
      id: 999,
      rol: "admin",
      sql: "drop",
    })
    expect(out).not.toBeNull()
    expect(Object.keys(out!).sort()).toEqual(
      ["evento", "path", "referrer", "session", "utm_source"].sort(),
    )
  })

  it("exige un evento no vacío", () => {
    expect(sanitizeEventoTrack({ path: "/x" })).toBeNull()
    expect(sanitizeEventoTrack({ evento: "   " })).toBeNull()
    expect(sanitizeEventoTrack("no-objeto")).toBeNull()
  })

  it("recorta cadenas larguísimas (anti log-bomb)", () => {
    const out = sanitizeEventoTrack({ evento: "x", path: "p".repeat(5000) })
    expect(out!.path!.length).toBeLessThanOrEqual(512)
  })

  it("acepta meta pequeño como objeto y descarta meta gigante", () => {
    const chico = sanitizeEventoTrack({ evento: "x", meta: { plan: "pro" } })
    expect(chico!.meta).toEqual({ plan: "pro" })
    const grande = sanitizeEventoTrack({ evento: "x", meta: { blob: "z".repeat(5000) } })
    expect(grande!.meta).toBeUndefined()
  })
})

// Ningún evento de analítica lleva query ni fragmento. Ahí viajan credenciales: el
// código de equipo de `/claim-pos?codigo=…` basta para vincular un POS a una cuenta,
// y con la política de referrer por defecto una navegación dentro del sitio manda
// la URL completa como `referrer`. Se quita en el servidor (el beacon de un
// navegador con la página vieja en caché no se puede corregir) y en el beacon.
describe("sanitizeEventoTrack — sin query ni fragmento en URLs", () => {
  const COD = "a1b2c3d4e5f67890"

  it("referrer con el código de equipo se guarda sólo con origen y ruta", () => {
    const out = sanitizeEventoTrack({
      evento: "pageview",
      referrer: `https://www.nexuspos.com.mx/claim-pos?codigo=${COD}`,
    })
    expect(out!.referrer).toBe("https://www.nexuspos.com.mx/claim-pos")
  })

  it("path con query o fragmento (tokens de auth incluidos) pierde ambos", () => {
    expect(sanitizeEventoTrack({ evento: "x", path: `/claim-pos?codigo=${COD}` })!.path).toBe("/claim-pos")
    expect(sanitizeEventoTrack({ evento: "x", path: "/cuenta#access_token=abc.def" })!.path).toBe("/cuenta")
    // El POS nuevo manda el código en el fragmento (`/claim-pos#codigo=…`).
    expect(sanitizeEventoTrack({ evento: "x", path: `/claim-pos#codigo=${COD}` })!.path).toBe("/claim-pos")
    expect(
      sanitizeEventoTrack({ evento: "x", referrer: `https://www.nexuspos.com.mx/claim-pos#codigo=${COD}` })!.referrer,
    ).toBe("https://www.nexuspos.com.mx/claim-pos")
    expect(sanitizeEventoTrack({ evento: "x", referrer: "https://x.com/a#b?c" })!.referrer).toBe("https://x.com/a")
  })

  it("ningún campo de URL del evento conserva un '?' o un '#'", () => {
    const out = sanitizeEventoTrack({
      evento: "pageview",
      path: `/claim-pos?codigo=${COD}#t`,
      referrer: `https://www.nexuspos.com.mx/claim-pos?utm_source=pos&codigo=${COD}`,
    })!
    for (const v of [out.path, out.referrer]) expect(v).not.toMatch(/[?#]/)
    expect(JSON.stringify(out)).not.toContain(COD)
  })

  it("una URL que es puro query no deja un campo vacío", () => {
    const out = sanitizeEventoTrack({ evento: "x", referrer: "?codigo=" + COD })
    expect(out!.referrer).toBeUndefined()
  })

  it("los utm siguen pasando: son campos propios, no la query cruda", () => {
    const out = sanitizeEventoTrack({ evento: "x", path: "/precios?utm_source=fb", utm_source: "fb" })
    expect(out).toMatchObject({ path: "/precios", utm_source: "fb" })
  })

  it("el beacon del Layout no manda document.referrer crudo", () => {
    const layout = readFileSync("src/layouts/Layout.astro", "utf8")
    expect(layout).toMatch(/referrer:\s*sinQuery\(\s*document\.referrer/)
    expect(layout).not.toMatch(/referrer:\s*document\.referrer/)
    expect(layout).toMatch(/path:\s*location\.pathname\b/)
  })

  it("/api/track pasa todo por el saneo antes de reenviar al worker", () => {
    const api = readFileSync("src/pages/api/track.ts", "utf8").replace(/^\s*\/\/.*$/gm, "")
    expect(api).toMatch(/const limpio = sanitizeEventoTrack\(payload\)/)
    expect(api).toMatch(/\.\.\.limpio/)
    expect(api).not.toMatch(/\.\.\.payload/)
  })
})

describe("clienteParaDescarga", () => {
  const h = (o: Record<string, string>) => new Headers(o)

  it("descarga_instalador_web lleva la IP de Vercel y el UA", () => {
    expect(clienteParaDescarga("descarga_instalador_web", h({ "x-vercel-forwarded-for": "203.0.113.7" }), "Mozilla/5.0"))
      .toEqual({ ip: "203.0.113.7", ua: "Mozilla/5.0" })
  })

  it("un pageview no lleva ni IP ni UA", () => {
    expect(clienteParaDescarga("pageview", h({ "x-vercel-forwarded-for": "203.0.113.7" }), "Mozilla/5.0")).toEqual({})
  })

  it("la IP nunca sale de x-forwarded-for (la pone el cliente fuera de Vercel)", () => {
    expect(clienteParaDescarga("descarga", h({ "x-forwarded-for": "1.1.1.1" }), "")).toEqual({})
  })

  it("el saneo descarta ip/ua que mande el navegador en el cuerpo", () => {
    const out = sanitizeEventoTrack({ evento: "descarga_instalador_web", ip: "1.1.1.1", ua: "falso" }) as Record<string, unknown>
    expect(out).not.toHaveProperty("ip")
    expect(out).not.toHaveProperty("ua")
  })
})