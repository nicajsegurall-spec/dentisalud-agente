import type { Env } from "../types/env";

export interface EnviadorWhatsApp {
  enviarTexto(para: string, texto: string): Promise<string | undefined>;
  /** Plantilla aprobada por Meta: la única forma de escribir pasadas las 24 horas. */
  enviarPlantilla(para: string, nombre: string, parametros: string[]): Promise<string | undefined>;
}

/** Directo con Meta, sin intermediario. Texto libre: solo vale dentro de las 24 horas desde el último mensaje del paciente. */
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

/** Zernio, API v2: https://docs.zernio.com/v2/conversations/send-message */
class ZernioWhatsApp implements EnviadorWhatsApp {
  constructor(private env: Env) {}
  enviarTexto(para: string, texto: string) {
    return this.enviar(para, { message: texto });
  }

  enviarPlantilla(para: string, nombre: string, parametros: string[]) {
    return this.enviar(para, {
      template: {
        name: nombre,
        language: "es_AR",
        components: parametros.length ? [{ type: "body", parameters: parametros.map((text) => ({ type: "text", text })) }] : [],
      },
    });
  }

  private async enviar(para: string, contenido: Record<string, unknown>) {
    if (!this.env.ZERNIO_API_KEY || !this.env.ZERNIO_ACCOUNT_ID) throw new Error("Faltan ZERNIO_API_KEY o ZERNIO_ACCOUNT_ID");
    // Sin teléfono, `para` es el id de la conversación (ver zernio-webhook.ts).
    const destino = /^\d{7,15}$/.test(para) ? { to: `+${para}` } : { conversationId: para };
    const res = await fetch("https://api.zernio.com/v2/messages", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.env.ZERNIO_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({ accountId: this.env.ZERNIO_ACCOUNT_ID, ...destino, ...contenido }),
    });
    if (!res.ok) throw new Error(`Zernio respondió ${res.status}: ${await res.text()}`);
    return ((await res.json()) as { messageId?: string }).messageId;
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
  if (env.APP_ENV !== "production") return new WhatsAppDePrueba();
  // Para sumar otro proveedor (Kapso): una clase acá y su webhook en index.ts. El resto del agente no cambia.
  switch (env.PROVEEDOR_WHATSAPP) {
    case "zernio":
      return new ZernioWhatsApp(env);
    case "meta":
      return new GraphWhatsApp(env);
    default:
      throw new Error(`PROVEEDOR_WHATSAPP desconocido: ${env.PROVEEDOR_WHATSAPP}`);
  }
}
