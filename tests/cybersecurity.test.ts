import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as login } from "../src/app/api/auth/login/route";
import { POST as createBotRoute } from "../src/app/api/app/bots/route";
import { PUT as saveSettings } from "../src/app/api/app/settings/route";
import { POST as heartbeatRoute } from "../src/app/api/v1/heartbeat/route";
import { POST as addWallet } from "../src/app/api/app/wallets/route";
import { POST as checkWallet } from "../src/app/api/app/wallets/[id]/check/route";
import { GET as billingGet } from "../src/app/api/app/billing/route";
import { GET as listAuditRoute } from "../src/app/api/audit/route";
import { GET as verifyAuditRoute } from "../src/app/api/audit/verify/route";
import { appendAudit, verifyAuditChain } from "../src/lib/audit";
import { createUser } from "../src/lib/auth";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { detectDrainVelocity } from "../src/lib/drain";
import { resetRateLimits } from "../src/lib/http";
import { scanForSecrets } from "../src/lib/security-scanner";
import { guardWebhookUrl } from "../src/lib/ssrf-guard";
import { setWalletSnapshotForTests, type WalletSnapshot } from "../src/lib/wallet";

process.env.KILLSWITCH_DB_MEMORY = "1";
process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "1";

const OPENAI_KEY = ["sk", "a".repeat(24)].join("-");
const AWS_KEY = ["AK", "IA", "TEST", "KEY0", "0000", "0001"].join("");
const GITHUB_TOKEN = ["ghp", "b".repeat(24)].join("_");
const EVM_KEY = `0x${"ab".repeat(32)}`;
const MNEMONIC =
  "abandon ability able about above absent absorb abstract absurd abuse access accident";
const SOLANA_KEYPAIR = Array.from({ length: 64 }, (_, index) => index);

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie") || "";
  return raw.split(";")[0];
}

async function jsonReq(
  handler: (req: Request) => Promise<Response>,
  url: string,
  init: RequestInit = {},
) {
  const req = new Request(url, init);
  const res = await handler(req);
  const body = await res.json();
  return { res, body };
}

async function signupAccount(email: string) {
  const signupRes = await jsonReq(signup, "http://local/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "password1", acceptedRequirements: true }),
  });
  expect(signupRes.res.status).toBe(201);
  return cookieFrom(signupRes.res);
}

async function dumpStoredText(): Promise<string> {
  const tables = ["bots", "heartbeats", "events", "alerts", "audit_logs", "user_settings", "rule_results"];
  const chunks: string[] = [];
  for (const table of tables) {
    chunks.push(JSON.stringify(await sql(`select * from ${table}`)));
  }
  return chunks.join("\n");
}

function snapshot(balance: number, nonce = 0): WalletSnapshot {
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
    extra: { nonce },
  };
}

