import type { Env } from "../types/env";

export interface EnviadorWhatsApp {
  enviarTexto(para: string, texto: string): Promise<string | undefined>;
  /** Plantilla aprobada por Meta: la única forma de escribir pasadas las 24 horas. */
  enviarPlantilla(para: string, nombre: string, parametros: string[]): Promise<string | undefined>;
}

/** Envía texto libre. Solo vale dentro de las 24 horas desde el último mensaje del paciente. */
class GraphWhatsApp implements EnviadorWhatsApp {
  constructor(private env: Env) {}
  async enviarTexto(para: string, texto: string) {
    const url = `https://graph.facebook.com/${this.env.GRAPH_API_VERSION}/${this.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "text", text: { body: texto } }),
    });
    if (!res.ok) throw new Error(`WhatsApp respondió ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { messages?: { id: string }[] };
    return json.messages?.[0]?.id;
  }

  async enviarPlantilla(para: string, nombre: string, parametros: string[]) {
    const url = `https://graph.facebook.com/${this.env.GRAPH_API_VERSION}/${this.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: para,
        type: "template",
        template: {
          name: nombre,
          language: { code: "es_AR" },
          components: parametros.length
            ? [{ type: "body", parameters: parametros.map((text) => ({ type: "text", text })) }]
            : [],
        },
      }),
    });
    if (!res.ok) throw new Error(`WhatsApp respondió ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { messages?: { id: string }[] };
    return json.messages?.[0]?.id;
  }
}

/** En desarrollo no se manda nada: se escribe en el log. */
class WhatsAppDePrueba implements EnviadorWhatsApp {
  async enviarTexto(para: string, texto: string) {
    console.log(JSON.stringify({ evento: "whatsapp_simulado", para, texto }));
    return `simulado-${crypto.randomUUID()}`;
  }
  async enviarPlantilla(para: string, nombre: string, parametros: string[]) {
    console.log(JSON.stringify({ evento: "plantilla_simulada", para, nombre, parametros }));
    return `simulado-${crypto.randomUUID()}`;
  }
}

export function crearEnviador(env: Env): EnviadorWhatsApp {
  return env.APP_ENV === "production" ? new GraphWhatsApp(env) : new WhatsAppDePrueba();
}
