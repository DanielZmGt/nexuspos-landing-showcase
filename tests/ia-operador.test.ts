import { describe, it, expect, vi, afterEach } from "vitest"
import { respuestaCheckout, respuestaCancelar } from "@/lib/ia-operador"

// Cubre el hallazgo de revisión: el texto que manda el operador (interno, a veces con
// jerga de Stripe o mensajes como "no autorizado") nunca debe llegar tal cual al
// navegador. `respuestaCheckout`/`respuestaCancelar` son las funciones que deciden qué
// ve el cliente; se prueban aquí sin necesidad de mockear `fetch` ni Supabase.

afterEach(() => {
  vi.restoreAllMocks()
})

describe("respuestaCheckout", () => {
  it("camino feliz: reenvía la url de Stripe tal cual", () => {
    const r = respuestaCheckout({ ok: true, url: "https://checkout.stripe.com/session/abc" })
    expect(r).toEqual({ code: 200, body: { ok: true, url: "https://checkout.stripe.com/session/abc" } })
  })

  it("no reenvía el texto interno del operador al cliente", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const r = respuestaCheckout({ ok: false, error: "fp es obligatorio para este producto" })
    expect(r.code).toBe(502)
    expect(JSON.stringify(r.body)).not.toContain("fp es obligatorio")
    expect(r.body).toEqual({ ok: false, error: "No se pudo iniciar el pago. Intenta de nuevo." })
    expect(spy).toHaveBeenCalled() // se registra del lado del servidor, no se pierde
  })

  it("respuesta sin cuerpo interpretable también cae al mensaje propio", () => {
    const r = respuestaCheckout(null)
    expect(r).toEqual({ code: 502, body: { ok: false, error: "No se pudo iniciar el pago. Intenta de nuevo." } })
  })
})

describe("respuestaCancelar", () => {
  it("camino feliz: cancelación al fin del periodo", () => {
    const r = respuestaCancelar(200, { ok: true, cancela_al_fin: true, fecha: "2026-08-31" })
    expect(r).toEqual({ code: 200, body: { ok: true, cancela_al_fin: true, fecha: "2026-08-31" } })
  })

  it("camino feliz: reactivación (cancela_al_fin false)", () => {
    const r = respuestaCancelar(200, { ok: true, cancela_al_fin: false, fecha: null })
    expect(r).toEqual({ code: 200, body: { ok: true, cancela_al_fin: false, fecha: null } })
  })

  it("401 del operador (token mal puesto) se convierte en 502 con mensaje propio, no 'no autorizado'", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const r = respuestaCancelar(401, { ok: false, error: "no autorizado" })
    expect(r.code).toBe(502)
    expect(JSON.stringify(r.body)).not.toContain("no autorizado")
    expect(r.body).toEqual({ ok: false, error: "No se pudo actualizar tu suscripción. Intenta de nuevo." })
    expect(spy).toHaveBeenCalled()
  })

  it("404 del operador (sin suscripción de Stripe) se traduce a un mensaje propio en español, sin mencionar Stripe", () => {
    const r = respuestaCancelar(404, { ok: false, error: "no stripe subscription for this fp" })
    expect(r).toEqual({
      code: 404,
      body: { ok: false, error: "Todavía no tienes una suscripción activa que cancelar." },
    })
    expect(JSON.stringify(r.body)).not.toContain("stripe")
  })

  it("cualquier otro fallo (500, red, cuerpo no interpretable) cae al mensaje genérico propio", () => {
    expect(respuestaCancelar(500, { ok: false, error: "internal error" }).body).toEqual({
      ok: false,
      error: "No se pudo actualizar tu suscripción. Intenta de nuevo.",
    })
    expect(respuestaCancelar(502, null).body).toEqual({
      ok: false,
      error: "No se pudo actualizar tu suscripción. Intenta de nuevo.",
    })
  })
})
