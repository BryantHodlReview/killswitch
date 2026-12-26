import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createKillswitchClient,
  formatHeartbeatPayload,
  verifyWebhookSignature,
} from "../agent/killswitch_sdk";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as createBotRoute } from "../src/app/api/app/bots/route";
import { GET as statusRoute } from "../src/app/api/public/status/route";
import { POST as publicScan } from "../src/app/api/public/qes-scan/route";
import { POST as heartbeatRoute } from "../src/app/api/v1/heartbeat/route";
import { resetLocalDbForTests, sqlOne } from "../src/lib/db";
import { resetRateLimits } from "../src/lib/http";
import { setWalletSnapshotForTests, type WalletSnapshot } from "../src/lib/wallet";

process.env.KILLSWITCH_DB_MEMORY = "1";

const SOLANA = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const FORBIDDEN_PROMISES = [
  /\b100x\b/i,
  /\bROI\b/,
  /\bstaking\b/i,
  /\byield\b/i,
  /\bprofit\b/i,
  /guaranteed return/i,
  /to the moon/i,
];

function snapshot(): WalletSnapshot {
  return {
    chain: "solana",
    address: SOLANA,
    rpc: "test",
    balance: 1.2,
    unit: "SOL",
    total_outflow: 0,
    outgoing_count: 1,
    outflows: [],
    inflows: [],
    elapsed_ms: 1,
    extra: {},
  };
}

async function getStatus() {
  const res = await statusRoute(new Request("http://local/api/public/status"));
  return { res, body: await res.json() };
}

