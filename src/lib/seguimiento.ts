import type { Db } from "../adapters/db";
import { ETAPAS_CERRADAS } from "../adapters/db";
import type { EnviadorWhatsApp } from "../adapters/whatsapp";
import { numeroHabilitado } from "./habilitados";

/**
 * Secuencia de seguimiento para quien no agendó, contada desde su último mensaje.
 * Cada plantilla hay que crearla y aprobarla en Meta con estos nombres (categoría marketing, idioma es_AR).
 * Parámetro {{1}}: nombre del paciente.
 */
export const SECUENCIA_SEGUIMIENTO = [
  { plantilla: "dentisalud_seguimiento_1d", horas: 24 },
  { plantilla: "dentisalud_seguimiento_3d", horas: 72 },
  { plantilla: "dentisalud_seguimiento_7d", horas: 168 },
  { plantilla: "dentisalud_seguimiento_30d", horas: 720 },
];

/** Corre en el cron: envía los seguimientos vencidos de quienes siguen sin agendar. */
export async function enviarSeguimientosVencidos(db: Db, whatsapp: EnviadorWhatsApp, habilitados?: string) {
  let enviados = 0;
  for (const s of await db.seguimientosVencidos()) {
    const { etapa, contacto_id, contactos } = s.prospectos;
    // A quien se derivó por una urgencia o una queja lo sigue una persona, no una plantilla de venta.
    const loSigueElEquipo = contactos.derivaciones.some((d) => /^(urgencia|queja):/.test(d.motivo));
    if (
      ETAPAS_CERRADAS.includes(etapa) ||
      contactos.canal !== "whatsapp" ||
      !numeroHabilitado(contactos.canal_id, habilitados) ||
      loSigueElEquipo ||
      (await db.botPausado(contacto_id))
    ) {
      await db.marcarSeguimiento(s.id, "cancelado");
      continue;
    }
    try {
      const id = await whatsapp.enviarPlantilla(contactos.canal_id, s.plantilla, [contactos.nombre ?? "¿cómo estás?"]);
      await db.guardarMensaje(contacto_id, "agente", `[Seguimiento automático: ${s.plantilla}]`, id);
      await db.marcarSeguimiento(s.id, "enviado");
      enviados++;
    } catch (e) {
      console.error(JSON.stringify({ evento: "error_seguimiento", id: s.id, error: String(e) }));
    }
  }
  return enviados;
}
