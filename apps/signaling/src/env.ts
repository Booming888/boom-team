export interface Env {
  ORG_CONFIG_KV: KVNamespace;
  SIGNALING_ROOM: DurableObjectNamespace;
  JWT_SECRET?: string;
  ADMIN_SECRET?: string;
  GUMROAD_PRODUCT_ID?: string;
  ENVIRONMENT?: string;
}

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Secret",
};

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}
