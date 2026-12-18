const TARGET_ORIGIN = "https://pulselite-signaling.bentleyhsh88.workers.dev";

const ALLOWED_STATIC_ORIGINS = new Set([
  "https://pulselite-web.pages.dev",
  "https://boomteam-web.pages.dev",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:5173",
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

function resolveProxyCorsOrigin(req: Request): string {
  const origin = req.headers.get("Origin") || "";
  if (!origin) return "https://boomteam-web.pages.dev";
  if (ALLOWED_STATIC_ORIGINS.has(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.(?:pulselite-web|boomteam-web)\.pages\.dev$/i.test(origin)) return origin;
  if (/^http:\/\/127\.0\.0\.1:\d+$/i.test(origin)) return origin;
  return "https://pulselite-web.pages.dev";
}

export async function onRequest(context: { request: Request }): Promise<Response> {
  const { request } = context;
  const allowOrigin = resolveProxyCorsOrigin(request);

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": allowOrigin,
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Secret",
        "Vary": "Origin",
      },
    });
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${TARGET_ORIGIN}${incomingUrl.pathname}${incomingUrl.search}`;

  const forwardHeaders = new Headers();
  const passthroughHeaderNames = [
    "accept",
    "accept-language",
    "authorization",
    "content-type",
    "origin",
    "user-agent",
    "x-admin-secret",
  ];
  for (const name of passthroughHeaderNames) {
    const val = request.headers.get(name);
    if (val) forwardHeaders.set(name, val);
  }
  const visitorIp = request.headers.get("CF-Connecting-IP");
  if (visitorIp) {
    forwardHeaders.set("X-Real-Client-IP", visitorIp);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;

  const resp = await fetch(targetUrl, {
    method: request.method,
    headers: forwardHeaders,
    body: hasBody ? bodyBuffer : undefined,
  });
  const nextHeaders = new Headers(resp.headers);
  nextHeaders.set("Access-Control-Allow-Origin", allowOrigin);
  nextHeaders.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Admin-Secret");
  nextHeaders.set("Vary", "Origin");
  return new Response(resp.body, {
    status: resp.status,
    statusText: resp.statusText,
    headers: nextHeaders,
  });
}
