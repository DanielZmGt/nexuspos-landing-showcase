import { describe, it, expect } from "vitest"
import { rutaProxyPermitida } from "@/lib/operador"

// Hallazgo I4: /api-op/[...path].ts reenviaba cualquier path al operador sin
// filtro. Estas pruebas cubren la lista blanca que lo cierra del lado del
// landing (el candado principal vive en el operador: crearCheckout exige
// LANDING_TOKEN para el producto por-fp, ver el backend del operador).
describe("rutaProxyPermitida", () => {
  it("permite los paths legítimamente usados desde el navegador", () => {
    expect(rutaProxyPermitida("descarga")).toBe(true)
    expect(rutaProxyPermitida("activar")).toBe(true)
    expect(rutaProxyPermitida("checkout")).toBe(true)
    expect(rutaProxyPermitida("trial/registro")).toBe(true)
    expect(rutaProxyPermitida("trial/verificar")).toBe(true)
    expect(rutaProxyPermitida("descarga/instalador")).toBe(true)
  })

  it("descarga/instalador es ruta exacta: parecidas y sufijos siguen bloqueadas", () => {
    expect(rutaProxyPermitida("descarga/otra")).toBe(false)
    expect(rutaProxyPermitida("descarga/instalador/x")).toBe(false)
    expect(rutaProxyPermitida("descarga/instaladores")).toBe(false)
  })

  it("bloquea rutas internas del operador que el navegador nunca debe alcanzar", () => {
    expect(rutaProxyPermitida("pos-ia/cancelar")).toBe(false)
    expect(rutaProxyPermitida("admin/resumen")).toBe(false)
    expect(rutaProxyPermitida("stripe/webhook")).toBe(false)
    expect(rutaProxyPermitida("auditor/algo")).toBe(false)
  })

  it("bloquea un path vacío o traicionero", () => {
    expect(rutaProxyPermitida("")).toBe(false)
    expect(rutaProxyPermitida("checkoutmalicioso")).toBe(false)
  })

  // M2: antes solo se validaba el PRIMER segmento, así que `checkout/<lo-que-sea>`
  // y `trial/../admin` pasaban y se reenviaban con cuerpo tal cual al operador.
  // Ahora la lista es de rutas EXACTAS y se rechaza cualquier traversal/encoding.
  it("bloquea sufijos tras un primer segmento permitido", () => {
    expect(rutaProxyPermitida("checkout/pos_asistente_ia")).toBe(false)
    expect(rutaProxyPermitida("trial/cualquier-cosa")).toBe(false)
    expect(rutaProxyPermitida("descarga/x")).toBe(false)
  })

  it("bloquea dot-segments y separadores codificados", () => {
    expect(rutaProxyPermitida("trial/../admin/resumen")).toBe(false)
    expect(rutaProxyPermitida("trial/..%2fadmin")).toBe(false)
    expect(rutaProxyPermitida("checkout%2f..%2fadmin")).toBe(false)
    expect(rutaProxyPermitida("trial\\registro")).toBe(false)
  })
})
