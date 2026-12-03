// Traduce las respuestas de POST /checkout y POST /pos-ia/cancelar del operador
// (backend del operador, repo aparte) a lo que ve el cliente de /api/ia/checkout y /api/ia/cancelar.
//
// Regla que no se rompe: el texto que manda el operador (mensajes internos, jerga de
// Stripe, "no autorizado" cuando OPERADOR_TOKEN está mal puesto) es solo para depurar
// del lado del servidor — nunca se reenvía tal cual al navegador. El mensaje que ve el
// comerciante siempre lo escribimos aquí, no el operador.

export type RespuestaJson = { code: number; body: unknown }

type DataCheckout = { ok?: boolean; url?: string; error?: string } | null
type DataCancelar = { ok?: boolean; cancela_al_fin?: boolean; fecha?: string | null; error?: string } | null

export function respuestaCheckout(data: DataCheckout): RespuestaJson {
  if (data?.ok && data.url) return { code: 200, body: { ok: true, url: data.url } }
  if (data?.error) console.error("[ia/checkout] el operador respondió con error:", data.error)
  return { code: 502, body: { ok: false, error: "No se pudo iniciar el pago. Intenta de nuevo." } }
}

export function respuestaCancelar(status: number, data: DataCancelar): RespuestaJson {
  if (data?.ok) {
    return { code: 200, body: { ok: true, cancela_al_fin: data.cancela_al_fin, fecha: data.fecha ?? null } }
  }
  if (data?.error) console.error("[ia/cancelar] el operador respondió con error:", status, data.error)
  if (status === 404) {
    return { code: 404, body: { ok: false, error: "Todavía no tienes una suscripción activa que cancelar." } }
  }
  return { code: 502, body: { ok: false, error: "No se pudo actualizar tu suscripción. Intenta de nuevo." } }
}
