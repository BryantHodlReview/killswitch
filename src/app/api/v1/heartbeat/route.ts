import { recordSecurityEvent } from "@/lib/audit";
import { getBotByToken, heartbeat, raiseAlert } from "@/lib/engine";
import { bearerToken, clientIp, clientKey, heartbeatIpRateLimit, json, rateLimit, rateLimited, readJson } from "@/lib/http";
import type { RuleCheck } from "@/lib/rules";
import { rejectIfSecretLeak } from "@/lib/security-http";
import { guardHeartbeat } from "@/lib/trial";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return json({ error: "Bot token required" }, 401);
  if (!rateLimit(clientKey(request, `hb:${token.slice(0, 12)}`), 120, 60_000)) {
    return json({ error: "Rate limit exceeded" }, 429);
  }
  const bot = await getBotByToken(token);
  if (!bot) return json({ error: "Invalid bot token" }, 401);
  const ip = clientIp(request);
  if (!rateLimit(`hb:ip:${ip}`, heartbeatIpRateLimit(), 60_000)) {
    await recordSecurityEvent(bot.user_id, "AUTH_RATE_LIMITED", `AUTH_RATE_LIMITED heartbeat ip=${ip}`);
    return rateLimited();
  }
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(bot.user_id, body);
    if (leak) return leak;
    if (body.checks != null && !Array.isArray(body.checks)) {
      return json({ error: "'checks' must be a list" }, 400);
    }
    const guard = await guardHeartbeat(bot, request, body);
    if (!guard.ok) {
      if (guard.conflict) {
        await raiseAlert(bot, "SHARED_KEY_CONFLICT", "critical", guard.conflict, `${bot.id}|SHARED_KEY_CONFLICT`, {
          force: true,
        });
        await recordSecurityEvent(bot.user_id, "SHARED_KEY_CONFLICT", "SHARED_KEY_CONFLICT trial bot slot paused");
      } else if (guard.response.status === 402) {
        await recordSecurityEvent(bot.user_id, "TRIAL_EXPIRED", "TRIAL_EXPIRED heartbeat rejected");
      }
      return guard.response;
    }
    const result = await heartbeat(bot, {
      status: body.status != null ? String(body.status) : undefined,
      message: body.message != null ? String(body.message).slice(0, 900) : undefined,
      source: body.source != null ? String(body.source).slice(0, 80) : undefined,
      checks: Array.isArray(body.checks) ? (body.checks as RuleCheck[]) : undefined,
      instance_id: guard.identity.instanceId,
      host_fingerprint: guard.identity.fingerprint,
      source_ip: guard.identity.ip,
    });
    return json(result);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bad request" }, 400);
  }
}
