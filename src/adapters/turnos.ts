import type { Env } from "../types/env";

/**
 * Todo lo que el agente necesita de la agenda. El agente no sabe si detrás hay API de Benty,
 * enlace de reserva u otro sistema: solo cambia la implementación.
 */
export interface ConectorTurnos {
  consultarDisponibilidad(
    desde: string,
    hasta: string,
    tratamiento?: string,
  ): Promise<{ tipo: "horarios"; horarios: { inicio: string; profesional?: string }[] } | { tipo: "enlace"; enlace: string; nota: string }>;
}

/** Modo actual: Benty sin API. El agente comparte el enlace de reserva online y el equipo confirma. */
class ConectorEnlaceBenty implements ConectorTurnos {
  constructor(private enlace: string) {}
  async consultarDisponibilidad() {
    return {
      tipo: "enlace" as const,
      enlace: this.enlace,
      nota: this.enlace
        ? "No hay acceso directo a la agenda. Compartí el enlace para que el paciente elija horario."
        : "No hay enlace configurado. No prometas buscar horarios: pedí sus franjas preferidas y, cuando las diga, usá derivar_a_persona.",
    };
  }
}

// TODO(fase 3): ConectorApiBenty cuando haya acceso de administrador y se confirme la API.
export function crearConectorTurnos(env: Env): ConectorTurnos {
  return new ConectorEnlaceBenty(env.BENTY_ENLACE_RESERVA ?? "");
}
