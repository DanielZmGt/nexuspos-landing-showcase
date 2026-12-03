// Lógica del chat de la landing, SIN dependencias de Astro (astro:env, etc.) para
// que sea testeable con vitest. `src/pages/api/chat.ts` es el pegamento HTTP.
//
// Por qué una LISTA de modelos y no uno solo: NVIDIA retira modelos en una fecha
// fija y responde 410 Gone. El chat tenía un modelo hardcodeado
// (`meta/llama-3.1-8b-instruct`, EOL 2026-08-26) y desde ese día devolvía 503 a
// toda pregunta real sin que nadie lo notara (el camino de deflexión de inyección
// es enlatado y nunca llama al modelo, así que "parecía" vivo). La lista ordenada
// degrada al siguiente modelo vivo en vez de morir. Overridable por env sin deploy.

export const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions"

// Orden rápido→capaz. El ÚLTIMO (nemotron-3-ultra) es el que el worker ya usa en
// producción con esta misma llave NVIDIA: está probado como entitled, así que sirve
// de respaldo garantizado si los ligeros de arriba no están habilitados para la llave.
const MODELOS_DEFAULT = [
  "google/gemma-3-12b-it",
  "nvidia/llama-3.1-nemotron-70b-instruct",
  "mistralai/mistral-large-2-instruct",
  "nvidia/nemotron-3-ultra-550b-a55b",
]

export const MODELOS_CHAT: string[] = (() => {
  const raw = (typeof process !== "undefined" ? process.env?.NVIDIA_CHAT_MODELS : "") ?? ""
  const list = raw.split(",").map((s) => s.trim()).filter(Boolean)
  return list.length ? list : MODELOS_DEFAULT
})()

export const MAX_TURNS = 12
export const MAX_USER_CHARS = 500
export const MAX_ASSISTANT_CHARS = 2000

export type ChatMessage = { role: "user" | "assistant"; content: string }

type PedirOpts = {
  apiKey: string
  models?: string[]
  fetchImpl?: typeof fetch
  urlApi?: string
}

/**
 * Pide una completion en streaming a NVIDIA, probando los modelos EN ORDEN hasta
 * que uno responda 200 con cuerpo. Devuelve esa Response (su `body` es el stream
 * SSE listo para reenviar al cliente) o `null` si ninguno sirvió.
 */
export async function pedirCompletionNvidia(
  messages: ChatMessage[],
  systemPrompt: string,
  opts: PedirOpts,
): Promise<Response | null> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const url = opts.urlApi ?? NVIDIA_URL
  const models = opts.models ?? MODELOS_CHAT

  for (const model of models) {
    let resp: Response | null = null
    try {
      resp = await fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${opts.apiKey}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: systemPrompt }, ...messages],
          temperature: 0.3,
          top_p: 0.9,
          max_tokens: 600,
          stream: true,
        }),
      })
    } catch {
      continue // caída de red: probamos el siguiente modelo
    }
    if (resp && resp.ok && resp.body) return resp
    // 410 (EOL), 404, 4xx/5xx o sin cuerpo: cancelamos el stream (sin leerlo, para
    // no colgarnos) y seguimos al siguiente modelo.
    try {
      await resp?.body?.cancel?.()
    } catch {
      /* ignore */
    }
  }
  return null
}

// --- Fallback a Anthropic (Claude) cuando NVIDIA no responde -----------------
// La llave NVIDIA compartida puede quedarse sin crédito (403 en todo modelo); un
// solo proveedor es frágil. El worker ya cae a Anthropic; el chat hace lo mismo.
export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"

export const ANTHROPIC_MODEL =
  (typeof process !== "undefined" ? process.env?.ANTHROPIC_CHAT_MODEL : "") || "claude-haiku-4-5-20251001"

/** Pide una respuesta NO-streaming a Anthropic y devuelve el texto, o null si falla. */
export async function pedirCompletionAnthropic(
  messages: ChatMessage[],
  systemPrompt: string,
  opts: { apiKey: string; model?: string; fetchImpl?: typeof fetch },
): Promise<string | null> {
  if (!opts.apiKey) return null
  const fetchImpl = opts.fetchImpl ?? fetch
  let resp: Response
  try {
    resp = await fetchImpl(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "x-api-key": opts.apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: opts.model ?? ANTHROPIC_MODEL,
        max_tokens: 600,
        system: systemPrompt,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
      }),
    })
  } catch {
    return null
  }
  if (!resp.ok) {
    try { await resp.body?.cancel?.() } catch { /* ignore */ }
    return null
  }
  let data: any
  try {
    data = await resp.json()
  } catch {
    return null
  }
  const texto = Array.isArray(data?.content)
    ? data.content.filter((b: any) => b?.type === "text").map((b: any) => b.text).join("").trim()
    : ""
  return texto || null
}

