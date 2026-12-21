import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "./types/env";
import { Db, ETAPAS_CERRADAS, type Etapa } from "./adapters/db";
import { crearEnviador } from "./adapters/whatsapp";
import { crearConectorTurnos } from "./adapters/turnos";
import { verificarFirmaZernio, verifyMetaSignature } from "./lib/signature";
import { extraerEntrantes, type Entrante, type WaPayload } from "./lib/whatsapp-webhook";
import { extraerEntrantesZernio, type ZernioEvento } from "./lib/zernio-webhook";
import { numeroHabilitado } from "./lib/habilitados";
import { autorizado, pedirLogin } from "./lib/auth";
import { PANEL_HTML } from "./panel/html";
import { responder } from "./agent";
import { enviarSeguimientosVencidos, SECUENCIA_SEGUIMIENTO } from "./lib/seguimiento";

const ETAPAS: Etapa[] = ["nuevo", "calificado", "turno_ofrecido", "turno_agendado", "atendido", "perdido"];

/** La gente escribe en varios mensajes cortos: se espera a que termine para contestar una sola vez. */
const ESPERA_MS = 5_000;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "GET" && pathname === "/health") return json({ ok: true, bot: env.BOT_ENABLED !== "false" });

    if (pathname === "/webhook/whatsapp") {
      if (request.method === "GET") return verificarWebhook(url, env);
      if (request.method === "POST") return recibirWhatsApp(request, env, ctx);
    }

    if (pathname === "/webhook/zernio" && request.method === "POST") return recibirZernio(request, env, ctx);

    // TODO(fase 2): /webhook/instagram con el mismo agente.

    if (pathname === "/panel" || pathname.startsWith("/api/")) {
      if (!autorizado(request, env)) return pedirLogin();
      if (pathname === "/panel") return new Response(PANEL_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      return apiPanel(request, pathname, env);
    }

    return new Response("Not Found", { status: 404 });
  },

  // Seguimiento de ventas no concretadas: cron cada hora (wrangler.toml).
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (env.BOT_ENABLED === "false") return;
    ctx.waitUntil(
      enviarSeguimientosVencidos(new Db(env), crearEnviador(env), env.NUMEROS_HABILITADOS).then((n) =>
        console.log(JSON.stringify({ evento: "seguimientos_enviados", cantidad: n })),
      ),
    );
  },
};

function verificarWebhook(url: URL, env: Env): Response {
  const ok =
    url.searchParams.get("hub.mode") === "subscribe" &&
    !!env.VERIFY_TOKEN &&
    url.searchParams.get("hub.verify_token") === env.VERIFY_TOKEN;
  return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("Forbidden", { status: 403 });
}

async function recibirWhatsApp(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const cuerpo = await request.text();
  if (!env.APP_SECRET || !(await verifyMetaSignature(cuerpo, request.headers.get("X-Hub-Signature-256"), env.APP_SECRET))) {
    return new Response("Firma inválida", { status: 401 });
  }
  let payload: WaPayload;
  try {
    payload = JSON.parse(cuerpo);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }

  return procesarEnSegundoPlano(extraerEntrantes(payload), env, ctx);
}

async function recibirZernio(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const cuerpo = await request.text();
  if (!(await verificarFirmaZernio(cuerpo, request.headers, env.ZERNIO_WEBHOOK_SECRET ?? ""))) {
    return new Response("Firma inválida", { status: 401 });
  }
  let evento: ZernioEvento;
  try {
    evento = JSON.parse(cuerpo);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }
  if (evento.type === "message.failed") {
    console.error(JSON.stringify({ evento: "mensaje_no_entregado", id: evento.data?.object?.id, error: evento.data?.object?.deliveryError }));
  }
  return procesarEnSegundoPlano(extraerEntrantesZernio(evento, env.ZERNIO_ACCOUNT_ID ?? ""), env, ctx);
}

/** Meta y Zernio esperan un 200 rápido; el trabajo sigue en segundo plano (hasta 30 s en el plan gratis). */
function procesarEnSegundoPlano(entrantes: Entrante[], env: Env, ctx: ExecutionContext): Response {
  ctx.waitUntil(
    procesarEntrantes(entrantes, env).catch((e) => console.error(JSON.stringify({ evento: "error_webhook", error: String(e) }))),
  );
  return json({ ok: true });
}

