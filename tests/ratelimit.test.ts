import { describe, it, expect, beforeEach, vi, afterEach } from "vitest"
import { limitar, ipDeRequest, _resetRateLimit, claveIpLimite } from "@/lib/ratelimit"
import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

describe("limitar (ventana fija por clave)", () => {
  beforeEach(() => _resetRateLimit())

  it("permite hasta `max` y bloquea el siguiente dentro de la ventana", () => {
    for (let i = 0; i < 3; i++) expect(limitar("k", 3, 60_000)).toBe(true)
    expect(limitar("k", 3, 60_000)).toBe(false)
  })

  it("vuelve a permitir cuando la ventana expira", () => {
    vi.useFakeTimers()
    try {
      expect(limitar("k", 1, 1000)).toBe(true)
      expect(limitar("k", 1, 1000)).toBe(false)
      vi.advanceTimersByTime(1001)
      expect(limitar("k", 1, 1000)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("claves distintas no comparten cupo", () => {
    expect(limitar("a", 1, 60_000)).toBe(true)
    expect(limitar("b", 1, 60_000)).toBe(true)
  })
})

describe("ipDeRequest (fuente de IP confiable, no spoofeable)", () => {
  it("prefiere x-vercel-forwarded-for sobre el x-forwarded-for izquierdo (spoofeable)", () => {
    const req = new Request("https://x/", {
      headers: {
        "x-forwarded-for": "1.1.1.1, 9.9.9.9", // 1.1.1.1 lo pone el cliente
        "x-vercel-forwarded-for": "9.9.9.9", // lo pone Vercel (confiable)
      },
    })
    expect(ipDeRequest(req)).toBe("9.9.9.9")
  })

  it("cae a x-real-ip y nunca al izquierdo de x-forwarded-for", () => {
    const req = new Request("https://x/", {
      headers: { "x-forwarded-for": "1.1.1.1, 9.9.9.9", "x-real-ip": "9.9.9.9" },
    })
    expect(ipDeRequest(req)).toBe("9.9.9.9")
  })
})

describe("claveIpLimite (misma regla que el operador)", () => {
  it("IPv4 queda igual", () => {
    expect(claveIpLimite("203.0.113.7")).toBe("203.0.113.7")
  })

  it("dos IPv6 del mismo /64 comparten clave; de otro /64, no", () => {
    const a = claveIpLimite("2001:db8:1:2:aaaa::1")
    expect(a).toBe("2001:db8:1:2::/64")
    expect(claveIpLimite("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe(a)
    expect(claveIpLimite("2001:db8:1:3::1")).not.toBe(a)
  })

  it("expande :: y quita la zona", () => {
    expect(claveIpLimite("2001:db8::1")).toBe("2001:db8:0:0::/64")
    expect(claveIpLimite("fe80::1%eth0")).toBe("fe80:0:0:0::/64")
  })

  it("IPv4 mapeada en IPv6 vuelve a IPv4", () => {
    expect(claveIpLimite("::ffff:203.0.113.7")).toBe("203.0.113.7")
    expect(claveIpLimite("::ffff:cb00:7107")).toBe("203.0.113.7")
  })

  it("lo que no es IP pasa tal cual", () => {
    expect(claveIpLimite("sin-ip")).toBe("sin-ip")
  })
})

describe("toda clave de limitar() por IP pasa por claveIpLimite", () => {
  const dir = fileURLToPath(new URL("../src/pages/api/", import.meta.url))
  const fuentes = readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => readFileSync(dir + f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""))

  it("encuentra los limitadores (piso: un barrido vacío no prueba nada)", () => {
    const llamadas = fuentes.join("\n").match(/limitar\(`[^`]*\$\{[^`]*`/g) ?? []
    // chat y track. Bajó de 3 a 2 al retirar /api/demo-request.
    expect(llamadas.length).toBeGreaterThanOrEqual(2)
  })

  it("ninguna clave interpola la IP cruda", () => {
    for (const src of fuentes) {
      expect(src).not.toMatch(/limitar\(`[^`]*\$\{ipDeRequest\(/)
    }
  })
})
