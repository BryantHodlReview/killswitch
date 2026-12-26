import { appendAudit } from "./audit";
import { sql, sqlOne } from "./db";
import { formatDiscord, formatTelegram, type Delivery } from "./dispatcher";
import { nowSeconds } from "./ids";
import { assertSafeWebhookUrl } from "./ssrf";

export const TELEGRAM_SEND_ORIGIN = "https://api.telegram.org";
export const DISCORD_WEBHOOK_HOSTS = new Set(["discord.com", "discordapp.com"]);

const DISCORD_PATH_RE = /^\/api\/webhooks\/\d{5,32}\/[A-Za-z0-9._-]{20,200}\/?$/;
const TELEGRAM_TOKEN_RE = /^\d{5,16}:[A-Za-z0-9_-]{20,80}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{1,20}$/;
const TELEGRAM_CHAT_USERNAME_RE = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/;
const CUSTOM_TELEGRAM_BASE_KEYS = [
  "telegramBaseUrl",
  "telegram_base_url",
  "telegramApiUrl",
  "telegram_api_url",
  "telegramUrl",
  "telegram_url",
  "baseUrl",
  "base_url",
  "apiBase",
  "api_base",
  "customBaseUrl",
  "custom_base_url",
];

export type ChannelConfig = {
  discordWebhookUrl: string | null;
  telegramBotToken: string | null;
  telegramChatId: string | null;
  note: string | null;
  source: "bot" | "account" | "none";
};

export type MaskedAlertChannels = {
  configured: boolean;
  source: "bot" | "account" | "none";
  discord: { configured: boolean; preview: string | null };
  telegram: { configured: boolean; preview: string | null; chatId: string | null };
  note: string | null;
};

export type ChannelTransport = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<{ status: number }>;

let channelTransport: ChannelTransport | null = null;

export function setAlertChannelTransportForTests(next: ChannelTransport | null): void {
  channelTransport = next;
}

export function validateDiscordWebhookUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const value = raw.trim();
  if (!value) return { ok: false, error: "Discord webhook URL is required" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "Discord webhook URL is not valid" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, error: "Discord webhook URL must use https" };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Discord webhook URL must not include credentials" };
  }
  if (url.port && url.port !== "443") {
    return { ok: false, error: "Discord webhook URL must use the default HTTPS port" };
  }
  if (url.search || url.hash) {
    return { ok: false, error: "Discord webhook URL must not include a query or fragment" };
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!DISCORD_WEBHOOK_HOSTS.has(host)) {
    return { ok: false, error: "Discord webhook host is not allowed" };
  }
  if (!DISCORD_PATH_RE.test(url.pathname)) {
    return { ok: false, error: "Discord webhook path must be /api/webhooks/<id>/<token>" };
  }
  return { ok: true, url: `https://${host}${url.pathname.replace(/\/$/, "")}` };
}

export function validateTelegramBotToken(raw: string): { ok: true; token: string } | { ok: false; error: string } {
  const token = raw.trim();
  if (!TELEGRAM_TOKEN_RE.test(token)) {
    return { ok: false, error: "Telegram bot token format is invalid" };
  }
  return { ok: true, token };
}

export function validateTelegramChatId(raw: string): { ok: true; chatId: string } | { ok: false; error: string } {
  const chatId = raw.trim();
  if (!TELEGRAM_CHAT_ID_RE.test(chatId) && !TELEGRAM_CHAT_USERNAME_RE.test(chatId)) {
    return { ok: false, error: "Telegram chat ID format is invalid" };
  }
  return { ok: true, chatId };
}

export function telegramSendMessageUrl(token: string): string {
  const checked = validateTelegramBotToken(token);
  if (!checked.ok) throw new Error(checked.error);
  return `${TELEGRAM_SEND_ORIGIN}/bot${checked.token}/sendMessage`;
}

export function rejectCustomTelegramBase(body: Record<string, unknown>): string | null {
  for (const key of CUSTOM_TELEGRAM_BASE_KEYS) {
    if (body[key] != null && String(body[key]).trim() !== "") {
      return "Custom Telegram base URLs are not allowed";
    }
  }
  return null;
}

export function maskDiscordWebhookUrl(url: string): string {
  const checked = validateDiscordWebhookUrl(url);
  const host = checked.ok ? new URL(checked.url).hostname : "discord.com";
  const tail = url.trim().slice(-4);
  return `https://${host}/api/webhooks/•••${tail}`;
}

export function maskTelegramBotToken(token: string): string {
  return `tg:•••${token.trim().slice(-4)}`;
}

function asText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

function pick(body: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(body, key)) return body[key];
  }
  return undefined;
}

function rowToConfig(row: Record<string, unknown> | null, source: ChannelConfig["source"]): ChannelConfig {
  if (!row) {
    return {
      discordWebhookUrl: null,
      telegramBotToken: null,
      telegramChatId: null,
      note: null,
      source: "none",
    };
  }
  return {
    discordWebhookUrl: asText(row.discord_webhook_url),
    telegramBotToken: asText(row.telegram_bot_token),
    telegramChatId: asText(row.telegram_chat_id),
    note: asText(row.note),
    source,
  };
}

