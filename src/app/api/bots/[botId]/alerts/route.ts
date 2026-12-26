import { isUser, requireUser } from "@/lib/auth";
import { loadBotAlertChannels, maskAlertChannels, saveBotAlertChannels } from "@/lib/bot-alerts";
import { getBotById } from "@/lib/engine";
import { json, readJson } from "@/lib/http";
import { rejectIfSecretLeak } from "@/lib/security-http";

export const runtime = "nodejs";

function noteFields(body: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (body.note != null) fields.note = body.note;
  if (body.label != null) fields.label = body.label;
  return fields;
}

export async function GET(request: Request, context: { params: Promise<{ botId: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { botId } = await context.params;
  const bot = await getBotById(user.id, botId);
  if (!bot) return json({ error: "Unknown bot" }, 404);
  return json(maskAlertChannels(await loadBotAlertChannels(user.id, bot.id)));
}

export async function PUT(request: Request, context: { params: Promise<{ botId: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { botId } = await context.params;
  const bot = await getBotById(user.id, botId);
  if (!bot) return json({ error: "Unknown bot" }, 404);
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(user.id, noteFields(body));
    if (leak) return leak;
    const saved = await saveBotAlertChannels(user.id, bot.id, body);
    return json(saved);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not save alert channels" }, 400);
  }
}
