import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { interpretarRegistro } from "@/lib/trial-registro"

type Status = "idle" | "submitting" | "success" | "error"

const track = (evento: string, meta?: Record<string, unknown>) =>
  (window as unknown as { nxTrack?: (e: string, m?: Record<string, unknown>) => void }).nxTrack?.(evento, meta)

// Prueba gratis SELF-SERVE (7 días): registra el correo en el operador
// (POST /api-op/trial/registro), que emite el código de descarga, manda el
// correo con instrucciones y devuelve la URL firmada para bajar al instante. Si el
// correo ya tenía prueba, el código va sólo al buzón (ver src/lib/trial-registro.ts).
export default function DemoForm() {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [company, setCompany] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [codigo, setCodigo] = useState<string | null>(null)
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)
  const [reenviado, setReenviado] = useState(false)
  const [correoEnviado, setCorreoEnviado] = useState(true)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setStatus("submitting")
    setErrorMsg(null)
    try {
      const res = await fetch("/api-op/trial/registro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: name, email, empresa: company }),
      })
      const r = interpretarRegistro(res.ok, await res.json().catch(() => ({})))
      if (r.tipo === "error") throw new Error(r.error)
      if (r.tipo === "reenviado") {
        setReenviado(true)
        setStatus("success")
        return
      }
      setCodigo(r.codigo)
      setDownloadUrl(r.url)
      setCorreoEnviado(r.correoEnviado)
      setStatus("success")
      track("demo") // conversión: registro de prueba desde la landing
      if (r.url) window.location.href = r.url // arranca la descarga de una vez
    } catch (err) {
      setStatus("error")
      setErrorMsg(err instanceof Error ? err.message : "Error desconocido.")
    }
  }

  if (status === "success" && reenviado) {
    return (
      <div role="status" className="rounded-lg border border-border bg-background p-6 text-center">
        <p className="text-base font-medium">Este correo ya tiene una prueba registrada.</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Te reenviamos a tu buzón el código de descarga y las instrucciones. Revisa tu bandeja de
          entrada y la carpeta de spam.
        </p>
      </div>
    )
  }

  if (status === "success" && codigo) {
    return (
      <div className="rounded-lg border border-border bg-background p-6 text-center">
        <p className="text-base font-medium">¡Tu prueba de 7 días está lista!</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {downloadUrl ? "La descarga inició automáticamente." : "Usa tu código en el formulario de descarga de arriba."}{" "}
          {correoEnviado && "También te enviamos todo por correo. "}Este es tu código de descarga:
        </p>
        <div className="mt-4 rounded-md border border-dashed border-border bg-muted/40 px-4 py-3 font-mono text-sm tracking-widest break-all">
          {codigo}
        </div>
        {/* La prueba se activa DENTRO del POS; /activar queda como respaldo para un
            launcher que todavía no trae esa opción. Mismo texto que el correo. */}
        <p className="mt-4 text-sm text-muted-foreground">
          {correoEnviado
            ? "Primero confirma tu correo con el enlace que te enviamos (revisa también la carpeta de spam). "
            : "No pudimos enviarte el correo de confirmación. Vuelve a enviar este formulario en unos minutos o, en Nexus POS, presiona «Activar prueba gratis» y luego «Reenviar correo de confirmación». "}
          Después de instalar, abre Nexus POS, escribe este correo (
          <strong className="font-medium text-foreground">{email}</strong>) en «Prueba Nexus gratis 7 días» y
          presiona «Activar prueba gratis».
        </p>
        <p className="mt-3 text-xs text-muted-foreground">
          Si tu Nexus no muestra esa opción, copia la huella del equipo y activa tu prueba en{" "}
          <a href="/activar" className="font-medium text-foreground underline underline-offset-4">
            nexuspos.com.mx/activar
          </a>
          .
        </p>
        {downloadUrl && (
          <Button asChild variant="outline" size="sm" className="mt-4">
            <a href={downloadUrl}>¿No inició? Descargar de nuevo</a>
          </Button>
        )}
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="demo-name">Nombre</Label>
          <Input
            id="demo-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tu nombre"
            disabled={status === "submitting"}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="demo-email">Correo electrónico</Label>
          <Input
            id="demo-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
            disabled={status === "submitting"}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="demo-company">Negocio o empresa (opcional)</Label>
        <Input
          id="demo-company"
          type="text"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          placeholder="Ej. Refaccionaria Demo, Abarrotes Demo"
          disabled={status === "submitting"}
        />
      </div>
      {errorMsg && (
        <p className="text-sm text-destructive" role="alert">
          {errorMsg}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={status === "submitting"}>
        {status === "submitting" ? "Preparando tu descarga..." : "Probar gratis 7 días"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Sin tarjeta. Te enviamos el código de descarga y las instrucciones a tu correo.
      </p>
    </form>
  )
}
