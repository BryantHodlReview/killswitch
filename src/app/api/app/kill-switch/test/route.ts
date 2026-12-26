import { isUser, requireUser } from "@/lib/auth";
import { sendKillSwitch } from "@/lib/dispatcher";
import { getSettings } from "@/lib/engine";
import { json } from "@/lib/http";
import { getAccountPlan, upgradeMessage } from "@/lib/plans";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const plan = await getAccountPlan(user.id);
  if (!plan.signedKillSwitch) return json({ error: upgradeMessage("kill-switch", plan.id) }, 403);
  const settings = await getSettings(user.id);
  if (!settings.kill_switch_url) return json({ error: "Configure a kill-switch webhook URL first" }, 400);
  const delivery = await sendKillSwitch(
    settings,
    "killswitch-test",
    "Killswitch test: signed kill-switch webhook",
    "test",
  );
  return json({ ok: delivery.ok, delivery });
}
