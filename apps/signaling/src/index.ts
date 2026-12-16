import { buildCorsHeaders, Env, jsonResponse } from "./env.js";
import { handleOrgRoutes } from "./orgRoutes.js";
import { SignalingRoom } from "./signalingRoom.js";

export { SignalingRoom };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
    }

    const url = new URL(req.url);

    if (url.pathname === "/health") {
      return jsonResponse(
        {
          ok: true,
          service: "boomteam-signaling",
          zeroTelemetryStorage: true,
        },
        200,
        {},
        req
      );
    }

    if (url.pathname === "/ws") {
      const orgId = url.searchParams.get("orgId")?.trim();
      if (!orgId) {
        return jsonResponse({ ok: false, error: "orgId query param required" }, 400, {}, req);
      }
      const roomId = env.SIGNALING_ROOM.idFromName(orgId);
      const stub = env.SIGNALING_ROOM.get(roomId);
      return stub.fetch(req);
    }

    const orgResp = await handleOrgRoutes(req, env, url);
    if (orgResp) return orgResp;

    return jsonResponse({ ok: false, error: "Not found" }, 404, {}, req);
  },
};
