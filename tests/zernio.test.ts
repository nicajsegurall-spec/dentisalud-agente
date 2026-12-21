import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { crearEnviador } from "../src/adapters/whatsapp";
import { numeroHabilitado } from "../src/lib/habilitados";
import { verificarFirmaZernio } from "../src/lib/signature";
import { extraerEntrantesZernio } from "../src/lib/zernio-webhook";
import type { Env } from "../src/types/env";

const CLAVE = Buffer.from("clave-de-prueba");
const SECRETO = `whsec_${CLAVE.toString("base64")}`;
const firmar = (cuerpo: string) =>
  new Headers({
    "webhook-id": "evt_1",
    "webhook-timestamp": "1766350000",
    "webhook-signature": `v1,${createHmac("sha256", CLAVE).update(`evt_1.1766350000.${cuerpo}`).digest("base64")}`,
  });

const evento = (type: string, object: object, participantId: string | null = "5491100000000") => ({
  type,
  data: { conversation: { id: "conv1", participantId }, object: { id: "wamid.1", accountId: "acc1", message: "Hola", ...object } },
});

afterEach(() => vi.unstubAllGlobals());

describe("extraerEntrantesZernio", () => {
  it("lee el mensaje de un paciente", () => {
    expect(extraerEntrantesZernio(evento("message.received", { senderName: "Ana", sentVia: null }), "acc1")).toEqual([
      { tipo: "paciente", telefono: "5491100000000", messageId: "wamid.1", texto: "Hola", nombre: "Ana" },
    ]);
  });

  it("toma como eco del equipo lo escrito por una persona, no lo que mandó el agente", () => {
    const ahora = new Date().toISOString();
    const tipos = (sentVia: string | null, sentAt = ahora) =>
      extraerEntrantesZernio(evento("message.sent", { sentVia, sentAt }), "acc1").map((e) => e.tipo);
    expect(tipos(null)).toEqual(["eco_equipo"]);
    expect(tipos("human")).toEqual(["eco_equipo"]);
    expect(tipos("api")).toEqual([]);
    expect(tipos(null, "2026-01-01T00:00:00Z")).toEqual([]); // historial sincronizado
  });

  it("ignora otras cuentas, resuelve números ocultos y adjuntos", () => {
    expect(extraerEntrantesZernio(evento("message.received", {}), "otra")).toEqual([]);
    expect(extraerEntrantesZernio(evento("message.received", {}), "")).toEqual([]);
    expect(extraerEntrantesZernio(evento("message.received", { senderPhoneNumber: "+5491122223333" }, "AR.123"), "acc1")[0].telefono).toBe("5491122223333");
    const oculto = extraerEntrantesZernio(evento("message.received", { message: null, attachments: [{ type: "image" }] }, "AR.123"), "acc1")[0];
    expect(oculto).toMatchObject({ telefono: "conv1", texto: "[Mensaje de tipo image]" });
  });
});

describe("verificarFirmaZernio", () => {
  it("acepta la firma correcta y rechaza el resto", async () => {
    expect(await verificarFirmaZernio("{}", firmar("{}"), SECRETO)).toBe(true);
    expect(await verificarFirmaZernio('{"a":1}', firmar("{}"), SECRETO)).toBe(false);
    expect(await verificarFirmaZernio("{}", firmar("{}"), "")).toBe(false);
    expect(await verificarFirmaZernio("{}", new Headers(), SECRETO)).toBe(false);
  });
});

describe("rutas de webhook", () => {
  const ctx = { waitUntil: () => {} } as unknown as ExecutionContext;
  const post = (ruta: string, headers: Headers, env: Partial<Env>) =>
    worker.fetch(new Request(`https://x.dev${ruta}`, { method: "POST", body: "{}", headers }), env as Env, ctx);

  it("solo procesan avisos firmados, también en desarrollo", async () => {
    expect((await post("/webhook/zernio", firmar("{}"), { ZERNIO_WEBHOOK_SECRET: SECRETO })).status).toBe(200);
    expect((await post("/webhook/zernio", firmar("{}"), {})).status).toBe(401);
    expect((await post("/webhook/whatsapp", new Headers(), { APP_ENV: "dev" })).status).toBe(401);
  });
});

describe("numeroHabilitado", () => {
  it("no responde a nadie salvo a los números cargados o con 'todos'", () => {
    expect(numeroHabilitado("5491100000000")).toBe(false);
    expect(numeroHabilitado("5491100000000", "")).toBe(false);
    expect(numeroHabilitado("5491100000000", "+54 9 11 2222-3333, +54 11 0000-0000")).toBe(true);
    expect(numeroHabilitado("5491100000000", "+54 9 11 2222-3333")).toBe(false);
    expect(numeroHabilitado("conv1", "todos")).toBe(true);
  });
});

describe("envío por Zernio", () => {
  const env = { APP_ENV: "production", PROVEEDOR_WHATSAPP: "zernio", ZERNIO_API_KEY: "k", ZERNIO_ACCOUNT_ID: "acc1" } as Env;

  it("manda texto y plantilla con el formato de la API v2", async () => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ conversationId: "conv1", messageId: "wamid.9" }));
    vi.stubGlobal("fetch", f);
    const wa = crearEnviador(env);
    expect(await wa.enviarTexto("5491100000000", "Hola")).toBe("wamid.9");
    await wa.enviarPlantilla("conv1", "seguimiento", ["Ana"]);

    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.zernio.com/v2/messages");
    expect(init.headers).toMatchObject({ Authorization: "Bearer k", "Idempotency-Key": expect.any(String) });
    expect(JSON.parse(init.body as string)).toEqual({ accountId: "acc1", to: "+5491100000000", message: "Hola" });
    expect(JSON.parse(f.mock.calls[1][1].body as string)).toEqual({
      accountId: "acc1",
      conversationId: "conv1",
      template: { name: "seguimiento", language: "es_AR", components: [{ type: "body", parameters: [{ type: "text", text: "Ana" }] }] },
    });
  });

  it("informa el error de Zernio", async () => {
    vi.stubGlobal("fetch", async () => new Response("template_required", { status: 400 }));
    await expect(crearEnviador(env).enviarTexto("5491100000000", "Hola")).rejects.toThrow("Zernio respondió 400: template_required");
  });
});
