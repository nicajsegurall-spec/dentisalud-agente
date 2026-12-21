import type Anthropic from "@anthropic-ai/sdk";

export const TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "guardar_prospecto",
    description:
      "Guarda lo que sabemos del paciente. Usala apenas aprendas algo nuevo: tratamiento de interés, urgencia, obra social, etapa o motivo por el que no avanza. La etapa perdido corta los seguimientos: usala solo si pide que no le escriban más o dice que no le interesa, no si está dudando. Mandá null en lo que no cambia.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        tratamiento_interes: { type: ["string", "null"] },
        urgencia: { anyOf: [{ type: "string", enum: ["baja", "media", "alta"] }, { type: "null" }] },
        obra_social: { type: ["string", "null"] },
        etapa: { anyOf: [{ type: "string", enum: ["nuevo", "calificado", "turno_ofrecido", "turno_agendado", "perdido"] }, { type: "null" }] },
        motivo_no_compra: { type: ["string", "null"] },
        notas: { type: ["string", "null"] },
      },
      required: ["tratamiento_interes", "urgencia", "obra_social", "etapa", "motivo_no_compra", "notas"],
    },
  },
  {
    name: "consultar_disponibilidad",
    description: "Busca turnos disponibles. Puede devolver horarios concretos o un enlace de reserva para compartir.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        desde: { type: "string", description: "Fecha ISO desde" },
        hasta: { type: "string", description: "Fecha ISO hasta" },
        tratamiento: { type: ["string", "null"] },
      },
      required: ["desde", "hasta", "tratamiento"],
    },
  },
  {
    name: "derivar_a_persona",
    description:
      "Pasa la conversación al equipo y pausa al asistente en este chat. Para urgencias, dudas clínicas, quejas o pedidos de hablar con una persona.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        motivo: { type: "string", enum: ["urgencia", "duda_clinica", "queja", "pide_persona", "otro"] },
        detalle: { type: "string" },
      },
      required: ["motivo", "detalle"],
    },
  },
];