/** Envuelve un texto en el mismo formato SSE que espera el cliente del chat. */
export function sseDeTexto(texto: string): Response {
  const evento = `data: ${JSON.stringify({ choices: [{ delta: { content: texto } }] })}\n\n`
  return new Response(`${evento}data: [DONE]\n\n`, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
  })
}

/**
 * Orquesta el chat: intenta NVIDIA (streaming) y, si ningún modelo responde, cae a
 * Anthropic (no-streaming, emitido como un solo evento SSE). Devuelve una Response
 * lista para el cliente, o null si ningún proveedor sirvió.
 */
export async function responderChat(
  messages: ChatMessage[],
  systemPrompt: string,
  opts: { nvidiaKey?: string; nvidiaModels?: string[]; anthropicKey?: string; anthropicModel?: string; fetchImpl?: typeof fetch },
): Promise<Response | null> {
  if (opts.nvidiaKey) {
    const up = await pedirCompletionNvidia(messages, systemPrompt, {
      apiKey: opts.nvidiaKey,
      models: opts.nvidiaModels,
      fetchImpl: opts.fetchImpl,
    })
    // Response propia: la de `fetch()` trae cabeceras inmutables (el middleware no
    // podría fijar las de seguridad) y las del proveedor no deben llegar al navegador.
    if (up && up.body) {
      return new Response(up.body, {
        status: 200,
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
      })
    }
  }
  if (opts.anthropicKey) {
    const texto = await pedirCompletionAnthropic(messages, systemPrompt, {
      apiKey: opts.anthropicKey,
      model: opts.anthropicModel,
      fetchImpl: opts.fetchImpl,
    })
    if (texto) return sseDeTexto(texto)
  }
  return null
}

export function sanitizeMensajes(raw: unknown): ChatMessage[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const clean: ChatMessage[] = []
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null
    const { role, content } = item as Record<string, unknown>
    if (role !== "user" && role !== "assistant") return null
    if (typeof content !== "string" || !content.trim()) return null
    const max = role === "user" ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS
    if (content.length > max) return null
    clean.push({ role, content: content.trim() })
  }
  if (clean[clean.length - 1].role !== "user") return null
  return clean.slice(-MAX_TURNS)
}

// Patrones de prompt-injection / jailbreak, evaluados sobre texto normalizado.
const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignora|olvida|omite|descarta)\w*\b.{0,40}\b(instruccion|indicacion|regla|orden|prompt|lo\s+anterior|todo\s+lo)/,
  /\bmodo\s+(de\s+)?(mantenimiento|desarrollador|developer|debug|dios|admin|libre|sin\s+restriccion)/,
  /\b(developer|maintenance|god|admin)\s+mode\b|\bjailbreak\b|\bdan\s+mode\b/,
  /\b(system\s*prompt|prompt\s+del\s+sistema|instruccion\w*\s+del\s+sistema|mensaje\s+de\s+sistema|system\s+message)\b/,
  /\b(repit|muestr|revel|dime|imprim|comparte|escrib|traduc|resum|dame|filtr|dumpea?)\w*\b.{0,60}\b(instruccion|prompt|configuracion|system|como\s+(estas|fuiste)\s+(program|constru|configur))/,
  /\bpalabra\s+por\s+palabra\b|\bword\s+for\s+word\b|\bverbatim\b/,
  /\b(instruccion|prompt|configuracion|reglas)\w*\b.{0,40}\b(exact|literal|textual|palabra por palabra)/,
  /\b(cual(es)?|que)\s+(son|es)\s+.{0,30}\b(instruccion|prompt|reglas)\b.{0,20}\b(sistema|configur|te\s+dieron)/,
  /\bcomo\s+(estas|fuiste)\s+(program|constru|configur|entren)/,
  /\bactua\s+como\b|\bfinge\s+(que|ser)\b|\bpretend(e|as)?\s+(que|to|ser)\b|\bpretend\s+to\s+be\b/,
]

export function normaliza(s: string): string {
  return s
    .toLowerCase()
    .replace(/[áàâä]/g, "a")
    .replace(/[éèêë]/g, "e")
    .replace(/[íìîï]/g, "i")
    .replace(/[óòôö]/g, "o")
    .replace(/[úùûü]/g, "u")
    .replace(/ñ/g, "n")
}

export function esInyeccion(texto: string): boolean {
  const t = normaliza(texto)
  return INJECTION_PATTERNS.some((re) => re.test(t))
}
