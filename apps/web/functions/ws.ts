const TARGET_ORIGIN = "https://pulselite-signaling.bentleyhsh88.workers.dev";

export async function onRequest(context: { request: Request }): Promise<Response> {
  const { request } = context;
  const incomingUrl = new URL(request.url);
  const targetUrl = `${TARGET_ORIGIN}${incomingUrl.pathname}${incomingUrl.search}`;
  return fetch(targetUrl, request);
}
