# Dentisalud: agente de ventas con IA

Un solo Cloudflare Worker (plan gratis) con tres cosas: el bot de WhatsApp, la bandeja de conversaciones y un mini CRM de prospectos. Los datos viven en Supabase (plan gratis). La IA es Claude: Haiku 5.5 clasifica cada mensaje y responde lo simple, Sonnet 5.5 se encarga de la venta.

Misma estructura que `brighten-whatsapp-bot`, con dos cambios: Supabase en lugar de KV (para tener prospectos y CRM) y Claude en lugar de OpenAI.

## Estructura

| Pieza | Ruta |
| --- | --- |
| Entrada del Worker: webhook, panel y API | `src/index.ts` |
| Agente (Haiku filtra, Sonnet vende) | `src/agent.ts` |
| Guion editable | `prompts/system.md` |
| Datos del consultorio (PLACEHOLDER) | `config/clinica.json` |
| Herramientas del agente | `src/tools/` |
| Supabase | `src/adapters/db.ts` y `supabase/migrations/` |
| Turnos: hoy enlace de Benty, mañana API | `src/adapters/turnos.ts` |
| WhatsApp (simulado si `APP_ENV` no es `production`) | `src/adapters/whatsapp.ts` |
| Bandeja y mini CRM | `src/panel/html.ts`, en `/panel` con usuario y clave |

## Rutas

- `GET /health`
- `GET|POST /webhook/whatsapp`: verificación y avisos de Meta (campos `messages` y `smb_message_echoes`).
- `GET /panel`: bandeja. Responder desde acá pausa el bot en ese chat.
- `GET /api/conversaciones`, `GET /api/conversaciones/:id`, `POST /api/conversaciones/:id/{responder|etapa|reanudar}`.
- Cron cada hora: seguimientos (fase 4, pendiente).

## Local

```bash
npm install
cp .dev.vars.example .dev.vars   # completar
npm run typecheck && npm test
npm run dev
```

## Puesta en marcha

1. Supabase: crear proyecto, correr `supabase/migrations/*.sql`.
2. Cloudflare: `wrangler secret put` de cada secreto de `.dev.vars.example`, `APP_ENV = "production"` y `npm run deploy`.
3. Meta: webhook en `https://<worker>.workers.dev/webhook/whatsapp`, con el `VERIFY_TOKEN`.

## Límites del plan gratis

- Cloudflare: 100.000 pedidos por día, y el trabajo en segundo plano tiene hasta 30 segundos por mensaje.
- Supabase: pausa el proyecto tras 7 días sin actividad y no hace copias de seguridad. Exportar la base cada semana hasta pasar a Pro.
