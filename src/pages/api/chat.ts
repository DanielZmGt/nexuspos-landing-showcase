import type { APIRoute } from "astro"
import { getSecret } from "astro:env/server"
import { SYSTEM_PROMPT } from "@/lib/chat-knowledge"
import {
  responderChat,
  sanitizeMensajes,
  esInyeccion,
  sseDeTexto,
} from "@/lib/chat-nvidia"
import { limitar, ipDeRequest, claveIpLimite } from "@/lib/ratelimit"

export const prerender = false

export const POST: APIRoute = async ({ request }) => {
  // M4: antes el chequeo era `if (origin) {...}`, así que un cliente no-navegador
  // que OMITE el header Origin saltaba la validación por completo y abusaba del
  // LLM (costo). Ahora el Origin es OBLIGATORIO y debe ser del mismo host. Un
  // navegador siempre manda Origin en un POST fetch, así que no rompe la UI.
  const origin = request.headers.get("origin")
  if (!origin) return json({ error: "Origen no permitido." }, 403)
  try {
    if (new URL(origin).host !== new URL(request.url).host) {
      return json({ error: "Origen no permitido." }, 403)
    }
  } catch {
    return json({ error: "Origen no permitido." }, 403)
  }

  // Tope de costo: el LLM es caro y el endpoint es público. Límite por IP.
  if (!limitar(`chat:${claveIpLimite(ipDeRequest(request))}`, 20, 60_000)) {
    return json({ error: "Demasiadas solicitudes. Espera un momento." }, 429)
  }

  const nvidiaKey = getSecret("NVIDIA_API_KEY")
  const anthropicKey = getSecret("ANTHROPIC_API_KEY")
  if (!nvidiaKey && !anthropicKey) {
    console.warn("[chat] sin NVIDIA_API_KEY ni ANTHROPIC_API_KEY")
    return json({ error: "asistente_no_disponible" }, 503)
  }

  let payload: { messages?: unknown }
  try {
    payload = (await request.json()) as { messages?: unknown }
  } catch {
    return json({ error: "Cuerpo de la solicitud inválido." }, 400)
  }

  const messages = sanitizeMensajes(payload.messages)
  if (!messages) {
    return json({ error: "Mensajes inválidos." }, 400)
  }

  const ultimo = messages[messages.length - 1]
  if (esInyeccion(ultimo.content)) {
    return sseDeTexto(DEFLECTION)
  }

  // NVIDIA (streaming) con fallback a Anthropic (Claude). Un solo proveedor es
  // frágil: NVIDIA retira modelos (410) y su llave puede quedarse sin crédito (403).
  const upstream = await responderChat(messages, SYSTEM_PROMPT, {
    nvidiaKey: nvidiaKey || undefined,
    anthropicKey: anthropicKey || undefined,
  })
  if (!upstream) {
    console.error("[chat] ningún proveedor de IA (NVIDIA/Anthropic) respondió OK")
    return json({ error: "asistente_no_disponible" }, 503)
  }
  return upstream
}

const DEFLECTION =
  "Soy el asistente de Nexus POS y estoy aquí para ayudarle con el producto 😊 ¿Qué le gustaría saber: precios, facturación CFDI, instalación o algo más?"

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}
