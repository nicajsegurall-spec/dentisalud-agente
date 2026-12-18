/** Tipos mínimos del aviso de WhatsApp Cloud API y extracción de mensajes. */

export interface WaMensaje {
  id: string;
  from?: string;
  to?: string;
  timestamp?: string;
  type: string;
  text?: { body: string };
  button?: { text: string };
  interactive?: { button_reply?: { title: string }; list_reply?: { title: string } };
}

export interface WaPayload {
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
        messages?: WaMensaje[];
        message_echoes?: WaMensaje[];
      };
    }>;
  }>;
}

export interface Entrante {
  tipo: "paciente" | "eco_equipo";
  telefono: string;
  messageId: string;
  texto: string;
  nombre?: string;
}

function textoDe(m: WaMensaje): string {
  if (m.type === "text" && m.text) return m.text.body;
  if (m.type === "button" && m.button) return m.button.text;
  const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
  if (r) return r.title;
  return `[Mensaje de tipo ${m.type}]`;
}

export function extraerEntrantes(payload: WaPayload): Entrante[] {
  const salida: Entrante[] = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      if (change.field === "messages") {
        const nombre = v.contacts?.[0]?.profile?.name;
        for (const m of v.messages ?? []) {
          if (m.from) salida.push({ tipo: "paciente", telefono: m.from, messageId: m.id, texto: textoDe(m), nombre });
        }
      } else if (change.field === "smb_message_echoes") {
        // Mensajes que el equipo mandó desde la app de WhatsApp Business (coexistencia).
        // TODO(fase 0): confirmar la forma exacta del aviso con el número real.
        for (const m of v.message_echoes ?? []) {
          if (m.to) salida.push({ tipo: "eco_equipo", telefono: m.to, messageId: m.id, texto: textoDe(m) });
        }
      }
    }
  }
  return salida;
}
