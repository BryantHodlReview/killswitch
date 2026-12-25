import { event, getBotByToken } from "@/lib/engine";
import { bearerToken, clientKey, json, rateLimit, readJson } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return json({ error: "Bot token required" }, 401);
  if (!rateLimit(clientKey(request, `ev:${token.slice(0, 12)}`), 120, 60_000)) {
    return json({ error: "Rate limit exceeded" }, 429);
  }
  const bot = await getBotByToken(token);
  if (!bot) return json({ error: "Invalid bot token" }, 401);
  try {
    const body = await readJson(request);
    const result = await event(bot, {
      kind: body.kind != null ? String(body.kind).slice(0, 80) : "event",
      message: body.message != null ? String(body.message).slice(0, 900) : "",
      fingerprint: body.fingerprint != null ? String(body.fingerprint).slice(0, 64) : undefined,
    });
    return json(result);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bad request" }, 400);
  }
}