function isConfigured(config: ChannelConfig): boolean {
  return Boolean(config.discordWebhookUrl || (config.telegramBotToken && config.telegramChatId));
}

export function maskAlertChannels(config: ChannelConfig): MaskedAlertChannels {
  const discordConfigured = Boolean(config.discordWebhookUrl);
  const telegramConfigured = Boolean(config.telegramBotToken && config.telegramChatId);
  return {
    configured: discordConfigured || telegramConfigured,
    source: isConfigured(config) ? config.source : "none",
    discord: {
      configured: discordConfigured,
      preview: config.discordWebhookUrl ? maskDiscordWebhookUrl(config.discordWebhookUrl) : null,
    },
    telegram: {
      configured: telegramConfigured,
      preview: config.telegramBotToken ? maskTelegramBotToken(config.telegramBotToken) : null,
      chatId: telegramConfigured ? config.telegramChatId : null,
    },
    note: config.note,
  };
}

export async function loadBotAlertChannels(userId: string, botId: string): Promise<ChannelConfig> {
  const botRow = await sqlOne<Record<string, unknown>>(
    "select * from bot_alert_channels where bot_id = $1 and user_id = $2",
    [botId, userId],
  );
  const botConfig = rowToConfig(botRow, "bot");
  if (isConfigured(botConfig)) return botConfig;
  const accountRow = await sqlOne<Record<string, unknown>>("select * from account_alert_channels where user_id = $1", [
    userId,
  ]);
  const accountConfig = rowToConfig(accountRow, "account");
  if (isConfigured(accountConfig)) {
    return { ...accountConfig, note: botConfig.note ?? accountConfig.note };
  }
  return { ...botConfig, source: botRow ? "bot" : "none" };
}

export async function saveBotAlertChannels(
  userId: string,
  botId: string,
  body: Record<string, unknown>,
): Promise<MaskedAlertChannels> {
  const customBase = rejectCustomTelegramBase(body);
  if (customBase) throw new Error(customBase);

  const currentBot = rowToConfig(
    await sqlOne<Record<string, unknown>>("select * from bot_alert_channels where bot_id = $1 and user_id = $2", [
      botId,
      userId,
    ]),
    "bot",
  );

  const discordRaw = pick(body, "discordWebhookUrl", "discord_webhook_url");
  const telegramTokenRaw = pick(body, "telegramBotToken", "telegram_bot_token");
  const telegramChatRaw = pick(body, "telegramChatId", "telegram_chat_id");
  const noteRaw = pick(body, "note", "label");

  let discordWebhookUrl = currentBot.discordWebhookUrl;
  if (discordRaw !== undefined) {
    if (discordRaw == null || String(discordRaw).trim() === "") discordWebhookUrl = null;
    else {
      const checked = validateDiscordWebhookUrl(String(discordRaw));
      if (!checked.ok) throw new Error(checked.error);
      discordWebhookUrl = checked.url;
    }
  }

  let telegramBotToken = currentBot.telegramBotToken;
  if (telegramTokenRaw !== undefined) {
    if (telegramTokenRaw == null || String(telegramTokenRaw).trim() === "") telegramBotToken = null;
    else {
      const checked = validateTelegramBotToken(String(telegramTokenRaw));
      if (!checked.ok) throw new Error(checked.error);
      telegramBotToken = checked.token;
    }
  }

  let telegramChatId = currentBot.telegramChatId;
  if (telegramChatRaw !== undefined) {
    if (telegramChatRaw == null || String(telegramChatRaw).trim() === "") telegramChatId = null;
    else {
      const checked = validateTelegramChatId(String(telegramChatRaw));
      if (!checked.ok) throw new Error(checked.error);
      telegramChatId = checked.chatId;
    }
  }

  if ((telegramBotToken && !telegramChatId) || (!telegramBotToken && telegramChatId)) {
    throw new Error("Telegram bot token and chat ID must be saved together");
  }

  const note = noteRaw === undefined ? currentBot.note : asText(noteRaw)?.slice(0, 160) ?? null;
  const updatedAt = nowSeconds();
  await sql(
    `insert into bot_alert_channels
      (bot_id, user_id, discord_webhook_url, telegram_bot_token, telegram_chat_id, note, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (bot_id) do update set
       discord_webhook_url = excluded.discord_webhook_url,
       telegram_bot_token = excluded.telegram_bot_token,
       telegram_chat_id = excluded.telegram_chat_id,
       note = excluded.note,
       updated_at = excluded.updated_at`,
    [botId, userId, discordWebhookUrl, telegramBotToken, telegramChatId, note, updatedAt],
  );

  const accountDefault = pick(body, "accountDefault", "account_default");
  if (accountDefault === true || accountDefault === "true" || accountDefault === 1) {
    await sql(
      `insert into account_alert_channels
        (user_id, discord_webhook_url, telegram_bot_token, telegram_chat_id, note, updated_at)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (user_id) do update set
         discord_webhook_url = excluded.discord_webhook_url,
         telegram_bot_token = excluded.telegram_bot_token,
         telegram_chat_id = excluded.telegram_chat_id,
         note = excluded.note,
         updated_at = excluded.updated_at`,
      [userId, discordWebhookUrl, telegramBotToken, telegramChatId, note, updatedAt],
    );
  }

  const saved = await loadBotAlertChannels(userId, botId);
  const masked = maskAlertChannels(saved);
  await appendAudit(
    userId,
    "ALERT_CHANNELS_UPDATED",
    `ALERT_CHANNELS_UPDATED bot=${botId} discord=${masked.discord.preview || "none"} telegram=${masked.telegram.preview || "none"}`,
  );
  return masked;
}