describe("v2.1 token hub, public status, and bot SDK", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setWalletSnapshotForTests(null);
  });

  afterEach(() => {
    resetRateLimits();
    setWalletSnapshotForTests(null);
  });

  it("returns live public status with real uptime and a working database check", async () => {
    const before = process.uptime();
    const { res, body } = await getStatus();
    expect(res.status).toBe(200);
    expect(body.version).toBe("2.1.0");
    expect(body.status).toBe("OPERATIONAL");
    expect(Date.parse(body.checkedAt)).not.toBeNaN();
    expect(body.uptimeSec).toBeGreaterThan(0);
    expect(body.uptimeSec).toBeGreaterThanOrEqual(before);
    expect(body.uptimeSec).toBeLessThanOrEqual(process.uptime() + 0.05);
    expect(body.subsystems).toEqual({
      database: "ok",
      qesScanner: "10 chains configured",
      threatGraph: "active",
      alertDispatcher: "Discord + Telegram + Signed Webhook",
      auditChain: "SHA-256 hash-chained",
      secretLeakGuard: "active",
    });
    expect(body.telemetry.chainsSupported).toBe(10);
    expect(body.telemetry.publicQesScansRecorded).toBe(0);
  });

  it("reports publicQesScansRecorded from the live QES feed store", async () => {
    setWalletSnapshotForTests(async () => snapshot());
    const scan = await publicScan(
      new Request("http://local/api/public/qes-scan", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.77" },
        body: JSON.stringify({ chain: "solana", address: SOLANA }),
      }),
    );
    expect(scan.status).toBe(200);
    const stats = await sqlOne<{ total_recorded: number }>(
      "select total_recorded from public_qes_feed_stats where id = 1",
    );
    const { body } = await getStatus();
    expect(Number(stats?.total_recorded)).toBe(1);
    expect(body.telemetry.publicQesScansRecorded).toBe(1);
    expect(body.telemetry.publicQesScansRecorded).toBe(Number(stats?.total_recorded));
  });

  it("renders /token with the undeployed CA warning and no financial promises", async () => {
    const page = await readFile("src/app/token/page.tsx", "utf8");
    const layout = await readFile("src/app/layout.tsx", "utf8");
    const css = await readFile("src/app/globals.css", "utf8");
    expect(page).toContain("STATUS: NOT YET DEPLOYED — TARGET WINDOW: JAN 2–3, 2027 (PT)");
    expect(page).toContain("contract address exists yet");
    expect(page).toContain("Anyone DMing or posting a CA before launch is a scam");
    expect(page).toContain("killswitch.apps.grok.bot/token");
    expect(page).toContain("@killswitch5bot");
    expect(page).toContain("$KSW (Solana)");
    expect(page).toContain("100% Fair Launch (no presale, no VC allocation, no team dump)");
    expect(page).toContain("Fixed supply (1,000,000,000)");
    expect(page).toContain("Mint Authority Revoked");
    expect(page).toContain("Freeze Authority Revoked");
    expect(page).toContain("LP Burned/Locked");
    expect(page).toContain("0% Transfer Tax");
    expect(page).toContain("Killswitch v2.1 live across 10 chains before launch");
    expect(page).toContain("community/ecosystem token");
    expect(page).toContain("not an investment contract");
    expect(page).toContain("not financial advice");
    expect(page).toContain("does not claim official");
    expect(page).toContain("partnerships with OpenAI, Palantir, Zcash, Worldcoin/World, or $SKYNET");
    for (const pattern of FORBIDDEN_PROMISES) {
      expect(page).not.toMatch(pattern);
    }
    expect(layout).toContain("#040507");
    expect(css).toContain("background: #040507 !important");
  });

  it("renders /status and /sdk pages with obsidian styling and navigation", async () => {
    const statusPage = await readFile("src/app/status/page.tsx", "utf8");
    const statusWall = await readFile("src/components/StatusWall.tsx", "utf8");
    const sdkPage = await readFile("src/app/sdk/page.tsx", "utf8");
    const templates = await readFile("src/components/SdkTemplates.tsx", "utf8");
    const chrome = await readFile("src/components/SiteChrome.tsx", "utf8");
    const layout = await readFile("src/app/layout.tsx", "utf8");
    expect(statusPage).toContain("StatusWall");
    expect(statusWall).toContain("/api/public/status");
    expect(statusWall).toContain("Refresh");
    expect(statusWall).toContain('href="/token"');
    expect(statusWall).toContain('href="/sdk"');
    expect(statusWall).toContain("Public QES Scanner");
    expect(sdkPage).toContain("SdkTemplates");
    expect(templates).toContain("Node / TypeScript Bot (3 lines)");
    expect(templates).toContain("Python Trading Bot (3 lines)");
    expect(templates).toContain("Solana / Base Bot + Kill-Switch Webhook Receiver");
    expect(templates).toContain("verifyWebhookSignature");
    expect(templates).toContain('label="Copy"');
    expect(chrome).toContain('href="/token"');
    expect(chrome).toContain('href="/status"');
    expect(chrome).toContain('href="/sdk"');
    expect(layout).toContain("#040507");
  });

  it("leads the live upgrades strip with v2.1 and keeps Coming Soon", async () => {
    const releases = await readFile("src/components/ReleaseFeed.tsx", "utf8");
    const page = await readFile("src/app/page.tsx", "utf8");
    const roadmap = await readFile("src/components/SurveillanceRoadmap.tsx", "utf8");
    expect(releases).toContain("v2.1");
    expect(releases).toContain(
      "Official /token Anti-Scam Hub, Public /status Wall & 3-Line Bot SDK (Node/TS + Python)",
    );
    expect(releases.indexOf("v2.1")).toBeLessThan(releases.indexOf("v2.0"));
    expect(releases.indexOf("v2.0")).toBeLessThan(releases.indexOf("v1.9"));
    expect(releases.indexOf("v1.9")).toBeLessThan(releases.indexOf("v1.8"));
    expect(releases.indexOf("v1.8")).toBeLessThan(releases.indexOf("v1.7"));
    expect(page).toContain("v2.1 · Live");
    expect(roadmap).toContain("Coming Soon");
  });

  it("formats a TypeScript SDK heartbeat payload and verifies HMAC-SHA256 signatures", async () => {
    const payload = formatHeartbeatPayload("sol-momentum", { status: "ok", message: "alive" });
    expect(payload).toMatchObject({
      status: "ok",
      message: "alive",
      bot_id: "sol-momentum",
    });

    const secret = "kill-switch-secret";
    const rawBody = '{"kind":"KILL_SWITCH","bot":"sol-momentum"}';
    const signature = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
    expect(verifyWebhookSignature(rawBody, signature, secret)).toBe(true);
    expect(verifyWebhookSignature(rawBody, signature, "wrong-secret")).toBe(false);
    expect(verifyWebhookSignature(rawBody, "sha256=deadbeef", secret)).toBe(false);

    const timestamp = "1710000000";
    const signed = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
    expect(verifyWebhookSignature(rawBody, signed, secret, timestamp)).toBe(true);
    expect(verifyWebhookSignature(rawBody, signed, secret, "1710000001")).toBe(false);

    const client = createKillswitchClient({
      baseUrl: "https://killswitch.apps.grok.bot",
      apiKey: "bot-token",
      botId: "sol-momentum",
    });
    expect(client.botId).toBe("sol-momentum");
    expect(typeof client.heartbeat).toBe("function");
    expect(typeof client.startHeartbeatLoop).toBe("function");
    expect(client.verifyWebhookSignature(rawBody, signature, secret)).toBe(true);
  });

  it("sends a TypeScript SDK heartbeat to the live heartbeat route", async () => {
    const signupRes = await signup(
      new Request("http://local/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "sdk-v21@example.com",
          password: "password1",
          acceptedRequirements: true,
        }),
      }),
    );
    expect(signupRes.status).toBe(201);
    const cookie = (signupRes.headers.get("set-cookie") || "").split(";")[0];
    const created = await createBotRoute(
      new Request("http://local/api/app/bots", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ name: "sdk-bot", timeout_s: 60 }),
      }),
    );
    expect(created.status).toBe(201);
    const bot = await sqlOne<{ id: string; token: string }>("select id, token from bots where name = $1", ["sdk-bot"]);
    expect(bot?.token).toBeTruthy();

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toContain("/api/v1/heartbeat");
      return heartbeatRoute(
        new Request("http://local/api/v1/heartbeat", {
          method: "POST",
          headers: init?.headers,
          body: init?.body,
        }),
      );
    }) as typeof fetch;

    try {
      const client = createKillswitchClient({
        baseUrl: "http://local",
        apiKey: String(bot?.token),
        botId: String(bot?.id),
      });
      const result = await client.heartbeat({ status: "ok", message: "sdk heartbeat" });
      expect(result).toBeTruthy();
      const row = await sqlOne<{ reported_message: string | null }>(
        "select reported_message from bots where id = $1",
        [bot?.id],
      );
      expect(row?.reported_message).toBe("sdk heartbeat");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
