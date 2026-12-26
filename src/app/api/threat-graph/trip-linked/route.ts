import { isUser, requireUser } from "@/lib/auth";
import { clientKey, json, rateLimit } from "@/lib/http";
import { tripLinkedKillSwitches } from "@/lib/threat-graph";
import { monitoringBlock } from "@/lib/trial";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const blocked = await monitoringBlock(user.id);
  if (blocked) return blocked;
  if (!rateLimit(clientKey(request, `threat-graph-trip:${user.id}`), 6, 10 * 60_000)) {
    return json({ error: "Too many linked kill-switch trips. Wait a few minutes and try again.", code: "RATE_LIMITED" }, 429, {
      "Retry-After": "600",
    });
  }
  try {
    return json(await tripLinkedKillSwitches(user.id));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not trip linked kill switches" }, 400);
  }
}
