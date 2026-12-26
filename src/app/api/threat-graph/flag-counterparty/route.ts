import { isUser, requireUser } from "@/lib/auth";
import { clientKey, json, rateLimit, readJson } from "@/lib/http";
import { rejectIfSecretLeak } from "@/lib/security-http";
import { flagCounterparty } from "@/lib/threat-graph";
import { monitoringBlock } from "@/lib/trial";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const blocked = await monitoringBlock(user.id);
  if (blocked) return blocked;
  if (!rateLimit(clientKey(request, `threat-graph-flag:${user.id}`), 20, 10 * 60_000)) {
    return json({ error: "Too many counterparty flags. Wait a few minutes and try again.", code: "RATE_LIMITED" }, 429, {
      "Retry-After": "600",
    });
  }
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(user.id, body);
    if (leak) return leak;
    const result = await flagCounterparty(
      user.id,
      String(body.chain || ""),
      String(body.address || ""),
      body.reason != null ? String(body.reason) : undefined,
    );
    return json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not flag counterparty";
    if (/JSON|Body too large|object required/i.test(message)) return json({ error: message }, 400);
    return json({ error: message }, 400);
  }
}
