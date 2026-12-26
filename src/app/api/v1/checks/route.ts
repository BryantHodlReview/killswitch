import { getBotByToken, reportChecks } from "@/lib/engine";
import { bearerToken, json, readJson } from "@/lib/http";
import type { RuleCheck } from "@/lib/rules";
import { rejectIfSecretLeak } from "@/lib/security-http";
import { monitoringBlock } from "@/lib/trial";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return json({ error: "Bot token required" }, 401);
  const bot = await getBotByToken(token);
  if (!bot) return json({ error: "Invalid bot token" }, 401);
  const blocked = await monitoringBlock(bot.user_id);
  if (blocked) return blocked;
  if (bot.sharing_paused) {
    return json({ status: "SHARED_KEY_CONFLICT", error: "SHARED_KEY_CONFLICT — this trial bot slot is paused until the account is upgraded." }, 409);
  }
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(bot.user_id, body);
    if (leak) return leak;
    if (!Array.isArray(body.checks)) return json({ error: "'checks' must be a list" }, 400);
    return json(await reportChecks(bot, body.checks as RuleCheck[]));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bad request" }, 400);
  }
}
