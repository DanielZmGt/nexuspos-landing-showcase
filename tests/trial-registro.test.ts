import { readFileSync, readdirSync, existsSync } from "node:fs"
import { join } from "node:path"
import { describe, it, expect } from "vitest"
import { interpretarRegistro } from "@/lib/trial-registro"

// DemoForm habla con dos versiones del operador: la actual devuelve el código de
// descarga aunque el correo ya tuviera prueba; la corregida lo manda sólo al buzón
// y responde `reenviado: true`. Se despliegan por separado: la landing entiende las dos.

describe("interpretarRegistro", () => {
  it("alta nueva: muestra el código y arranca la descarga", () => {
    expect(interpretarRegistro(true, { ok: true, codigo: "NX-ABCD-1234", url: "https://dl/x.exe" })).toEqual({
      tipo: "codigo",
      codigo: "NX-ABCD-1234",
      url: "https://dl/x.exe",
      correoEnviado: true,
    })
    expect(interpretarRegistro(true, { ok: true, codigo: "NX-ABCD-1234", url: null })).toEqual({
      tipo: "codigo",
      codigo: "NX-ABCD-1234",
      url: null,
      correoEnviado: true,
    })
  })

  it("alta nueva cuyo correo no salió: el código llega igual, pero sin decir que se envió", () => {
    expect(interpretarRegistro(true, { ok: true, codigo: "NX-1", url: "u", correo_enviado: false })).toEqual({
      tipo: "codigo",
      codigo: "NX-1",
      url: "u",
      correoEnviado: false,
    })
    // true explícito; el operador sin el campo (prueba de arriba) también se lee como enviado.
    expect(interpretarRegistro(true, { ok: true, codigo: "NX-1", url: "u", correo_enviado: true })).toMatchObject({ correoEnviado: true })
  })

  it("operador corregido, correo ya registrado: reenviado, sin código en pantalla", () => {
    expect(interpretarRegistro(true, { ok: true, reenviado: true })).toEqual({ tipo: "reenviado" })
  })

  it("si el operador marca reenviado, un código en la respuesta no se muestra", () => {
    expect(interpretarRegistro(true, { ok: true, reenviado: true, codigo: "NX-ABCD-1234", url: "u" })).toEqual({
      tipo: "reenviado",
    })
  })

  it("ok sin código (registro previo sin código asignado) no es un error: el correo sí salió", () => {
    expect(interpretarRegistro(true, { ok: true, codigo: null, url: "u" })).toEqual({ tipo: "reenviado" })
    expect(interpretarRegistro(true, { ok: true })).toEqual({ tipo: "reenviado" })
  })

  it("errores: el mensaje del operador, o uno genérico", () => {
    expect(interpretarRegistro(false, { ok: false, error: "email inválido" })).toEqual({ tipo: "error", error: "email inválido" })
    expect(interpretarRegistro(false, {})).toEqual({ tipo: "error", error: "No pudimos procesar tu solicitud." })
    expect(interpretarRegistro(true, { ok: false })).toEqual({ tipo: "error", error: "No pudimos procesar tu solicitud." })
    expect(interpretarRegistro(true, null)).toEqual({ tipo: "error", error: "No pudimos procesar tu solicitud." })
    expect(interpretarRegistro(true, "<html>")).toEqual({ tipo: "error", error: "No pudimos procesar tu solicitud." })
  })
})

const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

describe("DemoForm en el fuente", () => {
  const demo = sinComentarios(readFileSync("src/components/DemoForm.tsx", "utf8"))

  it("decide con interpretarRegistro y tiene la pantalla de reenviado", () => {
    expect(demo).toMatch(/interpretarRegistro\(\s*res\.ok\s*,/)
    expect(demo).toMatch(/r\.tipo\s*===\s*"reenviado"/)
    expect(demo).toMatch(/reenviamos a tu buzón/)
  })

  it("la pantalla de éxito guía por la ventana de activación; /activar es el respaldo", () => {
    const enApp = demo.indexOf("«Activar prueba gratis»")
    expect(demo).toContain("«Prueba Nexus gratis 7 días»")
    expect(enApp).toBeGreaterThan(-1)
    expect(demo).toContain("Si tu Nexus no muestra esa opción, copia la huella del equipo y activa tu prueba en")
    expect(demo.indexOf('href="/activar"')).toBeGreaterThan(enApp)
    expect(demo).not.toMatch(/instalar, activa tu prueba en/)
  })

  it("con correo_enviado=false no afirma que el correo salió y manda a reenviarlo desde el POS", () => {
    expect(demo).toMatch(/setCorreoEnviado\(r\.correoEnviado\)/)
    expect(demo).toMatch(/\{correoEnviado && "También te enviamos todo por correo\. "\}/)
    // El botón de reenvío del POS solo aparece después de «Activar prueba gratis».
    expect(demo).toContain(
      "Vuelve a enviar este formulario en unos minutos o, en Nexus POS, presiona «Activar prueba gratis» y luego «Reenviar correo de confirmación».",
    )
    expect(demo).not.toMatch(/^\s*También te enviamos todo por correo/m)
  })

  it("no vuelve a leer el código del cuerpo crudo (segunda copia de la regla)", () => {
    expect(demo).not.toMatch(/body\.codigo/)
  })
})

// /api/demo-request mandaba un correo a ventas@ con reply-to y asunto que dictaba
// cualquiera (el chequeo de Origin no detiene a un cliente que no es navegador), y
// nadie lo llamaba. Se retiró junto con su única dependencia de correo.
describe("sin relevo de correo público", () => {
  function archivos(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const ruta = join(dir, e.name)
      return e.isDirectory() ? archivos(ruta) : /\.(tsx?|astro)$/.test(e.name) ? [ruta] : []
    })
  }

  it("el endpoint no existe y nada en src/ lo llama ni importa resend", () => {
    expect(existsSync("src/pages/api/demo-request.ts")).toBe(false)
    const fuentes = archivos("src")
    expect(fuentes.length).toBeGreaterThan(20)
    for (const f of fuentes) {
      const s = readFileSync(f, "utf8")
      expect(s, f).not.toMatch(/demo-request/)
      expect(s, f).not.toMatch(/from\s+["']resend["']/)
    }
  })
})
