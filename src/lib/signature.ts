/**
 * Meta WhatsApp webhook signature verification (X-Hub-Signature-256).
 * HMAC-SHA256 of raw body with APP_SECRET.
 */

export async function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): Promise<boolean> {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const expectedHex = signatureHeader.slice("sha256=".length);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody)
  );
  const actualHex = bufferToHex(mac);
  return timingSafeEqualHex(actualHex, expectedHex);
}

function bufferToHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Firma de los avisos de Zernio v2 (Standard Webhooks): HMAC-SHA256 en base64 de "id.timestamp.cuerpo".
 * No se rechaza por antigüedad: Zernio reintenta durante horas y los mensajes repetidos ya se descartan por id.
 */
export async function verificarFirmaZernio(rawBody: string, headers: Headers, secreto: string): Promise<boolean> {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const firmas = headers.get("webhook-signature");
  if (!id || !timestamp || !firmas || !secreto) return false;
  try {
    const clave = secreto.startsWith("whsec_") ? base64ABytes(secreto.slice(6)) : new TextEncoder().encode(secreto);
    const key = await crypto.subtle.importKey("raw", clave, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const contenido = new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`);
    for (const firma of firmas.split(" ")) {
      if (firma.startsWith("v1,") && (await crypto.subtle.verify("HMAC", key, base64ABytes(firma.slice(3)), contenido))) return true;
    }
  } catch {
    // base64 inválido
  }
  return false;
}

function base64ABytes(b64: string): Uint8Array {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
