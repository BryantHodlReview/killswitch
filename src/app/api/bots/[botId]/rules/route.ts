import { isUser, requireUser } from "@/lib/auth";
import { loadAutoTripRules, saveAutoTripRules } from "@/lib/auto-trip-rules";
import { getBotById } from "@/lib/engine";
import { json, readJson } from "@/lib/http";
import { rejectIfSecretLeak } from "@/lib/security-http";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ botId: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { botId } = await context.params;
  const bot = await getBotById(user.id, botId);
  if (!bot) return json({ error: "Unknown bot" }, 404);
  const rules = await loadAutoTripRules(user.id, bot.id);
  if (!rules) return json({ error: "Unknown bot" }, 404);
  return json(rules);
}

export async function PUT(request: Request, context: { params: Promise<{ botId: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { botId } = await context.params;
  const bot = await getBotById(user.id, botId);
  if (!bot) return json({ error: "Unknown bot" }, 404);
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(user.id, body);
    if (leak) return leak;
    return json(await saveAutoTripRules(user.id, bot.id, body));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not save auto-trip rules" }, 400);
  }
}
