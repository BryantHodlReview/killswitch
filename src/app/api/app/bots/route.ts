import { isUser, requireUser } from "@/lib/auth";
import { createBot, dashboardData, type RuleInput } from "@/lib/engine";
import { json, readJson } from "@/lib/http";
import { rejectIfSecretLeak } from "@/lib/security-http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const data = await dashboardData(user.id);
  return json({ bots: data.bots, limits: data.limits });
}

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(user.id, body);
    if (leak) return leak;
    const created = await createBot(user.id, {
      name: String(body.name || "").trim(),
      label: body.label != null ? String(body.label) : undefined,
      timeout_s: body.timeout_s != null ? Number(body.timeout_s) : undefined,
      spam_window_s: body.spam_window_s != null ? Number(body.spam_window_s) : undefined,
      spam_threshold: body.spam_threshold != null ? Number(body.spam_threshold) : undefined,
      rules: Array.isArray(body.rules) ? (body.rules as RuleInput[]) : undefined,
    });
    return json(
      {
        bot: { id: created.bot.id, name: created.bot.name, label: created.bot.label },
        token: created.token,
        heartbeat_url: "/api/v1/heartbeat",
        events_url: "/api/v1/events",
      },
      201,
    );
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not create bot" }, 400);
  }
}
