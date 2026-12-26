import { isUser, requireUser } from "@/lib/auth";
import { deleteBot, getBotById, updateBot, type RuleInput } from "@/lib/engine";
import { json, readJson } from "@/lib/http";
import { rejectIfSecretLeak } from "@/lib/security-http";

export const runtime = "nodejs";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { id } = await context.params;
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(user.id, body);
    if (leak) return leak;
    const bot = await updateBot(user.id, id, {
      label: body.label != null ? String(body.label) : undefined,
      timeout_s: body.timeout_s != null ? Number(body.timeout_s) : undefined,
      spam_window_s: body.spam_window_s != null ? Number(body.spam_window_s) : undefined,
      spam_threshold: body.spam_threshold != null ? Number(body.spam_threshold) : undefined,
      rules: Array.isArray(body.rules) ? (body.rules as RuleInput[]) : undefined,
    });
    return json({ bot: { id: bot.id, name: bot.name, status: bot.status } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not update bot" }, 400);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { id } = await context.params;
  const bot = await getBotById(user.id, id);
  if (!bot) return json({ error: "Unknown bot" }, 404);
  await deleteBot(user.id, id);
  return json({ ok: true });
}
