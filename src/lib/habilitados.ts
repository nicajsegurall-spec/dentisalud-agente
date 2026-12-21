/**
 * A quién le puede responder el agente: "todos", o una lista de números separados por coma.
 * Sin configurar no responde a nadie, para que una prueba no le escriba a los contactos reales del número.
 */
export function numeroHabilitado(telefono: string, habilitados?: string): boolean {
  if (habilitados?.trim().toLowerCase() === "todos") return true;
  // Los últimos 10 dígitos son iguales con o sin +54 9.
  const fin = (n: string) => n.replace(/\D/g, "").slice(-10);
  return (habilitados ?? "").split(",").some((n) => fin(n).length === 10 && fin(n) === fin(telefono));
}
