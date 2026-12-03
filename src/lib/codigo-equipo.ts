// El POS muestra en su pantalla "Asistente IA" un código como el de ejemplo de abajo:
// son los primeros 16 caracteres del fp (sha256) de esa instalación. El cliente lo
// copia para contratar. El fp completo se resuelve en el servidor contra installs.
const HEX16 = /^[0-9a-f]{16}$/

/**
 * El único código que puede aparecer en copy, placeholders o ejemplos. Conserva la
 * forma (16 hex en grupos de 4) sin ser de ningún equipo real: el código de un equipo
 * es lo único que hace falta para vincularlo a una cuenta, así que publicar uno de
 * verdad reparte la llave. `tests/codigo-ejemplo.test.ts` falla si entra otro a `src/`.
 */
export const CODIGO_EJEMPLO = "A1B2-C3D4-E5F6-7890"

/** Lo que el cliente teclea → prefijo canónico, o null si no es un código válido. */
export function normalizarCodigo(entrada: string): string | null {
  if (typeof entrada !== "string") return null
  const limpio = entrada.toLowerCase().replace(/[\s-]/g, "")
  return HEX16.test(limpio) ? limpio : null
}

/** Prefijo o fp → el formato que el cliente ve en el POS. */
export function formatearCodigo(fpOPrefijo: string): string {
  if (typeof fpOPrefijo !== "string") return ""
  return fpOPrefijo.slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, "$1-")
}

/**
 * El código con el que trabaja /claim-pos: el de la URL manda y, si no trae uno
 * válido, el que quedó recordado en la pestaña. Los dos pasan por la validación;
 * ninguno se usa tal como llegó.
 */
export function elegirCodigoDeClaim(
  delEnlace: string | null | undefined,
  recordado: string | null | undefined,
): string | null {
  return normalizarCodigo(delEnlace ?? "") ?? normalizarCodigo(recordado ?? "")
}

