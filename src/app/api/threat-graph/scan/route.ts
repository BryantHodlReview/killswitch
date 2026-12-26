import { isUser, requireUser } from "@/lib/auth";
import { clientKey, json, rateLimit, threatGraphRateLimit } from "@/lib/http";
import { scanThreatGraph } from "@/lib/threat-graph";
import { monitoringBlock } from "@/lib/trial";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const blocked = await monitoringBlock(user.id);
  if (blocked) return blocked;
  if (!rateLimit(clientKey(request, `threat-graph-scan:${user.id}`), threatGraphRateLimit(), 10 * 60_000)) {
    return json(
      { error: "Threat-graph scans are limited. Wait a few minutes and try again.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": "600" },
    );
  }
  try {
    return json(await scanThreatGraph(user.id));
  } catch (error) {
    if (error instanceof Error && error.name === "ThreatGraphUpstreamError") {
      return json(
        {
          error: "Public chain endpoints are temporarily unavailable. No threat-graph edges were fabricated.",
          code: "THREAT_GRAPH_UPSTREAM_UNAVAILABLE",
        },
        503,
      );
    }
    return json({ error: error instanceof Error ? error.message : "Threat-graph scan failed" }, 502);
  }
}
