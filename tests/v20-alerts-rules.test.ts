import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as createBotRoute } from "../src/app/api/app/bots/route";
import { POST as addWallet } from "../src/app/api/app/wallets/route";
import { POST as checkWallet } from "../src/app/api/app/wallets/[id]/check/route";
import { POST as heartbeatRoute } from "../src/app/api/v1/heartbeat/route";
import { GET as getAlerts, PUT as putAlerts } from "../src/app/api/bots/[botId]/alerts/route";
import { POST as testAlerts } from "../src/app/api/bots/[botId]/alerts/test/route";
import { GET as getRules, PUT as putRules } from "../src/app/api/bots/[botId]/rules/route";
import { POST as scanThreatGraphRoute } from "../src/app/api/threat-graph/scan/route";
import { POST as flagCounterpartyRoute } from "../src/app/api/threat-graph/flag-counterparty/route";
import { verifyAuditChain } from "../src/lib/audit";
import {
  maskDiscordWebhookUrl,
  maskTelegramBotToken,
  setAlertChannelTransportForTests,
  telegramSendMessageUrl,
  validateDiscordWebhookUrl,
  validateTelegramBotToken,
  validateTelegramChatId,
} from "../src/lib/bot-alerts";
import { resetLocalDbForTests, sql, sqlOne } from "../src/lib/db";
import { detectDrainVelocity } from "../src/lib/drain";
import { recompute, setClock } from "../src/lib/engine";
import { resetRateLimits } from "../src/lib/http";
import { setCounterpartyFetchForTests } from "../src/lib/threat-graph-rpc";
import { setWalletSnapshotForTests, type WalletSnapshot } from "../src/lib/wallet";

process.env.KILLSWITCH_DB_MEMORY = "1";
process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "1";

const DISCORD_URL = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f";
const DISCORDAPP_URL = "https://discordapp.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f";
const TELEGRAM_TOKEN = "123456789:AAHxxxxxxxxxxxxxxxxxxxx7x2Q";
const TELEGRAM_CHAT = "-1001234567890";
const WALLET_A = "0x" + "11".repeat(20);
const SHARED = "0x" + "33".repeat(20);
const OPENAI_KEY = ["sk", "a".repeat(24)].join("-");

type Captured = { url: string; body: string };

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie") || "";
  return raw.split(";")[0];
}

async function jsonReq(
  handler: (req: Request, context: { params: Promise<{ botId: string }> }) => Promise<Response>,
  url: string,
  init: RequestInit = {},
  params: { botId: string },
) {
  const res = await handler(new Request(url, init), { params: Promise.resolve(params) });
  const body = await res.json();
  return { res, body };
}

async function jsonReqPlain(handler: (req: Request) => Promise<Response>, url: string, init: RequestInit = {}) {
  const res = await handler(new Request(url, init));
  const body = await res.json();
  return { res, body };
}

async function signupAccount(email: string) {
  const signupRes = await jsonReqPlain(signup, "http://local/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "password1", acceptedRequirements: true }),
  });
  expect(signupRes.res.status).toBe(201);
  const cookie = cookieFrom(signupRes.res);
  const user = await sqlOne<{ id: string }>("select id from users where email = $1", [email]);
  await sql("update users set plan = 'max', plan_expires_at = $1 where id = $2", [Date.now() / 1000 + 86400, user?.id]);
  return { cookie, userId: String(user?.id) };
}

async function createBot(cookie: string, name: string) {
  const created = await jsonReqPlain(createBotRoute, "http://local/api/app/bots", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name, timeout_s: 60 }),
  });
  expect(created.res.status).toBe(201);
  const bot = await sqlOne<{ id: string; token: string }>("select id, token from bots where name = $1", [name]);
  return { id: String(bot?.id), token: String(bot?.token) };
}

function snapshot(balance: number): WalletSnapshot {
  return {
    chain: "base",
    address: "0x" + "11".repeat(20),
    rpc: "test",
    balance,
    unit: "ETH",
    total_outflow: 0,
    outgoing_count: 0,
    outflows: [],
    inflows: [],
    elapsed_ms: 1,
    extra: { nonce: 0 },
  };
}

