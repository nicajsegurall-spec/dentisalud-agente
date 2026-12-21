import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "../types/env";

export type Canal = "whatsapp" | "instagram";
export type Rol = "paciente" | "agente" | "equipo";
export type Etapa = "nuevo" | "calificado" | "turno_ofrecido" | "turno_agendado" | "atendido" | "perdido";

/** Etapas en las que ya no se hace seguimiento de venta. */
export const ETAPAS_CERRADAS: Etapa[] = ["turno_agendado", "atendido", "perdido"];

export interface Contacto {
  id: string;
  canal: Canal;
  canal_id: string;
  nombre: string | null;
}

/** Acceso a Supabase (Postgres). Solo se usa desde el Worker con la service role. */
export class Db {
  private sb: SupabaseClient;

  constructor(env: Env) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
    this.sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  }

  async obtenerContacto(canal: Canal, canalId: string, nombre?: string): Promise<Contacto> {
    const { data: existente } = await this.sb.from("contactos").select().eq("canal", canal).eq("canal_id", canalId).maybeSingle();
    if (existente) {
      if (nombre && !existente.nombre) await this.sb.from("contactos").update({ nombre }).eq("id", existente.id);
      return existente as Contacto;
    }
    const { data, error } = await this.sb
      .from("contactos")
      .insert({ canal, canal_id: canalId, nombre, telefono: canal === "whatsapp" && /^\d+$/.test(canalId) ? canalId : null })
      .select()
      .single();
    if (error) throw error;
    // Todo contacto nuevo nace como prospecto.
    await this.sb.from("prospectos").insert({ contacto_id: data.id });
    return data as Contacto;
  }

  async contactoPorId(id: string): Promise<Contacto | null> {
    const { data } = await this.sb.from("contactos").select().eq("id", id).maybeSingle();
    return (data as Contacto) ?? null;
  }

  /** Guarda un mensaje. Devuelve false si ya estaba (aviso de Meta repetido). */
  async guardarMensaje(contactoId: string, rol: Rol, texto: string, metaMessageId?: string): Promise<boolean> {
    const { error } = await this.sb.from("mensajes").insert({ contacto_id: contactoId, rol, texto, meta_message_id: metaMessageId });
    if (error?.code === "23505") return false;
    if (error) throw error;
    return true;
  }

  async historial(contactoId: string, limite = 20) {
    const { data, error } = await this.sb
      .from("mensajes")
      .select("rol, texto, creado_en")
      .eq("contacto_id", contactoId)
      .order("creado_en", { ascending: false })
      .limit(limite);
    if (error) throw error;
    return ((data ?? []) as { rol: Rol; texto: string; creado_en: string }[]).reverse();
  }

  /** false si después de ese mensaje escribió alguien más: el paciente o una persona del equipo. */
  async esUltimoMensaje(contactoId: string, metaMessageId: string): Promise<boolean> {
    const { data, error } = await this.sb
      .from("mensajes")
      .select("meta_message_id")
      .eq("contacto_id", contactoId)
      .order("id", { ascending: false })
      .limit(1)
      .single();
    if (error) throw error;
    return data.meta_message_id === metaMessageId;
  }

  async botPausado(contactoId: string): Promise<boolean> {
    const { data } = await this.sb.from("conversaciones_estado").select("bot_pausado_hasta").eq("contacto_id", contactoId).maybeSingle();
    return !!data?.bot_pausado_hasta && new Date(data.bot_pausado_hasta) > new Date();
  }

  async pausarBot(contactoId: string, horas: number) {
    const hasta = new Date(Date.now() + horas * 3_600_000).toISOString();
    await this.sb.from("conversaciones_estado").upsert({ contacto_id: contactoId, bot_pausado_hasta: hasta });
  }

  async reanudarBot(contactoId: string) {
    await this.sb.from("conversaciones_estado").upsert({ contacto_id: contactoId, bot_pausado_hasta: null });
  }

  async marcarMensajePaciente(contactoId: string) {
    await this.sb.from("conversaciones_estado").upsert({ contacto_id: contactoId, ultimo_mensaje_paciente: new Date().toISOString() });
  }

  async actualizarProspecto(contactoId: string, cambios: Record<string, unknown>) {
    const { error } = await this.sb
      .from("prospectos")
      .update({ ...cambios, actualizado_en: new Date().toISOString() })
      .eq("contacto_id", contactoId);
    if (error) throw error;
  }

  async crearDerivacion(contactoId: string, motivo: string) {
    const { error } = await this.sb.from("derivaciones").insert({ contacto_id: contactoId, motivo });
    if (error) throw error;
  }

  /** Alguien del equipo ya se ocupó: deja de aparecer como pendiente en el panel. */
  async resolverDerivaciones(contactoId: string) {
    const { error } = await this.sb.from("derivaciones").update({ resuelta: true }).eq("contacto_id", contactoId).eq("resuelta", false);
    if (error) throw error;
  }

  // ---- Seguimiento de ventas no concretadas ----

  /** Cancela los seguimientos pendientes del contacto (respondió, o ya agendó). */
  async cancelarSeguimientos(contactoId: string) {
    const prospectoId = await this.prospectoId(contactoId);
    if (!prospectoId) return;
    await this.sb.from("seguimientos").update({ estado: "cancelado" }).eq("prospecto_id", prospectoId).eq("estado", "pendiente");
  }

  /** Reprograma la secuencia desde ahora. No hace nada si ya agendó, se atendió o pidió que no le escriban. */
  async reprogramarSeguimientos(contactoId: string, secuencia: { plantilla: string; horas: number }[]) {
    await this.cancelarSeguimientos(contactoId);
    const { data } = await this.sb.from("prospectos").select("id, etapa").eq("contacto_id", contactoId).maybeSingle();
    if (!data || ETAPAS_CERRADAS.includes(data.etapa)) return;
    const ahora = Date.now();
    const filas = secuencia.map((s) => ({
      prospecto_id: data.id,
      plantilla: s.plantilla,
      programado_para: new Date(ahora + s.horas * 3_600_000).toISOString(),
    }));
    const { error } = await this.sb.from("seguimientos").insert(filas);
    if (error) throw error;
  }

  /** Seguimientos pendientes cuya hora ya pasó, con los datos del contacto. */
  async seguimientosVencidos(limite = 40) {
    const { data, error } = await this.sb
      .from("seguimientos")
      .select("id, plantilla, prospectos!inner(etapa, contacto_id, contactos!inner(canal, canal_id, nombre, derivaciones(motivo)))")
      .eq("estado", "pendiente")
      .lte("programado_para", new Date().toISOString())
      .order("programado_para")
      .limit(limite);
    if (error) throw error;
    return (data ?? []) as unknown as {
      id: number;
      plantilla: string;
      prospectos: { etapa: Etapa; contacto_id: string; contactos: { canal: Canal; canal_id: string; nombre: string | null; derivaciones: { motivo: string }[] } };
    }[];
  }

  async marcarSeguimiento(id: number, estado: "enviado" | "cancelado") {
    await this.sb
      .from("seguimientos")
      .update({ estado, enviado_en: estado === "enviado" ? new Date().toISOString() : null })
      .eq("id", id);
  }

  private async prospectoId(contactoId: string): Promise<string | null> {
    const { data } = await this.sb.from("prospectos").select("id").eq("contacto_id", contactoId).maybeSingle();
    return data?.id ?? null;
  }

  /** Lista para la bandeja: primero quienes esperan a una persona, por antiguos que sean, y después los más nuevos. */
  async listarConversaciones(limite = 100) {
    const campos =
      "id, canal, canal_id, nombre, prospectos(etapa, tratamiento_interes, actualizado_en), conversaciones_estado(bot_pausado_hasta, ultimo_mensaje_paciente)";
    const [pendientes, recientes] = await Promise.all([
      this.sb.from("contactos").select(`${campos}, derivaciones!inner(motivo, creado_en)`).eq("derivaciones.resuelta", false),
      this.sb.from("contactos").select(campos).order("creado_en", { ascending: false }).limit(limite),
    ]);
    if (pendientes.error) throw pendientes.error;
    if (recientes.error) throw recientes.error;
    const ids = new Set(pendientes.data.map((c) => c.id));
    return [...pendientes.data, ...recientes.data.filter((c) => !ids.has(c.id))];
  }
}
