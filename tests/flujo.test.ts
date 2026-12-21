import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/types/env";

type Fila = { contacto: string; rol: string; texto: string; id?: string };
const base = vi.hoisted(() => ({ mensajes: [] as Fila[], pausados: new Set<string>(), resueltos: [] as string[], demoraIA: 0 }));

vi.mock("../src/adapters/db", () => ({
  ETAPAS_CERRADAS: ["turno_agendado", "atendido", "perdido"],
  Db: class {
    obtenerContacto = async (_canal: string, id: string) => ({ id });
    guardarMensaje = async (contacto: string, rol: string, texto: string, id?: string) => {
      if (base.mensajes.some((m) => m.id === id)) return false;
      base.mensajes.push({ contacto, rol, texto, id });
      return true;
    };
    esUltimoMensaje = async (c: string, id: string) => base.mensajes.filter((m) => m.contacto === c).at(-1)?.id === id;
    historial = async (c: string) => base.mensajes.filter((m) => m.contacto === c);
    botPausado = async (c: string) => base.pausados.has(c);
    pausarBot = async (c: string) => void base.pausados.add(c);
    resolverDerivaciones = async (c: string) => void base.resueltos.push(c);
    marcarMensajePaciente = async () => {};
    reprogramarSeguimientos = async () => {};
  },
}));
vi.mock("../src/agent", () => ({
  responder: async (_cliente: unknown, _id: string, historial: Fila[]) => {
    const texto = historial.map((m) => m.texto).join(" | ");
    await new Promise((ok) => setTimeout(ok, base.demoraIA));
    return { texto: `Respuesta a: ${texto}`, nivel: "venta", modelo: "x" };
  },
}));

const { default: worker } = await import("../src/index");

const env = {
  APP_ENV: "production",
  PROVEEDOR_WHATSAPP: "zernio",
  ZERNIO_API_KEY: "k",
  ZERNIO_ACCOUNT_ID: "acc1",
  ZERNIO_WEBHOOK_SECRET: "secreto",
  ANTHROPIC_API_KEY: "k",
  NUMEROS_HABILITADOS: "+54 9 11 0000-0000, +54 9 11 0000-0001",
} as Env;

let enviados: { to: string; message: string }[] = [];
let pendientes: Promise<unknown>[] = [];

async function llega(id: string, texto: string, opciones: { tipo?: string; de?: string; sentVia?: string | null } = {}) {
  const { tipo = "message.received", de = "5491100000000", sentVia = null } = opciones;
  const cuerpo = JSON.stringify({
    type: tipo,
    data: { conversation: { id: `conv-${de}`, participantId: de }, object: { id, accountId: "acc1", message: texto, sentVia } },
  });
  const firma = createHmac("sha256", "secreto").update(`e.1.${cuerpo}`).digest("base64");
  const headers = { "webhook-id": "e", "webhook-timestamp": "1", "webhook-signature": `v1,${firma}` };
  const res = await worker.fetch(new Request("https://x.dev/webhook/zernio", { method: "POST", body: cuerpo, headers }), env, {
    waitUntil: (p: Promise<unknown>) => void pendientes.push(p),
  } as unknown as ExecutionContext);
  expect(res.status).toBe(200);
}
const terminar = async () => {
  await vi.advanceTimersByTimeAsync(60_000);
  await Promise.all(pendientes);
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(base, { mensajes: [], pausados: new Set(), resueltos: [], demoraIA: 0 });
  enviados = [];
  pendientes = [];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    enviados.push(JSON.parse(init.body as string));
    return Response.json({ messageId: `wamid.agente.${enviados.length}` });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("flujo completo con Zernio", () => {
  it("contesta una sola vez a mensajes cortados, leyendo todos", async () => {
    await llega("1", "hola");
    await vi.advanceTimersByTimeAsync(2_000);
    await llega("2", "queria saber");
    await vi.advanceTimersByTimeAsync(2_000);
    await llega("3", "cuanto sale una limpieza");
    await terminar();
    expect(enviados.map((e) => e.message)).toEqual(["Respuesta a: hola | queria saber | cuanto sale una limpieza"]);
  });

  it("descarta la respuesta si el paciente sigue escribiendo mientras la IA piensa", async () => {
    base.demoraIA = 4_000;
    await llega("1", "hola");
    await vi.advanceTimersByTimeAsync(6_000);
    await llega("2", "me duele mucho");
    await terminar();
    expect(enviados).toHaveLength(1);
    expect(enviados[0].message).toContain("me duele mucho");
  });

  it("se calla si una persona contesta desde el celular antes que la IA, y sigue callado", async () => {
    base.demoraIA = 4_000;
    await llega("1", "hola");
    await vi.advanceTimersByTimeAsync(6_000);
    await llega("2", "Hola, soy Eli, te ayudo", { tipo: "message.sent" });
    await vi.advanceTimersByTimeAsync(10_000);
    await llega("3", "gracias");
    await terminar();
    expect(enviados).toEqual([]);
    expect(base.resueltos).toEqual(["5491100000000"]);
  });

  it("no contesta dos veces un aviso repetido ni se pausa con su propio mensaje", async () => {
    await llega("1", "hola");
    await terminar();
    await llega("1", "hola");
    await llega("wamid.agente.1", "Respuesta a: hola", { tipo: "message.sent", sentVia: "api" });
    await terminar();
    expect(enviados).toHaveLength(1);
    expect(base.pausados.size).toBe(0);
  });

  it("no mezcla a dos pacientes que escriben a la vez", async () => {
    await llega("1", "soy Ana");
    await llega("2", "soy Beto", { de: "5491100000001" });
    await terminar();
    expect(enviados.map((e) => [e.to, e.message])).toEqual([
      ["+5491100000000", "Respuesta a: soy Ana"],
      ["+5491100000001", "Respuesta a: soy Beto"],
    ]);
  });

  it("no contesta ni guarda a quien no está habilitado", async () => {
    await llega("1", "hola", { de: "5491199999999" });
    await terminar();
    expect(enviados).toEqual([]);
    expect(base.mensajes).toEqual([]);
  });
});
