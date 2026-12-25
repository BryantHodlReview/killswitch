import { isUser, requireUser } from "@/lib/auth";
import { sendAlert } from "@/lib/dispatcher";
import { getSettings } from "@/lib/engine";
import { json } from "@/lib/http";
import { nowSeconds } from "@/lib/ids";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const settings = await getSettings(user.id);
  if (!settings.alert_webhook_url) return json({ error: "Configure an alert webhook URL first" }, 400);
  const deliveries = await sendAlert(settings, {
    id: "test",
    bot: "killswitch-test",
    kind: "TEST",
    severity: "warning",
    message: "Killswitch test alert. If you received this, alert delivery is working.",
    ts: nowSeconds(),
  });
  return json({ ok: deliveries.some((d) => d.ok), deliveries });
}
