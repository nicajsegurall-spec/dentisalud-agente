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
| WhatsApp por Zernio o Meta (simulado si `APP_ENV` no es `production`) | `src/adapters/whatsapp.ts` |
| Bandeja y mini CRM | `src/panel/html.ts`, en `/panel` con usuario y clave |

## Rutas

- `GET /health`
- `POST /webhook/zernio`: avisos de Zernio (`message.received`, `message.sent`, `message.failed`).
- `GET|POST /webhook/whatsapp`: solo si se conecta directo con Meta. Verificación y avisos (campos `messages` y `smb_message_echoes`).
- `GET /panel`: bandeja. Arriba, en rojo, quienes el agente derivó y nadie contestó todavía; se van al responderles desde acá o desde el celular. Responder pausa el bot en ese chat.
- `GET /api/conversaciones`, `GET /api/conversaciones/:id`, `POST /api/conversaciones/:id/{responder|etapa|reanudar}`.
- Cron cada hora: envía los seguimientos vencidos (`src/lib/seguimiento.ts`).

## Seguimiento de ventas no concretadas

Cada mensaje del paciente reinicia una secuencia de plantillas a las 24 horas, 3, 7 y 30 días. Se cancela sola si el prospecto pasa a `turno_agendado`, `atendido` o `perdido` (pidió la baja o no le interesa), si hubo una urgencia o una queja, si una persona está atendiendo el chat o si el número no está en `NUMEROS_HABILITADOS`. Las cuatro plantillas (`dentisalud_seguimiento_1d`, `_3d`, `_7d`, `_30d`) hay que crearlas y aprobarlas en Meta, categoría marketing, idioma `es_AR`, con `{{1}}` = nombre.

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
3. Zernio: ver abajo.

## WhatsApp por Zernio

`PROVEEDOR_WHATSAPP` en `wrangler.toml` elige por dónde se envía (`zernio` o `meta`). Se usa la API v2: la v1 queda sin mantenimiento el 7/3/2027.

1. En Zernio, conectar el número con la opción de WhatsApp Business App (coexistencia): el celular sigue funcionando.
2. Crear el webhook con `POST https://api.zernio.com/v2/webhooks`, con `url` = `https://<worker>.workers.dev/webhook/zernio` y `events` = `message.received`, `message.sent`, `message.failed`. Tiene que ser v2: los webhooks v1 tienen otro formato y otra firma, y se rechazan.
3. Cargar los secretos `ZERNIO_API_KEY`, `ZERNIO_ACCOUNT_ID` (la cuenta de WhatsApp) y `ZERNIO_WEBHOOK_SECRET` (lo devuelve el paso 2).
4. Cargar `NUMEROS_HABILITADOS`. Para probar, los números que van a escribirle al agente, separados por coma; el resto se ignora y no se guarda. Al salir en vivo, `todos`. Vacío, no responde a nadie.
5. Recién ahí, `APP_ENV = "production"`: con `dev` las respuestas se simulan en el log.

Cuando el equipo contesta desde el celular, Zernio avisa con `message.sent` y `sentVia` en `null`, y el agente se pausa en ese chat.

Para pasar a Kapso: sumar una clase en `src/adapters/whatsapp.ts` y su webhook en `src/index.ts`. Los contactos se guardan por teléfono, así que se conservan, salvo los que ocultan su número, que quedan atados a la conversación de Zernio.

## Límites del plan gratis

- Cloudflare: 100.000 pedidos por día, y el trabajo en segundo plano tiene hasta 30 segundos por mensaje.
- Supabase: pausa el proyecto tras 7 días sin actividad y no hace copias de seguridad. Exportar la base cada semana hasta pasar a Pro.
