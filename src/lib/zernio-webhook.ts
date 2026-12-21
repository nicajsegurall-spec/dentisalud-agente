import type { Entrante } from "./whatsapp-webhook";

/** Campos que usamos de los avisos de mensajes de Zernio, versión 2. */
export interface ZernioEvento {
  type?: string;
  data?: {
    conversation?: { id?: string; participantId?: string | null };
    object?: {
      id?: string;
      accountId?: string;
      message?: string | null;
      senderName?: string | null;
      senderPhoneNumber?: string;
      sentVia?: string | null;
      sentAt?: string;
      attachments?: { type: string }[];
      deliveryError?: { code?: number; title?: string; message?: string };
    };
  };
}

const HORA_MS = 3_600_000;

/** "+54 9 11..." -> "54911...". undefined si no es un teléfono (WhatsApp puede ocultar el número). */
function soloTelefono(valor?: string | null): string | undefined {
  const t = valor?.replace(/^\+/, "").replace(/[\s-]/g, "");
  return t && /^\d{7,15}$/.test(t) ? t : undefined;
}

export function extraerEntrantesZernio(evento: ZernioEvento, accountId: string): Entrante[] {
  const m = evento.data?.object;
  const conversacion = evento.data?.conversation;
  if (!m?.id || !conversacion || m.accountId !== accountId) return [];

  const recibido = evento.type === "message.received";
  if (!recibido) {
    if (evento.type !== "message.sent") return [];
    // sentVia null: lo escribieron en el celular. "human": en la bandeja de Zernio. El resto lo mandó un sistema, como este agente.
    if (m.sentVia && m.sentVia !== "human") return [];
    // Al conectar el número se sincroniza el historial: un mensaje viejo no tiene que pausar al agente.
    if (m.sentAt && Date.now() - Date.parse(m.sentAt) > HORA_MS) return [];
  }

  // Sin teléfono, el chat se identifica por la conversación de Zernio, que también sirve para responder.
  const telefono =
    soloTelefono(conversacion.participantId) ?? (recibido ? soloTelefono(m.senderPhoneNumber) : undefined) ?? conversacion.id;
  if (!telefono) return [];

  return [
    {
      tipo: recibido ? "paciente" : "eco_equipo",
      telefono,
      messageId: m.id,
      texto: m.message || `[Mensaje de tipo ${m.attachments?.[0]?.type ?? "desconocido"}]`,
      ...(recibido && m.senderName ? { nombre: m.senderName } : {}),
    },
  ];
}
