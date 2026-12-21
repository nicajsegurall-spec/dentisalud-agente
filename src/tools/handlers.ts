import { ETAPAS_CERRADAS, type Db, type Etapa } from "../adapters/db";
import type { ConectorTurnos } from "../adapters/turnos";

export interface Dependencias {
  db: Db;
  turnos: ConectorTurnos;
  pausaBotHoras: number;
}

export async function ejecutarHerramienta(nombre: string, input: unknown, contactoId: string, deps: Dependencias): Promise<string> {
  const datos = (input ?? {}) as Record<string, unknown>;
  switch (nombre) {
    case "guardar_prospecto": {
      const cambios = Object.fromEntries(Object.entries(datos).filter(([, v]) => v !== null));
      if (Object.keys(cambios).length) await deps.db.actualizarProspecto(contactoId, cambios);
      if (ETAPAS_CERRADAS.includes(cambios.etapa as Etapa)) await deps.db.cancelarSeguimientos(contactoId);
      // Lo que el modelo escribe antes de usar una herramienta no se envía: sin este recordatorio cree que ya contestó.
      return "Guardado. El paciente todavía no recibió ningún mensaje: contestale ahora, empezando por lo que preguntó.";
    }
    case "consultar_disponibilidad": {
      const r = await deps.turnos.consultarDisponibilidad(
        String(datos.desde),
        String(datos.hasta),
        (datos.tratamiento as string | null) ?? undefined,
      );
      await deps.db.actualizarProspecto(contactoId, { etapa: "turno_ofrecido" });
      return JSON.stringify(r);
    }
    case "derivar_a_persona": {
      await deps.db.crearDerivacion(contactoId, `${datos.motivo}: ${datos.detalle}`);
      await deps.db.pausarBot(contactoId, deps.pausaBotHoras);
      return "Derivado. El equipo sigue la conversación; despedite en una oración.";
    }
    default:
      throw new Error(`Herramienta desconocida: ${nombre}`);
  }
}
