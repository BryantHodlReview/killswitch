import { clientIp, json, rateLimit } from "@/lib/http";
import { clampFeedLimit, listPublicQesFeed } from "@/lib/public-qes-feed";

export const runtime = "nodejs";

function feedRateLimit(): number {
  const configured = Number(process.env.KILLSWITCH_PUBLIC_FEED_RATE_LIMIT || "");
  if (Number.isFinite(configured) && configured > 0) return configured;
  return process.env.VITEST === "true" ? 1000 : 60;
}

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (!rateLimit(`public-qes-feed:ip:${ip}`, feedRateLimit(), 60_000)) {
    return json(
      { error: "Too many threat-feed requests. Wait a minute and try again.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": "60" },
    );
  }
  const url = new URL(request.url);
  const limit = clampFeedLimit(url.searchParams.get("limit"));
  return json(await listPublicQesFeed(limit));
}