describe("v1.6 cybersecurity suite", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setWalletSnapshotForTests(null);
    delete process.env.KILLSWITCH_AUTH_RATE_LIMIT;
    delete process.env.KILLSWITCH_HEARTBEAT_RATE_LIMIT;
    process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "1";
  });

  afterEach(() => {
    resetRateLimits();
    setWalletSnapshotForTests(null);
    delete process.env.KILLSWITCH_AUTH_RATE_LIMIT;
    delete process.env.KILLSWITCH_HEARTBEAT_RATE_LIMIT;
    process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "1";
  });

  it("detects leaked credential categories without treating tx hashes as private keys", () => {
    expect(scanForSecrets({ message: OPENAI_KEY })?.category).toBe("openai_or_anthropic_key");
    expect(scanForSecrets({ name: AWS_KEY })?.category).toBe("aws_access_key");
    expect(scanForSecrets({ label: GITHUB_TOKEN })?.category).toBe("github_token");
    expect(scanForSecrets({ message: EVM_KEY })?.category).toBe("evm_private_key");
    expect(scanForSecrets({ tx_hash: EVM_KEY })).toBeNull();
    expect(scanForSecrets({ keypair: SOLANA_KEYPAIR })?.category).toBe("solana_keypair");
    expect(scanForSecrets({ note: MNEMONIC })?.category).toBe("mnemonic_phrase");
  });

  it("rejects SECRET_LEAK_BLOCKED payloads and never stores or echoes the secret", async () => {
    const cookie = await signupAccount("leak@example.com");
    const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "leak-bot", timeout_s: 60 }),
    });
    expect(created.res.status).toBe(201);
    const token = String(created.body.token);

    const named = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: AWS_KEY, timeout_s: 60 }),
    });
    expect(named.res.status).toBe(400);
    expect(named.body.code).toBe("SECRET_LEAK_BLOCKED");
    expect(named.body.category).toBe("aws_access_key");
    expect(JSON.stringify(named.body)).not.toContain(AWS_KEY);

    const heartbeat = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ status: "ok", message: OPENAI_KEY }),
    });
    expect(heartbeat.res.status).toBe(400);
    expect(heartbeat.body.code).toBe("SECRET_LEAK_BLOCKED");
    expect(heartbeat.body.category).toBe("openai_or_anthropic_key");
    expect(JSON.stringify(heartbeat.body)).not.toContain(OPENAI_KEY);

    const settings = await jsonReq(saveSettings, "http://local/api/app/settings", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ alert_webhook_url: `https://example.com/hook?token=${GITHUB_TOKEN}` }),
    });
    expect(settings.res.status).toBe(400);
    expect(settings.body.code).toBe("SECRET_LEAK_BLOCKED");
    expect(JSON.stringify(settings.body)).not.toContain(GITHUB_TOKEN);

    const stored = await dumpStoredText();
    expect(stored).not.toContain(OPENAI_KEY);
    expect(stored).not.toContain(AWS_KEY);
    expect(stored).not.toContain(GITHUB_TOKEN);
    expect(stored).toContain("SECRET_LEAK_BLOCKED");
    const heartbeats = await sql("select * from heartbeats");
    expect(heartbeats).toHaveLength(0);
  });

  it("verifies a valid hash chain and fails after a mutated row", async () => {
    const user = await createUser("audit@example.com", "password1");
    await appendAudit(user.id, "SSRF_BLOCKED", "SSRF_BLOCKED alert webhook rejected");
    await appendAudit(user.id, "AUTH_RATE_LIMITED", "AUTH_RATE_LIMITED login ip=0.0.0.0");
    const valid = await verifyAuditChain(user.id);
    expect(valid.valid).toBe(true);
    expect(valid.checkedCount).toBe(2);
    expect(valid.headHash).toMatch(/^[a-f0-9]{64}$/);

    await sql("update audit_logs set redacted_summary = $1 where user_id = $2 and seq = 2", [
      "tampered summary",
      user.id,
    ]);
    const broken = await verifyAuditChain(user.id);
    expect(broken.valid).toBe(false);
    expect(broken.checkedCount).toBeGreaterThan(0);
  });

  it("exposes audit list and verify routes for the signed-in user", async () => {
    const cookie = await signupAccount("audit-api@example.com");
    const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "audit-bot", timeout_s: 60 }),
    });
    const blocked = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${created.body.token}`,
      },
      body: JSON.stringify({ status: "ok", message: EVM_KEY }),
    });
    expect(blocked.res.status).toBe(400);

    const listed = await jsonReq(listAuditRoute, "http://local/api/audit", { headers: { cookie } });
    expect(listed.res.status).toBe(200);
    expect(listed.body.events[0].event_type).toBe("SECRET_LEAK_BLOCKED");
    expect(JSON.stringify(listed.body)).not.toContain(EVM_KEY);

    const verified = await jsonReq(verifyAuditRoute, "http://local/api/audit/verify", {
      headers: { cookie },
    });
    expect(verified.res.status).toBe(200);
    expect(verified.body.valid).toBe(true);
    expect(verified.body.checkedCount).toBeGreaterThan(0);
    expect(verified.body.headHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("blocks private, loopback, metadata, and non-https webhook URLs", async () => {
    const blocked = [
      "http://example.com/hook",
      "https://localhost/hook",
      "https://127.0.0.1/hook",
      "https://10.0.0.8/hook",
      "https://192.168.1.20/hook",
      "https://172.16.0.4/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/hook",
      "https://[fc00::1]/hook",
      "https://[fe80::1]/hook",
    ];
    for (const url of blocked) {
      const check = await guardWebhookUrl(url, { allowPrivate: false });
      expect(check.ok, url).toBe(false);
    }
    const allowed = await guardWebhookUrl("https://example.com/hook", { allowPrivate: false });
    expect(allowed.ok).toBe(true);

    const cookie = await signupAccount("ssrf@example.com");
    const previous = process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS;
    process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "0";
    try {
      const saved = await jsonReq(saveSettings, "http://local/api/app/settings", {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ alert_webhook_url: "https://169.254.169.254/latest/meta-data" }),
      });
      expect(saved.res.status).toBe(400);
      expect(saved.body.code).toBe("SSRF_BLOCKED");
      const audit = await sql<{ event_type: string }>(
        "select event_type from audit_logs where event_type = 'SSRF_BLOCKED'",
      );
      expect(audit.length).toBeGreaterThan(0);
    } finally {
      process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = previous;
    }
  });

  it("returns 429 with Retry-After when auth or heartbeat limits are exceeded", async () => {
    process.env.KILLSWITCH_AUTH_RATE_LIMIT = "2";
    process.env.KILLSWITCH_HEARTBEAT_RATE_LIMIT = "2";
    resetRateLimits();

    const first = await jsonReq(login, "http://local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com", password: "password1" }),
    });
    const second = await jsonReq(login, "http://local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com", password: "password1" }),
    });
    const third = await jsonReq(login, "http://local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com", password: "password1" }),
    });
    expect(first.res.status).toBe(401);
    expect(second.res.status).toBe(401);
    expect(third.res.status).toBe(429);
    expect(third.res.headers.get("Retry-After")).toBe("60");
    expect(third.body.code).toBe("AUTH_RATE_LIMITED");

    const cookie = await signupAccount("limit@example.com");
    const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "limit-bot", timeout_s: 60 }),
    });
    const beat = () =>
      jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${created.body.token}`,
        },
        body: JSON.stringify({ status: "ok" }),
      });
    expect((await beat()).res.status).toBe(200);
    expect((await beat()).res.status).toBe(200);
    const limitedBeat = await beat();
    expect(limitedBeat.res.status).toBe(429);
    expect(limitedBeat.res.headers.get("Retry-After")).toBe("60");

    resetRateLimits();
    process.env.KILLSWITCH_AUTH_RATE_LIMIT = "1";
    const billingOk = await jsonReq(billingGet, "http://local/api/app/billing", { headers: { cookie } });
    expect(billingOk.res.status).toBe(200);
    const billingLimited = await jsonReq(billingGet, "http://local/api/app/billing", {
      headers: { cookie },
    });
    expect(billingLimited.res.status).toBe(429);
    expect(billingLimited.res.headers.get("Retry-After")).toBe("60");
  });

  it("flags a drain velocity spike when native balance drops at least 35%", async () => {
    expect(detectDrainVelocity(2, 1.2).spiked).toBe(true);
    expect(detectDrainVelocity(2, 1.4).spiked).toBe(false);
    expect(detectDrainVelocity(0.005, 0).spiked).toBe(false);

    const cookie = await signupAccount("drain@example.com");
    const added = await jsonReq(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        chain: "base",
        address: "0x" + "11".repeat(20),
        max_outflow: 10,
        qes_hot_cap: 10,
      }),
    });
    expect(added.res.status).toBe(201);

    setWalletSnapshotForTests(async () => snapshot(2));
    const first = await checkWallet(
      new Request(`http://local/api/app/wallets/${added.body.id}/check`, {
        method: "POST",
        headers: { cookie },
      }),
      { params: Promise.resolve({ id: String(added.body.id) }) },
    );
    const firstBody = await first.json();
    expect(first.status).toBe(200);
    expect(firstBody.velocity.status).toBe("PENDING");

    setWalletSnapshotForTests(async () => snapshot(1));
    const second = await checkWallet(
      new Request(`http://local/api/app/wallets/${added.body.id}/check`, {
        method: "POST",
        headers: { cookie },
      }),
      { params: Promise.resolve({ id: String(added.body.id) }) },
    );
    const secondBody = await second.json();
    expect(second.status).toBe(200);
    expect(secondBody.velocity.status).toBe("DRAIN_VELOCITY_SPIKE");
    expect(secondBody.velocity.spiked).toBe(true);

    const audit = await sql<{ event_type: string; redacted_summary: string }>(
      "select event_type, redacted_summary from audit_logs where event_type = 'DRAIN_VELOCITY_SPIKE'",
    );
    expect(audit).toHaveLength(1);
    const alerts = await sql<{ kind: string }>(
      "select kind from alerts where kind = 'DRAIN_VELOCITY_SPIKE'",
    );
    expect(alerts.length).toBeGreaterThan(0);
  });

  it("declares the required security response headers", async () => {
    const config = await readFile("next.config.mjs", "utf8");
    expect(config).toContain('key: "X-Frame-Options", value: "DENY"');
    expect(config).toContain('key: "X-Content-Type-Options", value: "nosniff"');
    expect(config).toContain('key: "Referrer-Policy", value: "strict-origin-when-cross-origin"');
    expect(config).toContain('key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()"');
    expect(config).toContain('key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains"');
    expect(config).toContain("Content-Security-Policy");
    expect(config).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(config).toContain("media-src 'self' blob:");
  });
});
