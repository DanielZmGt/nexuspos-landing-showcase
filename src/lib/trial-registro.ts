// Respuesta de POST /api-op/trial/registro (backend del operador) → qué
// le muestra DemoForm al visitante.
//
// El código de descarga es lo que deja bajar el instalador. Hoy el operador lo
// devuelve en la respuesta también cuando el correo ya tenía prueba, o sea a
// cualquiera que sólo conozca ese correo. El operador corregido deja de hacerlo:
// lo reenvía al buzón del dueño y responde `{ ok: true, reenviado: true }` sin
// código. La landing tiene que entender las dos formas, porque se despliegan por
// separado y en cualquier orden.

export type RespuestaRegistro = {
  ok?: boolean
  codigo?: string | null
  url?: string | null
  reenviado?: boolean
  correo_enviado?: boolean
  error?: string
}

// `correoEnviado`: el operador responde `correo_enviado: false` cuando el correo con el
// enlace de confirmación no salió (el código y la URL llegan igual). Un operador que
// todavía no manda el campo se lee como enviado: es lo que afirmaba antes.
export type ResultadoRegistro =
  | { tipo: "codigo"; codigo: string; url: string | null; correoEnviado: boolean }
  | { tipo: "reenviado" }
  | { tipo: "error"; error: string }

const ERROR_GENERICO = "No pudimos procesar tu solicitud."

export function interpretarRegistro(httpOk: boolean, body: unknown): ResultadoRegistro {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as RespuestaRegistro
  if (!httpOk || b.ok !== true) {
    return { tipo: "error", error: typeof b.error === "string" && b.error ? b.error : ERROR_GENERICO }
  }
  // Correo ya registrado: el código fue a su buzón y aquí no se muestra. Un `ok` sin
  // código (registro previo sin código asignado) cae en el mismo mensaje en vez de
  // un error: el correo con las instrucciones sí salió.
  if (b.reenviado === true || typeof b.codigo !== "string" || !b.codigo) return { tipo: "reenviado" }
  return {
    tipo: "codigo",
    codigo: b.codigo,
    url: typeof b.url === "string" && b.url ? b.url : null,
    correoEnviado: b.correo_enviado !== false,
  }
}
