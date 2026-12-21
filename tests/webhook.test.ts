import { describe, expect, it } from "vitest";
import { extraerEntrantes } from "../src/lib/whatsapp-webhook";
import { verifyMetaSignature } from "../src/lib/signature";
import { aMensajes } from "../src/agent";
import { TOOLS } from "../src/tools/definitions";

describe("extraerEntrantes", () => {
  it("lee mensajes de pacientes y ecos del equipo", () => {
    const r = extraerEntrantes({
      entry: [{ changes: [
        { field: "messages", value: { contacts: [{ profile: { name: "Ana" } }], messages: [{ id: "a1", from: "5491100000000", type: "text", text: { body: "Hola" } }] } },
        { field: "smb_message_echoes", value: { message_echoes: [{ id: "e1", to: "5491100000000", type: "text", text: { body: "Te escribo yo" } }] } },
      ] }],
    });
    expect(r).toEqual([
      { tipo: "paciente", telefono: "5491100000000", messageId: "a1", texto: "Hola", nombre: "Ana" },
      { tipo: "eco_equipo", telefono: "5491100000000", messageId: "e1", texto: "Te escribo yo" },
    ]);
  });
});

describe("verifyMetaSignature", () => {
  it("rechaza una firma incorrecta", async () => {
    expect(await verifyMetaSignature("{}", "sha256=00", "secreto")).toBe(false);
  });
});

describe("aMensajes", () => {
  it("une turnos seguidos y arranca por el paciente", () => {
    const r = aMensajes([
      { rol: "agente", texto: "Hola" },
      { rol: "paciente", texto: "Quiero un turno" },
      { rol: "paciente", texto: "para limpieza" },
      { rol: "equipo", texto: "Te paso el enlace" },
    ]);
    expect(r).toEqual([
      { role: "user", content: "Quiero un turno\npara limpieza" },
      { role: "assistant", content: "[Respondió una persona del equipo] Te paso el enlace" },
    ]);
  });
});

describe("TOOLS", () => {
  it("no combina enum con una lista de tipos, que la API de Claude rechaza", () => {
    const revisar = (n: unknown): void => {
      if (!n || typeof n !== "object") return;
      if ("enum" in n && "type" in n) expect(Array.isArray(n.type)).toBe(false);
      Object.values(n).forEach(revisar);
    };
    revisar(TOOLS);
  });
});
