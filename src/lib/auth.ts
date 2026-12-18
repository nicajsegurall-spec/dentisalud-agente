import type { Env } from "../types/env";

/** Autenticación básica del panel. Sin usuario y clave configurados, el panel queda cerrado. */
export function autorizado(request: Request, env: Env): boolean {
  if (!env.PANEL_USER || !env.PANEL_PASSWORD) return false;
  const h = request.headers.get("Authorization") ?? "";
  if (!h.startsWith("Basic ")) return false;
  const [user, ...resto] = atob(h.slice(6)).split(":");
  return user === env.PANEL_USER && resto.join(":") === env.PANEL_PASSWORD;
}

export function pedirLogin(): Response {
  return new Response("Acceso restringido", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Dentisalud", charset="UTF-8"' },
  });
}