describe("v2.0 alert channels and auto-trip rules", () => {
  const captured: Captured[] = [];

  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setWalletSnapshotForTests(null);
    setCounterpartyFetchForTests(null);
    captured.length = 0;
    setAlertChannelTransportForTests(async (url, init) => {
      captured.push({ url, body: init.body });
      return { status: 204 };
    });
  });

  afterEach(() => {
    resetRateLimits();
    setWalletSnapshotForTests(null);
    setCounterpartyFetchForTests(null);
    setAlertChannelTransportForTests(null);
    setClock(null);
  });

  it("accepts allowlisted Discord and Telegram credentials and rejects SSRF targets", () => {
    expect(validateDiscordWebhookUrl(DISCORD_URL).ok).toBe(true);
    expect(validateDiscordWebhookUrl(DISCORDAPP_URL).ok).toBe(true);
    expect(validateDiscordWebhookUrl("http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f").ok).toBe(
      false,
    );
    expect(validateDiscordWebhookUrl("https://localhost/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f").ok).toBe(
      false,
    );
    expect(validateDiscordWebhookUrl("https://127.0.0.1/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f").ok).toBe(
      false,
    );
    expect(validateDiscordWebhookUrl("https://evil.example/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f").ok).toBe(
      false,
    );
    expect(validateDiscordWebhookUrl("https://discord.com.evil.example/api/webhooks/1/abcdefghijklmnopqrstuvwxyz9a1f").ok).toBe(
      false,
    );
    expect(validateTelegramBotToken(TELEGRAM_TOKEN).ok).toBe(true);
    expect(validateTelegramBotToken("not-a-token").ok).toBe(false);
    expect(validateTelegramChatId(TELEGRAM_CHAT).ok).toBe(true);
    expect(validateTelegramChatId("bad chat").ok).toBe(false);
    expect(telegramSendMessageUrl(TELEGRAM_TOKEN)).toBe(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`);
    expect(maskDiscordWebhookUrl(DISCORD_URL)).toBe("https://discord.com/api/webhooks/•••9a1f");
    expect(maskTelegramBotToken(TELEGRAM_TOKEN)).toBe("tg:•••7x2Q");
  });

  it("rejects hostile Discord URLs and custom Telegram bases on PUT", async () => {
    const { cookie } = await signupAccount("alerts-ssrf@example.com");
    const bot = await createBot(cookie, "ssrf-bot");
    const unauth = await getAlerts(new Request(`http://local/api/bots/${bot.id}/alerts`), {
      params: Promise.resolve({ botId: bot.id }),
    });
    expect(unauth.status).toBe(401);

    for (const discordWebhookUrl of [
      "http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f",
      "https://localhost/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f",
      "https://127.0.0.1/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f",
      "https://hooks.example.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz9a1f",
    ]) {
      const rejected = await jsonReq(
        putAlerts,
        `http://local/api/bots/${bot.id}/alerts`,
        {
          method: "PUT",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({ discordWebhookUrl }),
        },
        { botId: bot.id },
      );
      expect(rejected.res.status).toBe(400);
    }

    const customBase = await jsonReq(
      putAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          telegramBotToken: TELEGRAM_TOKEN,
          telegramChatId: TELEGRAM_CHAT,
          telegramBaseUrl: "https://evil.example",
        }),
      },
      { botId: bot.id },
    );
    expect(customBase.res.status).toBe(400);
  });

  it("never returns raw Discord webhook URLs or Telegram bot tokens on GET", async () => {
    const { cookie, userId } = await signupAccount("alerts-mask@example.com");
    const bot = await createBot(cookie, "mask-bot");
    const saved = await jsonReq(
      putAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          discordWebhookUrl: DISCORD_URL,
          telegramBotToken: TELEGRAM_TOKEN,
          telegramChatId: TELEGRAM_CHAT,
          note: "ops desk",
        }),
      },
      { botId: bot.id },
    );
    expect(saved.res.status).toBe(200);
    expect(saved.body.configured).toBe(true);
    expect(saved.body.discord.preview).toBe("https://discord.com/api/webhooks/•••9a1f");
    expect(saved.body.telegram.preview).toBe("tg:•••7x2Q");

    const listed = await jsonReq(
      getAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      { headers: { cookie } },
      { botId: bot.id },
    );
    const dumped = JSON.stringify(listed.body);
    expect(listed.res.status).toBe(200);
    expect(listed.body.configured).toBe(true);
    expect(dumped).not.toContain(DISCORD_URL);
    expect(dumped).not.toContain(TELEGRAM_TOKEN);
    expect(dumped).not.toContain("abcdefghijklmnopqrstuvwxyz9a1f");
    expect(listed.body.discord.preview).toContain("•••9a1f");
    expect(listed.body.telegram.preview).toBe("tg:•••7x2Q");

    const leak = await jsonReq(
      putAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ note: OPENAI_KEY }),
      },
      { botId: bot.id },
    );
    expect(leak.res.status).toBe(400);
    expect(leak.body.code).toBe("SECRET_LEAK_BLOCKED");

    const audit = JSON.stringify(await sql("select redacted_summary from audit_logs where user_id = $1", [userId]));
    expect(audit).toContain("ALERT_CHANNELS_UPDATED");
    expect(audit).not.toContain(DISCORD_URL);
    expect(audit).not.toContain(TELEGRAM_TOKEN);
    expect((await verifyAuditChain(userId)).valid).toBe(true);
  });

  it("sends a test alert through the mock transport and records a structured network failure", async () => {
    const { cookie, userId } = await signupAccount("alerts-test@example.com");
    const bot = await createBot(cookie, "test-bot");
    await jsonReq(
      putAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          discordWebhookUrl: DISCORD_URL,
          telegramBotToken: TELEGRAM_TOKEN,
          telegramChatId: TELEGRAM_CHAT,
        }),
      },
      { botId: bot.id },
    );

    const sent = await jsonReq(
      testAlerts,
      `http://local/api/bots/${bot.id}/alerts/test`,
      { method: "POST", headers: { cookie } },
      { botId: bot.id },
    );
    expect(sent.res.status).toBe(200);
    expect(sent.body.ok).toBe(true);
    expect(captured.map((item) => item.url)).toEqual([
      DISCORD_URL,
      `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`,
    ]);
    expect(captured[1].body).toContain(TELEGRAM_CHAT);
    expect(JSON.stringify(sent.body)).not.toContain(TELEGRAM_TOKEN);
    expect(JSON.stringify(sent.body)).not.toContain(DISCORD_URL);

    setAlertChannelTransportForTests(async () => {
      throw new Error("network down");
    });
    const failed = await jsonReq(
      testAlerts,
      `http://local/api/bots/${bot.id}/alerts/test`,
      { method: "POST", headers: { cookie } },
      { botId: bot.id },
    );
    expect(failed.res.status).toBe(200);
    expect(failed.body.ok).toBe(false);
    expect(failed.body.deliveries[0].ok).toBe(false);
    expect(failed.body.deliveries[0].error).toBeTruthy();

    const dispatches = await sql<{ redacted_summary: string }>(
      "select redacted_summary from audit_logs where user_id = $1 and event_type = 'ALERT_DISPATCH'",
      [userId],
    );
    expect(dispatches.length).toBeGreaterThan(0);
    expect(JSON.stringify(dispatches)).not.toContain(TELEGRAM_TOKEN);
    expect(JSON.stringify(dispatches)).not.toContain(DISCORD_URL);
  });

  it("clamps and persists custom auto-trip rules", async () => {
    const { cookie } = await signupAccount("rules-clamp@example.com");
    const bot = await createBot(cookie, "rules-bot");
    const defaults = await jsonReq(
      getRules,
      `http://local/api/bots/${bot.id}/rules`,
      { headers: { cookie } },
      { botId: bot.id },
    );
    expect(defaults.res.status).toBe(200);
    expect(defaults.body.heartbeatTimeoutSec).toBe(60);
    expect(defaults.body.drainVelocityThresholdPct).toBe(35);
    expect(defaults.body.autoTripOnStale).toBe(false);
    expect(defaults.body.autoTripOnDrain).toBe(true);
    expect(defaults.body.autoTripOnThreatGraphCritical).toBe(false);

    const saved = await jsonReq(
      putRules,
      `http://local/api/bots/${bot.id}/rules`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          heartbeatTimeoutSec: 12,
          drainVelocityThresholdPct: 140,
          autoTripOnStale: true,
          autoTripOnDrain: false,
          autoTripOnThreatGraphCritical: true,
        }),
      },
      { botId: bot.id },
    );
    expect(saved.res.status).toBe(200);
    expect(saved.body.heartbeatTimeoutSec).toBe(30);
    expect(saved.body.drainVelocityThresholdPct).toBe(90);
    expect(saved.body.autoTripOnStale).toBe(true);
    expect(saved.body.autoTripOnDrain).toBe(false);
    expect(saved.body.autoTripOnThreatGraphCritical).toBe(true);

    const loaded = await jsonReq(
      getRules,
      `http://local/api/bots/${bot.id}/rules`,
      { headers: { cookie } },
      { botId: bot.id },
    );
    expect(loaded.body).toEqual(saved.body);
  });

  it("auto-trips on a custom drain threshold and writes the hash chain", async () => {
    expect(detectDrainVelocity(2, 1.7, 0.1).spiked).toBe(true);
    expect(detectDrainVelocity(2, 1.7, 0.35).spiked).toBe(false);

    const { cookie, userId } = await signupAccount("drain-trip@example.com");
    const bot = await createBot(cookie, "drain-bot");
    await jsonReq(
      putAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ discordWebhookUrl: DISCORD_URL }),
      },
      { botId: bot.id },
    );
    await jsonReq(
      putRules,
      `http://local/api/bots/${bot.id}/rules`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ drainVelocityThresholdPct: 10, autoTripOnDrain: true }),
      },
      { botId: bot.id },
    );
    const added = await jsonReqPlain(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        chain: "base",
        address: "0x" + "11".repeat(20),
        max_outflow: 10,
        qes_hot_cap: 10,
        bot_id: bot.id,
      }),
    });
    expect(added.res.status).toBe(201);

    setWalletSnapshotForTests(async () => snapshot(2));
    const first = await checkWallet(
      new Request(`http://local/api/app/wallets/${added.body.id}/check`, { method: "POST", headers: { cookie } }),
      { params: Promise.resolve({ id: String(added.body.id) }) },
    );
    expect(first.status).toBe(200);

    captured.length = 0;
    setWalletSnapshotForTests(async () => snapshot(1.7));
    const second = await checkWallet(
      new Request(`http://local/api/app/wallets/${added.body.id}/check`, { method: "POST", headers: { cookie } }),
      { params: Promise.resolve({ id: String(added.body.id) }) },
    );
    const secondBody = await second.json();
    expect(second.status).toBe(200);
    expect(secondBody.velocity.spiked).toBe(true);

    const row = await sqlOne<{ status: string; kill_switch: string; defense_paused: boolean }>(
      "select status, kill_switch, defense_paused from bots where id = $1",
      [bot.id],
    );
    expect(row?.kill_switch).toBe("armed");
    expect(row?.status).toBe("paused");
    expect(captured.some((item) => item.url === DISCORD_URL)).toBe(true);

    const events = await sql<{ event_type: string }>(
      "select event_type from audit_logs where user_id = $1 and event_type in ('DRAIN_VELOCITY_SPIKE','AUTO_TRIP_FIRED','KILLSWITCH_TRIGGERED')",
      [userId],
    );
    expect(events.map((event) => event.event_type)).toEqual(
      expect.arrayContaining(["DRAIN_VELOCITY_SPIKE", "AUTO_TRIP_FIRED", "KILLSWITCH_TRIGGERED"]),
    );
    expect((await verifyAuditChain(userId)).valid).toBe(true);
  });

  it("auto-trips on Threat-Graph CRITICAL when the custom rule is enabled", async () => {
    const { cookie, userId } = await signupAccount("threat-trip@example.com");
    const bot = await createBot(cookie, "threat-bot");
    await jsonReq(
      putAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          telegramBotToken: TELEGRAM_TOKEN,
          telegramChatId: TELEGRAM_CHAT,
        }),
      },
      { botId: bot.id },
    );
    await jsonReq(
      putRules,
      `http://local/api/bots/${bot.id}/rules`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ autoTripOnThreatGraphCritical: true }),
      },
      { botId: bot.id },
    );
    await jsonReqPlain(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        chain: "ethereum",
        address: WALLET_A,
        max_outflow: 10,
        qes_hot_cap: 10,
        bot_id: bot.id,
      }),
    });
    setCounterpartyFetchForTests(async () => [{ address: SHARED, direction: "out", txCount: 1, lastSeenAt: 50 }]);
    const scanned = await jsonReqPlain(scanThreatGraphRoute, "http://local/api/threat-graph/scan", {
      method: "POST",
      headers: { cookie },
    });
    expect(scanned.res.status).toBe(200);

    captured.length = 0;
    const flagged = await jsonReqPlain(flagCounterpartyRoute, "http://local/api/threat-graph/flag-counterparty", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "ethereum", address: SHARED, reason: "suspected drainer" }),
    });
    expect(flagged.res.status).toBe(200);
    expect(flagged.body.graph.status).toBe("CRITICAL");

    const row = await sqlOne<{ status: string; kill_switch: string }>(
      "select status, kill_switch from bots where id = $1",
      [bot.id],
    );
    expect(row?.status).toBe("paused");
    expect(row?.kill_switch).toBe("armed");
    expect(captured.some((item) => item.url.includes("api.telegram.org/bot") && item.url.endsWith("/sendMessage"))).toBe(
      true,
    );
    expect(captured.every((item) => !item.url.includes("evil"))).toBe(true);

    const trip = await sql<{ event_type: string }>(
      "select event_type from audit_logs where user_id = $1 and event_type = 'AUTO_TRIP_FIRED'",
      [userId],
    );
    expect(trip.length).toBeGreaterThan(0);
    expect((await verifyAuditChain(userId)).valid).toBe(true);
  });

  it("fires channel alerts on stale heartbeat and kill-switch trip", async () => {
    let t = 2_000_000;
    setClock(() => t);
    const { cookie } = await signupAccount("stale-alert@example.com");
    const bot = await createBot(cookie, "stale-bot");
    await jsonReq(
      putAlerts,
      `http://local/api/bots/${bot.id}/alerts`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ discordWebhookUrl: DISCORD_URL }),
      },
      { botId: bot.id },
    );
    await jsonReq(
      putRules,
      `http://local/api/bots/${bot.id}/rules`,
      {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ heartbeatTimeoutSec: 30, autoTripOnStale: true }),
      },
      { botId: bot.id },
    );
    const hb = await jsonReqPlain(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${bot.token}` },
      body: JSON.stringify({ status: "ok" }),
    });
    expect(hb.body.status).toBe("green");
    captured.length = 0;
    t += 31;
    expect(await recompute(bot.id)).toBe("paused");
    expect(captured.some((item) => item.url === DISCORD_URL)).toBe(true);
    const row = await sqlOne<{ kill_switch: string; status: string }>(
      "select kill_switch, status from bots where id = $1",
      [bot.id],
    );
    expect(row?.kill_switch).toBe("armed");
    expect(row?.status).toBe("paused");
  });

  it("renders the v2.0 landing upgrades entry and the pure-black root background", async () => {
    const page = await readFile("src/app/page.tsx", "utf8");
    const releases = await readFile("src/components/ReleaseFeed.tsx", "utf8");
    const layout = await readFile("src/app/layout.tsx", "utf8");
    const css = await readFile("src/app/globals.css", "utf8");
    const dashboard = await readFile("src/components/DashboardApp.tsx", "utf8");
    const panel = await readFile("src/components/AlertRulesPanel.tsx", "utf8");
    expect(releases).toContain("v2.0");
    expect(releases).toContain("Instant Telegram & Discord Alert Channels + Custom Auto-Trip Rules Engine");
    expect(releases.indexOf("v2.0")).toBeLessThan(releases.indexOf("v1.9"));
    expect(page).toContain("Instant Telegram and Discord alerts");
    expect(layout).toContain("#040507");
    expect(css).toContain("background: #040507 !important");
    expect(dashboard).toContain("AlertRulesPanel");
    expect(panel).toContain("Save Rules");
    expect(panel).toContain("Save Alert Channels");
    expect(panel).toContain("Send Test Alert");
    const roadmap = await readFile("src/components/SurveillanceRoadmap.tsx", "utf8");
    expect(roadmap).toContain("Coming Soon");
  });
});
