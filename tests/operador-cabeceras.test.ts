import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  cabecerasHaciaOperador,
  ipVisitanteConfiable,
  CABECERA_IP_CLIENTE,
  CABECERA_PROXY_SECRETO,
  CABECERA_UA_CLIENTE,
  CABECERA_PAIS_CLIENTE,
  CABECERA_CIUDAD_CLIENTE,
} from "@/lib/operador"

// El operador (backend del operador, repo aparte) vive en Vercel. Su borde SOBRESCRIBE
// x-real-ip y x-forwarded-for con la IP de quien conecta, que para /api-op es la
// funcion de la landing, no el visitante. Reenviar `x-real-ip` no llega nunca: el
// operador solo puede conocer al visitante por una cabecera PROPIA y autenticada
// con un secreto compartido. Estas pruebas fijan esa forma.
const SECRETO = "s3cr3t-proxy"

function req(headers: Record<string, string>): Request {
  return new Request("https://www.nexuspos.com.mx/api-op/trial/registro", { method: "POST", headers })
}

describe("ipVisitanteConfiable", () => {
  it("toma la IP de x-vercel-forwarded-for, la cabecera que pone Vercel", () => {
    expect(ipVisitanteConfiable(req({ "x-vercel-forwarded-for": "203.0.113.7" }).headers)).toBe("203.0.113.7")
  })

  it("si trae lista, toma el primer elemento recortado", () => {
    expect(ipVisitanteConfiable(req({ "x-vercel-forwarded-for": " 203.0.113.7 , 10.0.0.1" }).headers)).toBe("203.0.113.7")
  })

  it("acepta IPv6", () => {
    expect(ipVisitanteConfiable(req({ "x-vercel-forwarded-for": "2001:db8::1" }).headers)).toBe("2001:db8::1")
  })

  it("NO cae a x-forwarded-for ni a x-real-ip (fuera de Vercel los pone el cliente)", () => {
    expect(ipVisitanteConfiable(req({ "x-forwarded-for": "198.51.100.1" }).headers)).toBeNull()
    expect(ipVisitanteConfiable(req({ "x-real-ip": "198.51.100.1" }).headers)).toBeNull()
  })

  it("descarta lo que no tiene forma de IP y la cabecera vacia", () => {
    expect(ipVisitanteConfiable(req({ "x-vercel-forwarded-for": "<script>" }).headers)).toBeNull()
    expect(ipVisitanteConfiable(req({ "x-vercel-forwarded-for": "...." }).headers)).toBeNull()
    expect(ipVisitanteConfiable(req({ "x-vercel-forwarded-for": "abc" }).headers)).toBeNull()
    expect(ipVisitanteConfiable(req({ "x-vercel-forwarded-for": "" }).headers)).toBeNull()
    expect(ipVisitanteConfiable(req({}).headers)).toBeNull()
  })
})

