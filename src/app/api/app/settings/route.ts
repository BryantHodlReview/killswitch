import { isUser, requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { getSettings } from "@/lib/engine";
import { json, readJson } from "@/lib/http";
import { randomToken } from "@/lib/ids";
import { recordSecurityEvent } from "@/lib/audit";
import { rejectIfSecretLeak } from "@/lib/security-http";
import { allowPrivateWebhooks, guardWebhookUrl } from "@/lib/ssrf-guard";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const settings = await getSettings(user.id);
  return json({
    alert_webhook_url: settings.alert_webhook_url,
    alert_format: settings.alert_format,
    telegram_chat_id: settings.telegram_chat_id,
    kill_switch_url: settings.kill_switch_url,
    kill_switch_secret: settings.kill_switch_secret,
    alert_cooldown_s: settings.alert_cooldown_s,
  });
}

export async function PUT(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(user.id, body);
    if (leak) return leak;
    const current = await getSettings(user.id);
    const alertUrl = body.alert_webhook_url == null ? current.alert_webhook_url : String(body.alert_webhook_url).trim();
    const killUrl = body.kill_switch_url == null ? current.kill_switch_url : String(body.kill_switch_url).trim();
    const format = String(body.alert_format || current.alert_format || "generic").toLowerCase();
    if (!["generic", "telegram", "discord"].includes(format)) {
      return json({ error: "alert_format must be generic, telegram, or discord" }, 400);
    }
    if (alertUrl) {
      const check = await guardWebhookUrl(alertUrl, { allowPrivate: allowPrivateWebhooks() });
      if (!check.ok) {
        await recordSecurityEvent(user.id, "SSRF_BLOCKED", "SSRF_BLOCKED alert webhook rejected");
        return json({ error: check.error, code: "SSRF_BLOCKED" }, 400);
      }
    }
    if (killUrl) {
      const check = await guardWebhookUrl(killUrl, { allowPrivate: allowPrivateWebhooks() });
      if (!check.ok) {
        await recordSecurityEvent(user.id, "SSRF_BLOCKED", "SSRF_BLOCKED kill-switch webhook rejected");
        return json({ error: check.error, code: "SSRF_BLOCKED" }, 400);
      }
    }
    const rotate = Boolean(body.rotate_secret);
    const secret = rotate ? randomToken(32) : current.kill_switch_secret;
    await sql(
      `update user_settings
       set alert_webhook_url = $1, alert_format = $2, telegram_chat_id = $3, kill_switch_url = $4, kill_switch_secret = $5
       where user_id = $6`,
      [
        alertUrl || null,
        format,
        body.telegram_chat_id != null ? String(body.telegram_chat_id).slice(0, 80) : current.telegram_chat_id,
        killUrl || null,
        secret,
        user.id,
      ],
    );
    return json({ ok: true, kill_switch_secret: secret });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not save settings" }, 400);
  }
}
