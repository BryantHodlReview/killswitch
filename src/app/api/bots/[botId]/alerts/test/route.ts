import { isUser, requireUser } from "@/lib/auth";
import { sendBotTestAlert } from "@/lib/bot-alerts";
import { getBotById } from "@/lib/engine";
import { clientKey, json, rateLimit } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ botId: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  if (!rateLimit(clientKey(request, `alert-test:${user.id}`), 8, 60_000)) {
    return json({ error: "Test alerts are limited to 8 per minute" }, 429);
  }
  const { botId } = await context.params;
  const bot = await getBotById(user.id, botId);
  if (!bot) return json({ error: "Unknown bot" }, 404);
  try {
    const result = await sendBotTestAlert(user.id, bot.id, bot.name);
    return json(result);
  } catch (error) {
    return json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Could not send test alert",
        deliveries: [],
      },
      400,
    );
  }
}