async function procesarEntrantes(todos: Entrante[], env: Env) {
  const entrantes = todos.filter((e) => numeroHabilitado(e.telefono, env.NUMEROS_HABILITADOS));
  if (entrantes.length < todos.length) console.log(JSON.stringify({ evento: "numero_no_habilitado" }));
  if (!entrantes.length) return;
  const db = new Db(env);
  const pausaHoras = Number(env.PAUSA_BOT_HORAS || "12");

  for (const e of entrantes) {
    const contacto = await db.obtenerContacto("whatsapp", e.telefono, e.nombre);

    if (e.tipo === "eco_equipo") {
      // Una persona respondió desde la app de WhatsApp Business: se guarda y el bot se calla en ese chat.
      if (await db.guardarMensaje(contacto.id, "equipo", e.texto, e.messageId)) {
        await db.pausarBot(contacto.id, pausaHoras);
        await db.resolverDerivaciones(contacto.id);
      }
      continue;
    }

    if (!(await db.guardarMensaje(contacto.id, "paciente", e.texto, e.messageId))) continue; // aviso repetido
    await db.marcarMensajePaciente(contacto.id);
    // Cada mensaje del paciente reinicia la secuencia de seguimiento desde cero.
    await db.reprogramarSeguimientos(contacto.id, SECUENCIA_SEGUIMIENTO);
    if (env.BOT_ENABLED === "false") continue;
    await new Promise((ok) => setTimeout(ok, ESPERA_MS));
    if (!(await db.esUltimoMensaje(contacto.id, e.messageId)) || (await db.botPausado(contacto.id))) continue;
    if (!env.ANTHROPIC_API_KEY) throw new Error("Falta ANTHROPIC_API_KEY");

    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    const r = await responder(client, contacto.id, await db.historial(contacto.id), {
      db,
      turnos: crearConectorTurnos(env),
      pausaBotHoras: pausaHoras,
    });
    // Si mientras tanto escribió el paciente o contestó el equipo, esta respuesta ya no va.
    if (!r || !(await db.esUltimoMensaje(contacto.id, e.messageId))) continue;
    const id = await crearEnviador(env).enviarTexto(e.telefono, r.texto);
    await db.guardarMensaje(contacto.id, "agente", r.texto, id);
    console.log(JSON.stringify({ evento: "respuesta", nivel: r.nivel, modelo: r.modelo }));
  }
}

async function apiPanel(request: Request, pathname: string, env: Env): Promise<Response> {
  const db = new Db(env);
  if (request.method === "GET" && pathname === "/api/conversaciones") return json(await db.listarConversaciones());

  const m = pathname.match(/^\/api\/conversaciones\/([0-9a-f-]{36})(?:\/(responder|etapa|reanudar))?$/);
  if (!m) return new Response("Not Found", { status: 404 });
  const [, id, accion] = m;

  if (request.method === "GET" && !accion) return json(await db.historial(id, 200));
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  if (accion === "responder") {
    const { texto } = (await request.json()) as { texto?: string };
    const contacto = await db.contactoPorId(id);
    if (!texto?.trim() || !contacto) return json({ ok: false }, 400);
    // Texto libre: Meta solo lo permite dentro de las 24 h desde el último mensaje del paciente.
    const msgId = await crearEnviador(env).enviarTexto(contacto.canal_id, texto.trim());
    await db.guardarMensaje(id, "equipo", texto.trim(), msgId);
    await db.pausarBot(id, Number(env.PAUSA_BOT_HORAS || "12"));
    await db.resolverDerivaciones(id);
    return json({ ok: true });
  }
  if (accion === "etapa") {
    const { etapa } = (await request.json()) as { etapa?: Etapa };
    if (!etapa || !ETAPAS.includes(etapa)) return json({ ok: false }, 400);
    await db.actualizarProspecto(id, { etapa });
    if (ETAPAS_CERRADAS.includes(etapa)) await db.cancelarSeguimientos(id);
    return json({ ok: true });
  }
  if (accion === "reanudar") {
    await db.reanudarBot(id);
    await db.resolverDerivaciones(id);
    return json({ ok: true });
  }
  return new Response("Not Found", { status: 404 });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}
