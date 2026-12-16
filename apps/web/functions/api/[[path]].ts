const TARGET_ORIGIN = "https://pulselite-signaling.bentleyhsh88.workers.dev";

export async function onRequest(context: { request: Request }): Promise<Response> {
  const { request } = context;

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Secret",
      },
    });
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${TARGET_ORIGIN}${incomingUrl.pathname}${incomingUrl.search}`;

  const upstreamReq = new Request(targetUrl, {
    method: request.method,
    headers: request.headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
  });

  const resp = await fetch(upstreamReq);
  const nextHeaders = new Headers(resp.headers);
  nextHeaders.set("Access-Control-Allow-Origin", "*");
  nextHeaders.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Admin-Secret");
  return new Response(resp.body, {
    status: resp.status,
    statusText: resp.statusText,
    headers: nextHeaders,
  });
}
