import { clientIp, json, rateLimit } from "@/lib/http";
import { getPublicStatus } from "@/lib/public-status";

export const runtime = "nodejs";

function statusRateLimit(): number {
  const configured = Number(process.env.KILLSWITCH_PUBLIC_STATUS_RATE_LIMIT || "");
  if (Number.isFinite(configured) && configured > 0) return configured;
  return process.env.VITEST === "true" ? 1000 : 60;
}

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (!rateLimit(`public-status:ip:${ip}`, statusRateLimit(), 60_000)) {
    return json(
      { error: "Too many status requests. Wait a minute and try again.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": "60" },
    );
  }
  const body = await getPublicStatus();
  return json(body, body.status === "OPERATIONAL" ? 200 : 503);
}
