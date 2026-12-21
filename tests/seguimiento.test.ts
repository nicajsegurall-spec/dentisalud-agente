import { describe, expect, it } from "vitest";
import { enviarSeguimientosVencidos } from "../src/lib/seguimiento";
import type { Db } from "../src/adapters/db";
import type { EnviadorWhatsApp } from "../src/adapters/whatsapp";

function fakes(vencidos: unknown[], pausado = false) {
  const marcas: [number, string][] = [];
  const plantillas: string[] = [];
  const db = {
    seguimientosVencidos: async () => vencidos,
    botPausado: async () => pausado,
    marcarSeguimiento: async (id: number, estado: string) => void marcas.push([id, estado]),
    guardarMensaje: async () => true,
  } as unknown as Db;
  const wa = {
    enviarTexto: async () => "x",
    enviarPlantilla: async (_p: string, nombre: string) => (plantillas.push(nombre), "wamid"),
  } as EnviadorWhatsApp;
  return { db, wa, marcas, plantillas };
}

const fila = (id: number, etapa: string, motivos: string[] = []) => ({
  id,
  plantilla: "dentisalud_seguimiento_1d",
  prospectos: { etapa, contacto_id: "c1", contactos: { canal: "whatsapp", canal_id: "549110", nombre: "Ana", derivaciones: motivos.map((motivo) => ({ motivo })) } },
});

describe("enviarSeguimientosVencidos", () => {
  it("envía a quien sigue sin agendar y cancela a quien ya agendó", async () => {
    const f = fakes([fila(1, "turno_ofrecido"), fila(2, "turno_agendado")]);
    expect(await enviarSeguimientosVencidos(f.db, f.wa, "todos")).toBe(1);
    expect(f.plantillas).toEqual(["dentisalud_seguimiento_1d"]);
    expect(f.marcas).toEqual([[1, "enviado"], [2, "cancelado"]]);
  });

  it("no escribe a quien pidió la baja, ni tras una urgencia o una queja, pero sí tras otra derivación", async () => {
    const f = fakes([fila(1, "perdido"), fila(2, "nuevo", ["urgencia: sangra"]), fila(3, "nuevo", ["queja: cobro"]), fila(4, "calificado", ["otro: precio"])]);
    expect(await enviarSeguimientosVencidos(f.db, f.wa, "todos")).toBe(1);
    expect(f.marcas).toEqual([[1, "cancelado"], [2, "cancelado"], [3, "cancelado"], [4, "enviado"]]);
  });

  it("no escribe a un número que no está habilitado", async () => {
    const f = fakes([fila(5, "calificado")]);
    expect(await enviarSeguimientosVencidos(f.db, f.wa, "5491150000000")).toBe(0);
    expect(f.marcas).toEqual([[5, "cancelado"]]);
  });

  it("no escribe si una persona está atendiendo el chat", async () => {
    const f = fakes([fila(3, "calificado")], true);
    expect(await enviarSeguimientosVencidos(f.db, f.wa, "todos")).toBe(0);
    expect(f.marcas).toEqual([[3, "cancelado"]]);
  });
});
