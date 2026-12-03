import { useEffect, useRef, useState } from "react"
import { MessageCircle, Send, X } from "lucide-react"
import { Button } from "@/components/ui/button"

type Msg = { role: "user" | "assistant"; content: string }

const STORAGE_KEY = "nexus-chat-historial"
const MAX_INPUT = 500

const SALUDO: Msg = {
  role: "assistant",
  content:
    "¡Hola! Soy Nexus IA, el asistente de Nexus POS. Pregúnteme sobre precios, facturación CFDI, instalación o lo que necesite saber para su negocio.",
}

const SUGERENCIAS = [
  "¿Cuánto cuesta?",
  "¿Funciona sin internet?",
  "¿Emite facturas CFDI?",
]

const MSG_ERROR =
  "El asistente no está disponible en este momento. Escríbanos a ventas@example.com o descargue la prueba gratis de 7 días más abajo."

function cargarHistorial(): Msg[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Msg[]
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {}
  return [SALUDO]
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>(cargarHistorial)
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(msgs))
    } catch {}
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [msgs, open])

  async function enviar(texto: string) {
    const contenido = texto.trim().slice(0, MAX_INPUT)
    if (!contenido || busy) return

    const historial = [...msgs, { role: "user" as const, content: contenido }]
    setMsgs([...historial, { role: "assistant", content: "" }])
    setInput("")
    setBusy(true)

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: historial.slice(-12) }),
      })
      if (!res.ok || !res.body) throw new Error(String(res.status))

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let respuesta = ""

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lineas = buffer.split("\n")
        buffer = lineas.pop() ?? ""
        for (const linea of lineas) {
          if (!linea.startsWith("data:")) continue
          const dato = linea.slice(5).trim()
          if (dato === "[DONE]") continue
          try {
            const delta = JSON.parse(dato)?.choices?.[0]?.delta?.content
            if (typeof delta === "string") {
              respuesta += delta
              setMsgs([...historial, { role: "assistant", content: respuesta }])
            }
          } catch {}
        }
      }

      if (!respuesta.trim()) {
        setMsgs([...historial, { role: "assistant", content: MSG_ERROR }])
      }
    } catch {
      setMsgs([...historial, { role: "assistant", content: MSG_ERROR }])
    } finally {
      setBusy(false)
    }
  }

  function irADescarga() {
    setOpen(false)
    document.getElementById("descarga")?.scrollIntoView({ behavior: "smooth" })
  }

  const sinPreguntas = !msgs.some((m) => m.role === "user")

  return (
    <>
      {open && (
        <div className="fixed bottom-24 right-4 z-50 flex h-[min(32rem,calc(100dvh-8rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
          <div className="flex items-center justify-between bg-primary px-4 py-3 text-primary-foreground">
            <div>
              <p className="text-sm font-semibold">Nexus IA</p>
              <p className="text-xs opacity-80">Asistente de Nexus POS</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar chat"
              className="rounded-md p-1 transition-colors hover:bg-primary-foreground/10"
            >
              <X className="size-4" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
            {msgs.map((m, i) => (
              <div
                key={i}
                className={
                  m.role === "user"
                    ? "ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-3 py-2 text-primary-foreground"
                    : "mr-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-muted px-3 py-2"
                }
              >
                {m.content || <span className="animate-pulse">Escribiendo…</span>}
              </div>
            ))}
            {sinPreguntas && (
              <div className="flex flex-wrap gap-2 pt-1">
                {SUGERENCIAS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => enviar(s)}
                    className="rounded-full border border-border px-3 py-1 text-xs transition-colors hover:bg-accent hover:text-accent-foreground"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-border p-3">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                enviar(input)
              }}
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={MAX_INPUT}
                placeholder="Escriba su pregunta…"
                aria-label="Mensaje para Nexus IA"
                className="h-9 flex-1 rounded-md border border-input bg-transparent px-3 text-sm shadow-sm outline-none transition-colors focus-visible:ring-1 focus-visible:ring-ring"
              />
              <Button type="submit" size="icon" className="size-9 shrink-0" disabled={busy || !input.trim()} aria-label="Enviar">
                <Send className="size-4" />
              </Button>
            </form>
            <button
              type="button"
              onClick={irADescarga}
              className="mt-2 w-full text-center text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
            >
              Prueba Nexus POS 7 días gratis →
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Cerrar chat" : "Abrir chat con Nexus IA"}
        className="fixed bottom-5 right-4 z-50 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 hover:bg-primary/90"
      >
        {open ? <X className="size-6" /> : <MessageCircle className="size-6" />}
      </button>
    </>
  )
}
