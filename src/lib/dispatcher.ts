import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { allowPrivateWebhooks, assertSafeWebhookUrl } from "./ssrf";

export const SIG_HEADER = "X-Killswitch-Signature";
export const TS_HEADER = "X-Killswitch-Timestamp";

export type AlertPayload = {
  id?: string;
  bot?: string | null;
  kind?: string;
  severity?: string;
  message?: string | null;
  ts?: number;
};

export type Delivery = {
  channel: string;
  ok: boolean;
  status?: number | null;
  error?: string;
  skipped?: string;
  latency_ms?: number;
};

export function sign(secret: string, timestamp: string, body: Buffer | string): string {
  const raw = typeof body === "string" ? Buffer.from(body) : body;
  const mac = createHmac("sha256", secret).update(timestamp).update(".").update(raw).digest("hex");
  return `sha256=${mac}`;
}

export function verify(
  secret: string,
  timestamp: string,
  body: Buffer | string,
  signature: string,
  opts: { maxAgeS?: number; now?: number } = {},
): boolean {
  const maxAgeS = opts.maxAgeS ?? 300;
  const now = opts.now ?? Date.now() / 1000;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > maxAgeS) return false;
  const expected = sign(secret, timestamp, body);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature || "");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function formatGeneric(alert: AlertPayload): Record<string, unknown> {
  return {
    source: "killswitch",
    alert_id: alert.id,
    bot: alert.bot,
    kind: alert.kind,
    severity: alert.severity,
    message: alert.message,
    ts: alert.ts,
  };
}

function alertText(alert: AlertPayload): string {
  const icon = alert.severity === "critical" ? "[CRITICAL]" : alert.severity === "warning" ? "[WARNING]" : "[INFO]";
  return `${icon} Killswitch ${alert.kind}: ${alert.message}`;
}

export function formatTelegram(alert: AlertPayload, chatId?: string | null): Record<string, unknown> {
  const body: Record<string, unknown> = { text: alertText(alert), disable_web_page_preview: true };
  if (chatId) body.chat_id = chatId;
  return body;
}

export function formatDiscord(alert: AlertPayload): Record<string, unknown> {
  return { content: alertText(alert).slice(0, 1900), username: "Killswitch" };
}

export async function postJson(
  url: string,
  payload: Record<string, unknown>,
  headers: Record<string, string> = {},
  timeoutMs = 10000,
): Promise<Delivery> {
  const check = await assertSafeWebhookUrl(url, { allowPrivate: allowPrivateWebhooks() });
  if (!check.ok) return { channel: "webhook", ok: false, error: check.error };
  const body = JSON.stringify(payload);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(check.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "killswitch/1.0",
        ...headers,
      },
      body,
      redirect: "manual",
      signal: controller.signal,
    });
    return {
      channel: "webhook",
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      latency_ms: Date.now() - started,
    };
  } catch (error) {
    return {
      channel: "webhook",
      ok: false,
      status: null,
      error: error instanceof Error ? error.name : "Error",
      latency_ms: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

export type DispatchSettings = {
  alert_webhook_url?: string | null;
  alert_format?: string | null;
  telegram_chat_id?: string | null;
  kill_switch_url?: string | null;
  kill_switch_secret?: string | null;
};

export async function sendAlert(settings: DispatchSettings, alert: AlertPayload): Promise<Delivery[]> {
  const url = settings.alert_webhook_url?.trim();
  if (!url) return [];
  const format = (settings.alert_format || "generic").toLowerCase();
  let payload: Record<string, unknown>;
  if (format === "telegram") payload = formatTelegram(alert, settings.telegram_chat_id);
  else if (format === "discord") payload = formatDiscord(alert);
  else payload = formatGeneric(alert);
  const result = await postJson(url, payload);
  return [{ ...result, channel: format }];
}

export function buildKillSwitch(
  secret: string,
  bot: string,
  reason: string,
  alertId?: string | null,
): { payload: Record<string, unknown>; headers: Record<string, string>; body: string } {
  const payload = {
    source: "killswitch",
    action: "kill_switch",
    bot,
    reason,
    alert_id: alertId ?? null,
    ts: Date.now() / 1000,
    nonce: randomBytes(8).toString("hex"),
  };
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const headers = {
    [TS_HEADER]: ts,
    [SIG_HEADER]: sign(secret, ts, body),
  };
  return { payload, headers, body };
}

export async function sendKillSwitch(
  settings: DispatchSettings,
  bot: string,
  reason: string,
  alertId?: string | null,
): Promise<Delivery> {
  if (!settings.kill_switch_url || !settings.kill_switch_secret) {
    return { channel: "kill_switch", ok: false, skipped: "not configured" };
  }
  const built = buildKillSwitch(settings.kill_switch_secret, bot, reason, alertId);
  const check = await assertSafeWebhookUrl(settings.kill_switch_url, { allowPrivate: allowPrivateWebhooks() });
  if (!check.ok) return { channel: "kill_switch", ok: false, error: check.error };
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetch(check.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "killswitch/1.0",
        ...built.headers,
      },
      body: built.body,
      redirect: "manual",
      signal: controller.signal,
    });
    return {
      channel: "kill_switch",
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      latency_ms: Date.now() - started,
    };
  } catch (error) {
    return {
      channel: "kill_switch",
      ok: false,
      status: null,
      error: error instanceof Error ? error.name : "Error",
      latency_ms: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}
