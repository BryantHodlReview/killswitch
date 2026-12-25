import { isUser, requireUser } from "@/lib/auth";
import { resetKillSwitch } from "@/lib/engine";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { id } = await context.params;
  try {
    await resetKillSwitch(user.id, id);
    return json({ ok: true, kill_switch: "disarmed" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not reset kill-switch" }, 400);
  }
}
