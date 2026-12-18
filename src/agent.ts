import Anthropic from "@anthropic-ai/sdk";
import { ROUTER_PROMPT, SYSTEM_PROMPT } from "./lib/config";
import { TOOLS } from "./tools/definitions";
import { ejecutarHerramienta, type Dependencias } from "./tools/handlers";
import type { Rol } from "./adapters/db";

// Haiku clasifica cada mensaje y atiende lo simple; Sonnet se encarga de la venta.
export const MODELO_SIMPLE = "claude-haiku-5-5";
export const MODELO_VENTA = "claude-sonnet-5-5";
const MAX_VUELTAS = 4;

export type Nivel = "simple" | "venta";
type Historial = { rol: Rol; texto: string }[];

export async function clasificar(client: Anthropic, ultimoMensaje: string): Promise<Nivel> {
  try {
    const r = await client.messages.create({
      model: MODELO_SIMPLE,
      max_tokens: 1024,
      system: ROUTER_PROMPT,
      output_config: {
        effort: "low",
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: { nivel: { type: "string", enum: ["simple", "venta"] } },
            required: ["nivel"],
          },
        },
      },
      messages: [{ role: "user", content: ultimoMensaje }],
    });
    const texto = r.content.find((b) => b.type === "text");
    return texto && texto.type === "text" && JSON.parse(texto.text).nivel === "simple" ? "simple" : "venta";
  } catch {
    return "venta"; // ante cualquier error, el modelo más capaz
  }
}

/** Pasa el historial guardado al formato de mensajes. El equipo cuenta como "assistant". */
export function aMensajes(historial: Historial): Anthropic.Beta.Messages.BetaMessageParam[] {
  const mensajes: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  for (const m of historial) {
    const role = m.rol === "paciente" ? "user" : "assistant";
    const texto = m.rol === "equipo" ? `[Respondió una persona del equipo] ${m.texto}` : m.texto;
    const ultimo = mensajes.at(-1);
    if (ultimo && ultimo.role === role && typeof ultimo.content === "string") ultimo.content += `\n${texto}`;
    else mensajes.push({ role, content: texto });
  }
  while (mensajes.length && mensajes[0].role !== "user") mensajes.shift();
  return mensajes;
}

/** Respuesta del agente al último mensaje del paciente, o null si no hay que enviar nada. */
export async function responder(client: Anthropic, contactoId: string, historial: Historial, deps: Dependencias) {
  const ultimo = historial.at(-1);
  if (!ultimo || ultimo.rol !== "paciente") return null;

  const nivel = await clasificar(client, ultimo.texto);
  const model = nivel === "simple" ? MODELO_SIMPLE : MODELO_VENTA;
  const messages = aMensajes(historial);
  const hoy = new Date().toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "full" });

  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const response = await client.beta.messages.create({
      model,
      max_tokens: 4096,
      // El guion fijo va en caché; la fecha va aparte para no romperla.
      system: [
        { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
        { type: "text", text: `Hoy es ${hoy}.` },
      ],
      tools: TOOLS,
      output_config: { effort: "low" },
      messages,
      // Si un filtro de seguridad de Sonnet rechaza por error, el servidor reintenta con otro modelo.
      ...(model === MODELO_VENTA ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });

    if (response.stop_reason === "refusal") return null; // queda para el equipo en la bandeja
    if (response.stop_reason !== "tool_use") {
      const texto = response.content
        .map((b) => (b.type === "text" ? b.text : ""))
        .join("\n")
        .trim();
      return texto ? { texto, modelo: model, nivel } : null;
    }

    messages.push({ role: "assistant", content: response.content });
    const resultados: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
    for (const bloque of response.content) {
      if (bloque.type !== "tool_use") continue;
      try {
        resultados.push({ type: "tool_result", tool_use_id: bloque.id, content: await ejecutarHerramienta(bloque.name, bloque.input, contactoId, deps) });
      } catch (e) {
        resultados.push({ type: "tool_result", tool_use_id: bloque.id, content: String(e), is_error: true });
      }
    }
    messages.push({ role: "user", content: resultados });
  }
  return null;
}
