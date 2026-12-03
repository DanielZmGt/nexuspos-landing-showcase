import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

// Endpoint del operador que valida el código y devuelve una URL firmada del
// instalador (repo privado en GitHub Releases). El binario no es público:
// sólo se descarga contra un código que el operador emitió.
// Mismo dominio: el endpoint /api-op/[...path].ts reenvía /api-op/* al
// operador (backend del operador, repo aparte), así no hay petición cross-origin ni CORS.
const DESCARGA_ENDPOINT = "/api-op/descarga"

const track = (evento: string, meta?: Record<string, unknown>) =>
  (window as unknown as { nxTrack?: (e: string, m?: Record<string, unknown>) => void }).nxTrack?.(evento, meta)

// "descargado": la descarga ya se disparó. La página no navega (la URL firmada
// responde como adjunto), así que es el momento de avisar lo que viene: el
// cuadro rojo de SmartScreen al abrir el .exe. El detalle vive en #smartscreen.
type Status = "idle" | "submitting" | "descargado"

export default function DescargaForm() {
  const [codigo, setCodigo] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setStatus("submitting")
    setErrorMsg(null)
    try {
      const res = await fetch(DESCARGA_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo: codigo.trim() }),
      })
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string }
      if (!res.ok || !data.url) {
        throw new Error(data.error ?? "No pudimos validar tu código.")
      }
      // Dispara la descarga del instalador.
      track("descarga") // conversión: descarga del instalador con código válido
      setStatus("descargado")
      window.location.href = data.url
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error de red. Intenta de nuevo.")
      setStatus("idle")
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="codigo">Código de descarga</Label>
        <Input
          id="codigo"
          type="text"
          required
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder="Pega aquí tu código"
          autoComplete="off"
          disabled={status === "submitting"}
        />
      </div>
      {errorMsg && (
        <p className="text-sm text-destructive" role="alert">
          {errorMsg}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={status === "submitting"}>
        {status === "submitting"
          ? "Validando…"
          : status === "descargado"
            ? "Descargar de nuevo"
            : "Descargar Nexus POS"}
      </Button>
      {status === "descargado" && (
        <p className="rounded-md border border-rule bg-muted p-4 text-sm leading-relaxed" role="status">
          Tu descarga comenzó. Al abrir el instalador, Windows puede mostrar un aviso rojo: es
          normal.{" "}
          <a href="#smartscreen" className="link-wipe font-medium text-foreground focus-visible:outline-none">
            Mira qué hacer
          </a>
          .
        </p>
      )}
      <p className="text-center text-xs text-muted-foreground">
        Windows 10/11 (64 bits) · siempre la última versión
      </p>
    </form>
  )
}
