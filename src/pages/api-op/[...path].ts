import type { APIRoute } from "astro"
import { OPERADOR, rutaProxyPermitida, cabecerasHaciaOperador } from "@/lib/operador"

export const prerender = false

// Proxy MISMO-DOMINIO hacia el operador (backend del operador, repo aparte). El navegador
// llama /api-op/* en nexuspos.com.mx (mismo origen, sin CORS) y aquí lo
// reenviamos al backend. Se hace por endpoint —y no por `rewrites` de
// vercel.json— porque el adapter @astrojs/vercel DESCARTA los rewrites del
// vercel.json: solo propaga `redirects` al Build Output (.vercel/output/config.json),
// así que un rewrite ahí se ignora y la ruta caería en el catch-all 404.

export const ALL: APIRoute = async ({ params, request }) => {
  const path = params.path ?? ""

  if (!rutaProxyPermitida(path)) {
    return new Response(JSON.stringify({ ok: false, error: "No encontrado." }), {
      status: 404,
      headers: { "content-type": "application/json; charset=utf-8" },
    })
  }

  const target = `${OPERADOR}/${path}${new URL(request.url).search}`

  const init: RequestInit = {
    method: request.method,
    // La IP del visitante viaja en una cabecera propia + secreto (ver operador.ts):
    // el borde de Vercel del operador pisa x-real-ip con la IP de esta función.
    headers: cabecerasHaciaOperador(request, process.env.OPERADOR_PROXY_SECRET ?? ""),
    // fetch sigue redirecciones y en un salto de origen solo quita Authorization:
    // x-nexus-proxy-secreto viajaria al host que nombre un Location. No se siguen.
    redirect: "manual",
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    const cuerpo = await request.text()
    // Los cuerpos legítimos (trial/descarga/checkout) son diminutos. Un tope
    // evita que el proxy reenvíe megabytes al operador.
    if (cuerpo.length > 16_384) {
      return new Response(JSON.stringify({ ok: false, error: "Solicitud demasiado grande." }), {
        status: 413,
        headers: { "content-type": "application/json; charset=utf-8" },
      })
    }
    init.body = cuerpo
  }

  try {
    const res = await fetch(target, init)
    const body = await res.arrayBuffer()
    return new Response(body, {
      status: res.status,
      headers: {
        "content-type": res.headers.get("content-type") ?? "application/json; charset=utf-8",
      },
    })
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: "No se pudo contactar al servicio. Intenta de nuevo." }),
      { status: 502, headers: { "content-type": "application/json; charset=utf-8" } },
    )
  }
}