describe("cabecerasHaciaOperador", () => {
  it("con IP de Vercel y secreto, manda la IP del visitante autenticada", () => {
    const h = cabecerasHaciaOperador(req({ "x-vercel-forwarded-for": "203.0.113.7", "content-type": "application/json" }), SECRETO)
    expect(h[CABECERA_IP_CLIENTE]).toBe("203.0.113.7")
    expect(h[CABECERA_PROXY_SECRETO]).toBe(SECRETO)
    expect(h["content-type"]).toBe("application/json")
  })

  it("sin secreto configurado no manda ni la IP ni un secreto vacio", () => {
    const h = cabecerasHaciaOperador(req({ "x-vercel-forwarded-for": "203.0.113.7" }), "")
    expect(Object.keys(h)).toEqual(["content-type"])
  })

  it("sin IP confiable omite la cabecera en vez de mandar cadena vacia", () => {
    const h = cabecerasHaciaOperador(req({ "x-forwarded-for": "198.51.100.1" }), SECRETO)
    expect(h).not.toHaveProperty(CABECERA_IP_CLIENTE)
    expect(h).not.toHaveProperty(CABECERA_PROXY_SECRETO)
  })

  const FALSIFICADAS = {
    [CABECERA_IP_CLIENTE]: "1.1.1.1",
    [CABECERA_PROXY_SECRETO]: "falso",
    authorization: "Bearer robado",
    "x-real-ip": "1.1.1.1",
  }

  it("sin secreto, nunca copia cabeceras de identidad que mande el navegador", () => {
    const h = cabecerasHaciaOperador(req(FALSIFICADAS), "")
    expect(h).toEqual({ "content-type": "application/json" })
  })

  // El caso que importa es CON secreto: ahi la landing firma lo que manda, y una
  // x-nexus-ip-cliente del navegador que se colara saldria firmada.
  it("con secreto, la IP sale de Vercel y no de la que falsifica el navegador", () => {
    const h = cabecerasHaciaOperador(req({ ...FALSIFICADAS, "x-vercel-forwarded-for": "203.0.113.7" }), SECRETO)
    expect(h).toEqual({
      "content-type": "application/json",
      [CABECERA_IP_CLIENTE]: "203.0.113.7",
      [CABECERA_PROXY_SECRETO]: SECRETO,
    })
  })

  it("con secreto y sin IP de Vercel, la falsificada del navegador no viaja", () => {
    const h = cabecerasHaciaOperador(req(FALSIFICADAS), SECRETO)
    expect(h).toEqual({ "content-type": "application/json" })
  })

  it("con IP y secreto, reenvía UA y geo de Vercel del visitante (Instalar-Nexus.exe vs bots)", () => {
    const h = cabecerasHaciaOperador(req({
      "x-vercel-forwarded-for": "203.0.113.7", "user-agent": "NexusInstalar/1.0",
      "x-vercel-ip-country": "MX", "x-vercel-ip-city": "Le%C3%B3n",
    }), SECRETO)
    expect(h[CABECERA_UA_CLIENTE]).toBe("NexusInstalar/1.0")
    expect(h[CABECERA_PAIS_CLIENTE]).toBe("MX")
    expect(h[CABECERA_CIUDAD_CLIENTE]).toBe("Le%C3%B3n")
  })

  it("sin secreto no reenvía UA ni geo (el operador no podría saber que son de la landing)", () => {
    const h = cabecerasHaciaOperador(req({
      "x-vercel-forwarded-for": "203.0.113.7", "user-agent": "NexusInstalar/1.0", "x-vercel-ip-country": "MX",
    }), "")
    expect(Object.keys(h)).toEqual(["content-type"])
  })

  it("UA larguísimo se recorta a 256", () => {
    const h = cabecerasHaciaOperador(req({ "x-vercel-forwarded-for": "203.0.113.7", "user-agent": "x".repeat(900) }), SECRETO)
    expect(h[CABECERA_UA_CLIENTE]).toHaveLength(256)
  })

  it("no lleva x-real-ip, x-forwarded-for ni authorization (el proxy no es el canal de OPERADOR_TOKEN)", () => {
    const h = cabecerasHaciaOperador(req({ "x-vercel-forwarded-for": "203.0.113.7" }), SECRETO)
    const claves = Object.keys(h).map((k) => k.toLowerCase())
    expect(claves).not.toContain("x-real-ip")
    expect(claves).not.toContain("x-forwarded-for")
    expect(claves).not.toContain("authorization")
  })
})

describe("el endpoint /api-op usa el armador de cabeceras", () => {
  const src = readFileSync(fileURLToPath(new URL("../src/pages/api-op/[...path].ts", import.meta.url)), "utf8")
  // sin comentarios: un candado sobre la linea comentada se cumpliria igual
  const codigo = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

  it("arma las cabeceras con cabecerasHaciaOperador y el secreto del proxy", () => {
    expect(codigo).toMatch(/headers:\s*cabecerasHaciaOperador\(request,\s*process\.env\.OPERADOR_PROXY_SECRET/)
  })

  it("no sigue redirecciones (el secreto viajaria al host del Location)", () => {
    expect(codigo).toMatch(/redirect:\s*["']manual["']/)
  })

  it("no arma a mano x-real-ip ni x-forwarded-for", () => {
    expect(codigo).not.toMatch(/["']x-real-ip["']/i)
    expect(codigo).not.toMatch(/["']x-forwarded-for["']/i)
  })
})
