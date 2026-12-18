export interface Env {
  ORG_CONFIG_KV: KVNamespace;
  SIGNALING_ROOM: DurableObjectNamespace;
  JWT_SECRET?: string;
  ADMIN_SECRET?: string;
  ADMIN_EMAILS?: string;
  GUMROAD_PRODUCT_ID?: string;
  GUMROAD_SELLER_ID?: string;
  TRIAL_DAYS?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  RESEND_FROM_EMAIL?: string;
  ENVIRONMENT?: string;
}

const STATIC_ALLOWED_ORIGINS = new Set([
  "https://pulselite-web.pages.dev",
  "https://boomteam-web.pages.dev",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:5173",
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

export function resolveCorsOrigin(req?: Request): string {
  const origin = req?.headers.get("Origin") || "";
  if (!origin) return "https://boomteam-web.pages.dev";
  if (STATIC_ALLOWED_ORIGINS.has(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.(?:pulselite-web|boomteam-web)\.pages\.dev$/i.test(origin)) {
    return origin;
  }
  if (/^http:\/\/127\.0\.0\.1:\d+$/i.test(origin)) {
    return origin;
  }
  return "https://pulselite-web.pages.dev";
}

export function buildCorsHeaders(req?: Request): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": resolveCorsOrigin(req),
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Secret",
    "Vary": "Origin",
  };
}

export const CORS_HEADERS: Record<string, string> = buildCorsHeaders();

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
  req?: Request
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Cache-Control": "no-store",
      ...buildCorsHeaders(req),
      ...extraHeaders,
    },
  });
}
