import { getBotByToken, reportChecks } from "@/lib/engine";
import { bearerToken, json, readJson } from "@/lib/http";
import type { RuleCheck } from "@/lib/rules";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return json({ error: "Bot token required" }, 401);
  const bot = await getBotByToken(token);
  if (!bot) return json({ error: "Invalid bot token" }, 401);
  try {
    const body = await readJson(request);
    if (!Array.isArray(body.checks)) return json({ error: "'checks' must be a list" }, 400);
    return json(await reportChecks(bot, body.checks as RuleCheck[]));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bad request" }, 400);
  }
}