async function defaultTransport(
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
): Promise<{ status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      redirect: "error",
      signal: controller.signal,
    });
    return { status: response.status };
  } finally {
    clearTimeout(timer);
  }
}

async function postChannel(url: string, payload: Record<string, unknown>, channel: string): Promise<Delivery> {
  const started = Date.now();
  try {
    if (!channelTransport) {
      const safe = await assertSafeWebhookUrl(url, { allowPrivate: false });
      if (!safe.ok) {
        return { channel, ok: false, status: null, error: safe.error, latency_ms: Date.now() - started };
      }
    }
    const transport = channelTransport ?? defaultTransport;
    const response = await transport(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "killswitch/2.0" },
      body: JSON.stringify(payload),
    });
    return {
      channel,
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      latency_ms: Date.now() - started,
    };
  } catch (error) {
    return {
      channel,
      ok: false,
      status: null,
      error: error instanceof Error ? error.name : "Error",
      latency_ms: Date.now() - started,
    };
  }
}

export async function dispatchBotAlertChannels(
  userId: string,
  botId: string,
  botName: string,
  kind: string,
  severity: string,
  message: string,
): Promise<Delivery[]> {
  const config = await loadBotAlertChannels(userId, botId);
  const deliveries: Delivery[] = [];
  const alert = { bot: botName, kind, severity, message, ts: nowSeconds() };

  if (config.discordWebhookUrl) {
    const checked = validateDiscordWebhookUrl(config.discordWebhookUrl);
    const preview = maskDiscordWebhookUrl(config.discordWebhookUrl);
    const delivery = checked.ok
      ? await postChannel(checked.url, formatDiscord(alert), "discord")
      : { channel: "discord", ok: false, error: checked.error };
    deliveries.push(delivery);
    await appendAudit(
      userId,
      "ALERT_DISPATCH",
      `ALERT_DISPATCH id=${nowSeconds().toFixed(3)} bot=${botName} channel=discord kind=${kind} ok=${delivery.ok} status=${delivery.status ?? "none"} preview=${preview}`,
    );
  }

  if (config.telegramBotToken && config.telegramChatId) {
    const preview = maskTelegramBotToken(config.telegramBotToken);
    let delivery: Delivery;
    try {
      const url = telegramSendMessageUrl(config.telegramBotToken);
      if (!url.startsWith(`${TELEGRAM_SEND_ORIGIN}/bot`) || !url.endsWith("/sendMessage")) {
        delivery = { channel: "telegram", ok: false, error: "Telegram dispatch URL is not allowed" };
      } else {
        delivery = await postChannel(url, formatTelegram(alert, config.telegramChatId), "telegram");
      }
    } catch (error) {
      delivery = {
        channel: "telegram",
        ok: false,
        error: error instanceof Error ? error.message : "Telegram dispatch failed",
      };
    }
    deliveries.push(delivery);
    await appendAudit(
      userId,
      "ALERT_DISPATCH",
      `ALERT_DISPATCH id=${nowSeconds().toFixed(3)} bot=${botName} channel=telegram kind=${kind} ok=${delivery.ok} status=${delivery.status ?? "none"} preview=${preview}`,
    );
  }

  return deliveries;
}

export async function sendBotTestAlert(
  userId: string,
  botId: string,
  botName: string,
): Promise<{ ok: boolean; deliveries: Delivery[]; channels: MaskedAlertChannels }> {
  const channels = maskAlertChannels(await loadBotAlertChannels(userId, botId));
  if (!channels.configured) {
    throw new Error("Configure a Discord webhook or Telegram bot token and chat ID first");
  }
  const deliveries = await dispatchBotAlertChannels(
    userId,
    botId,
    botName,
    "TEST",
    "warning",
    "Killswitch test alert. If you received this, Telegram and Discord delivery is working.",
  );
  return { ok: deliveries.some((delivery) => delivery.ok), deliveries, channels };
}
