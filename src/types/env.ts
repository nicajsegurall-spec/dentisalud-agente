/** Variables y secretos del Worker. */
export interface Env {
  BOT_ENABLED: string;
  APP_ENV: string;
  PROVEEDOR_WHATSAPP: string;
  GRAPH_API_VERSION: string;
  PAUSA_BOT_HORAS: string;
  TURNOS_MODO: string;

  ANTHROPIC_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  NUMEROS_HABILITADOS?: string;
  ZERNIO_API_KEY?: string;
  ZERNIO_ACCOUNT_ID?: string;
  ZERNIO_WEBHOOK_SECRET?: string;
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  VERIFY_TOKEN?: string;
  APP_SECRET?: string;
  BENTY_ENLACE_RESERVA?: string;
  PANEL_USER?: string;
  PANEL_PASSWORD?: string;
}
