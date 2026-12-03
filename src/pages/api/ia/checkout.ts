import type { APIRoute } from "astro"
import { OPERADOR } from "@/lib/operador"
import { supabaseAdmin, usuarioDeToken } from "@/lib/supabase"
import { fpsDelUsuario, subQueBloqueaCheckout, tokenDeRequest, resolverEquipo } from "@/lib/ia-sesion"
import { normalizarCodigo } from "@/lib/codigo-equipo"
import { respuestaCheckout } from "@/lib/ia-operador"

export const prerender = false

// El fp sale de ia_cuentas, NUNCA del cuerpo de la petición: si el cliente pudiera
// mandarlo, cualquiera podría contratarle (o encimarle) una suscripción a otro equipo.
const json = (code: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status: code,
    headers: { "content-type": "application/json; charset=utf-8" },
  })

export const POST: APIRoute = async ({ request }) => {
  const usuario = await usuarioDeToken(tokenDeRequest(request))
  if (!usuario) return json(401, { ok: false, error: "Tu sesión venció. Vuelve a entrar." })

  let requestBody: Record<string, unknown> = {}
  try { requestBody = await request.json() } catch { /* cuerpo vacío */ }

  const prefijo = normalizarCodigo(String(requestBody.codigo ?? ""))
  if (!prefijo) {
    return json(400, { ok: false, error: "Código inválido." })
  }

  // supabaseAdmin() lanza si falta configuración (m7): se llama DENTRO del try,
  // igual que fpsDelUsuario, para que ese caso también caiga en el 502 con mensaje
  // legible en vez de reventar como un 500 sin cuerpo JSON.
  let fps: string[]
  let admin: ReturnType<typeof supabaseAdmin>
  try {
    admin = supabaseAdmin()
    fps = await fpsDelUsuario(admin, usuario.id)
  } catch {
    return json(502, { ok: false, error: "No pudimos consultar tu cuenta. Intenta de nuevo." })
  }
  
  const equipo = await resolverEquipo(admin, prefijo)
  if (!equipo.ok) return json(equipo.code, { ok: false, error: equipo.error })
  
  const fp = equipo.fp
  if (!fps.includes(fp)) return json(409, { ok: false, error: "Este equipo no está vinculado a tu cuenta." })

  // C1: sin este candado, un rebote del webhook (el cliente entra a /cuenta antes
  // de que llegue checkout.session.completed) o un pago rechazado (estado
  // 'morosa') dejaban abrir una SEGUNDA suscripción de Stripe para el mismo
  // equipo — y fulfillPosIa pisa el stripe_subscription_id de la primera, que
  // queda huérfana: sigue cobrando y ya no se puede cancelar desde ningún lado.
  let bloqueo: Awaited<ReturnType<typeof subQueBloqueaCheckout>>
  try {
    bloqueo = await subQueBloqueaCheckout(admin, fp)
  } catch {
    return json(502, { ok: false, error: "No pudimos consultar tu cuenta. Intenta de nuevo." })
  }
  if (bloqueo === "activa") {
    return json(409, {
      ok: false,
      error: "Este equipo ya tiene el Asistente IA activo. Si acabas de pagar, espera un momento y actualiza la página.",
    })
  }
  if (bloqueo === "morosa") {
    return json(409, {
      ok: false,
      error:
        "Este equipo tiene un cobro pendiente del Asistente IA. Escríbenos a soporte@example.com o cancela tu suscripción desde tu cuenta antes de contratar una nueva.",
    })
  }

  try {
    const r = await fetch(`${OPERADOR}/checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPERADOR_TOKEN ?? ""}`,
      },
      body: JSON.stringify({ producto: "pos_asistente_ia", fp }),
      signal: AbortSignal.timeout(10000),
    })
    const data = (await r.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null
    // El texto de `data.error` es interno del operador; respuestaCheckout lo registra
    // con console.error y devuelve un mensaje propio, nunca lo reenvía al cliente.
    const { code, body } = respuestaCheckout(data)
    return json(code, body)
  } catch {
    return json(502, { ok: false, error: "No se pudo contactar al servicio de pagos. Intenta de nuevo." })
  }
}
