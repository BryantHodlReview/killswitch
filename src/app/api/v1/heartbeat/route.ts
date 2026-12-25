import { getBotByToken, heartbeat } from "@/lib/engine";
import { bearerToken, clientKey, json, rateLimit, readJson } from "@/lib/http";
import type { RuleCheck } from "@/lib/rules";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return json({ error: "Bot token required" }, 401);
  if (!rateLimit(clientKey(request, `hb:${token.slice(0, 12)}`), 120, 60_000)) {
    return json({ error: "Rate limit exceeded" }, 429);
  }
  const bot = await getBotByToken(token);
  if (!bot) return json({ error: "Invalid bot token" }, 401);
  try {
    const body = await readJson(request);
    if (body.checks != null && !Array.isArray(body.checks)) {
      return json({ error: "'checks' must be a list" }, 400);
    }
    const result = await heartbeat(bot, {
      status: body.status != null ? String(body.status) : undefined,
      message: body.message != null ? String(body.message).slice(0, 900) : undefined,
      source: body.source != null ? String(body.source).slice(0, 80) : undefined,
      checks: Array.isArray(body.checks) ? (body.checks as RuleCheck[]) : undefined,
    });
    return json(result);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bad request" }, 400);
  }
}
