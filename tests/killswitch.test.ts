import { createServer } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as login } from "../src/app/api/auth/login/route";
import { POST as createBotRoute } from "../src/app/api/app/bots/route";
import { GET as dashboard } from "../src/app/api/app/dashboard/route";
import { POST as heartbeatRoute } from "../src/app/api/v1/heartbeat/route";
import { POST as eventsRoute } from "../src/app/api/v1/events/route";
import { POST as checksRoute } from "../src/app/api/v1/checks/route";
import { PUT as saveSettings } from "../src/app/api/app/settings/route";
import { POST as testAlert } from "../src/app/api/app/alerts/test/route";
import { POST as testKill } from "../src/app/api/app/kill-switch/test/route";
import { POST as addWallet } from "../src/app/api/app/wallets/route";
import { authenticate, createUser } from "../src/lib/auth";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { formatDiscord, formatTelegram, sign, verify } from "../src/lib/dispatcher";
import {
  createBot,
  event,
  heartbeat,
  recompute,
  reportChecks,
  setClock,
} from "../src/lib/engine";
import { evaluateRule } from "../src/lib/rules";
import { assertSafeWebhookUrl, isPrivateIp } from "../src/lib/ssrf";
import { evaluateWallet, validateWallet } from "../src/lib/wallet";

process.env.KILLSWITCH_DB_MEMORY = "1";
process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "1";

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie") || "";
  return raw.split(";")[0];
}

async function jsonReq(handler: (req: Request) => Promise<Response>, url: string, init: RequestInit = {}) {
  const req = new Request(url, init);
  const res = await handler(req);
  const body = await res.json();
  return { res, body };
}

describe("rules", () => {
  it.each([
    [{ rule: "floor", observed: 60000, op: ">=", threshold: 50000 }, true],
    [{ rule: "floor", observed: 42000, op: ">=", threshold: 50000 }, false],
    [{ rule: "floor_str", observed: "$60,000", op: ">=", threshold: 50000 }, true],
    [{ rule: "eq", observed: "disabled", expect: "disabled" }, true],
    [{ rule: "probe", passed: true }, true],
    [{ rule: "probe", passed: false }, false],
    [{ rule: "bad_op", observed: 1, op: "~~", threshold: 2 }, false],
  ])("evaluates %j", (chk, expected) => {
    expect(evaluateRule(chk).passed).toBe(expected);
  });
});

describe("hmac", () => {
  it("signs and rejects tampering", () => {
    const body = '{"a":1}';
    const ts = String(Math.floor(Date.now() / 1000));
    const signature = sign("secret", ts, body);
    expect(verify("secret", ts, body, signature)).toBe(true);
    expect(verify("secret", ts, body + "x", signature)).toBe(false);
    expect(verify("other", ts, body, signature)).toBe(false);
  });

  it("formats telegram and discord payloads", () => {
    const alert = { id: "1", bot: "b", kind: "CRITICAL", severity: "critical", message: "boom", ts: 1 };
    expect(formatTelegram(alert, "123").chat_id).toBe("123");
    expect(String(formatDiscord(alert).content)).toContain("boom");
  });
});

describe("wallet + ssrf helpers", () => {
  it("validates addresses and outflow rules", () => {
    expect(validateWallet("solana", "not-an-address")).toBeTruthy();
    expect(validateWallet("base", "0x" + "ab".repeat(20))).toBeNull();
    const snap = {
      chain: "solana" as const,
      address: "x",
      rpc: "x",
      balance: 2,
      unit: "SOL" as const,
      total_outflow: 0.2,
      outgoing_count: 1,
      outflows: [],
      inflows: [],
      elapsed_ms: 1,
    };
    expect(evaluateWallet(snap, { maxOutflow: 1 })[0].passed).toBe(true);
    snap.total_outflow = 1.5;
    expect(evaluateWallet(snap, { maxOutflow: 1, expectIdle: true, minBalance: 3 }).map((c) => c.passed)).toEqual([
      false, false, false,
    ]);
  });

  it("blocks private webhook targets", async () => {
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    const blocked = await assertSafeWebhookUrl("http://127.0.0.1/hook", { allowPrivate: false });
    expect(blocked.ok).toBe(false);
    const allowed = await assertSafeWebhookUrl("https://example.com/hook", { allowPrivate: false });
    expect(allowed.ok).toBe(true);
  });
});

describe("auth, bots, heartbeat, spam, rules", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    setClock(null);
  });
  afterEach(() => setClock(null));

  it("isolates users and authenticates passwords", async () => {
    const a = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@example.com", password: "password1" }),
    });
    expect(a.res.status).toBe(201);
    const cookieA = cookieFrom(a.res);
    const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookieA },
      body: JSON.stringify({ name: "alpha", timeout_s: 60 }),
    });
    expect(created.res.status).toBe(201);
    expect(created.body.token).toMatch(/^ks_/);

    const b = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "b@example.com", password: "password1" }),
    });
    const cookieB = cookieFrom(b.res);
    const dashB = await jsonReq(dashboard, "http://local/api/app/dashboard", {
      headers: { cookie: cookieB },
    });
    expect(dashB.body.bots).toEqual([]);

    const bad = await jsonReq(login, "http://local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@example.com", password: "wrong-password" }),
    });
    expect(bad.res.status).toBe(401);
    expect(await authenticate("a@example.com", "password1")).toBeTruthy();
  });

  it("marks stale bots down and recovers on heartbeat", async () => {
    let t = 1_000_000;
    setClock(() => t);
    const user = await createUser("stale@example.com", "password1");
    const { bot, token } = await createBot(user.id, { name: "stale-bot", timeout_s: 60 });
    const hb = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ status: "ok" }),
    });
    expect(hb.body.status).toBe("green");
    t += 61;
    expect(await recompute(bot.id)).toBe("down");
    const recovered = await heartbeat({ ...bot, last_heartbeat: t }, { status: "ok" });
    expect(recovered.status).toBe("green");
  });

  it("detects duplicate event spam", async () => {
    const user = await createUser("spam@example.com", "password1");
    const { token } = await createBot(user.id, { name: "spam-bot", spam_threshold: 3, spam_window_s: 600 });
    await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ status: "ok" }),
    });
    const send = () =>
      jsonReq(eventsRoute, "http://local/api/v1/events", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ message: "same alert" }),
      });
    expect((await send()).body.spam).toBe(false);
    expect((await send()).body.spam).toBe(false);
    const third = await send();
    expect(third.body.spam).toBe(true);
    expect(third.body.status).toBe("warning");
  });

  it("arms kill-switch on critical rule failure", async () => {
    const user = await createUser("rule@example.com", "password1");
    const { bot, token } = await createBot(user.id, { name: "rule-bot" });
    await heartbeat(bot, { status: "ok" });
    const res = await jsonReq(checksRoute, "http://local/api/v1/checks", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        checks: [{ rule: "mcap_floor", observed: 20000, op: ">=", threshold: 50000, severity: "critical" }],
      }),
    });
    expect(res.body.failed).toBe(1);
    const rows = await sql<{ kill_switch: string }>("select kill_switch from bots where id = $1", [bot.id]);
    expect(rows[0].kill_switch).toBe("armed");
  });

  it("rejects heartbeat without a token", async () => {
    const res = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "ok" }),
    });
    expect(res.res.status).toBe(401);
  });

  it("delivers test alerts and signed kill-switch webhooks", async () => {
    const received: Array<{ path: string; headers: Record<string, string | string[] | undefined>; body: string }> = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c as Buffer));
      req.on("end", () => {
        received.push({ path: req.url || "", headers: req.headers, body: Buffer.concat(chunks).toString() });
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const signupRes = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "hook@example.com", password: "password1" }),
    });
    const cookie = cookieFrom(signupRes.res);
    const settings = await jsonReq(saveSettings, "http://local/api/app/settings", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        alert_webhook_url: `http://127.0.0.1:${port}/alert`,
        alert_format: "generic",
        kill_switch_url: `http://127.0.0.1:${port}/kill`,
      }),
    });
    expect(settings.res.status).toBe(200);
    const alert = await jsonReq(testAlert, "http://local/api/app/alerts/test", {
      method: "POST",
      headers: { cookie },
    });
    expect(alert.body.ok).toBe(true);
    const kill = await jsonReq(testKill, "http://local/api/app/kill-switch/test", {
      method: "POST",
      headers: { cookie },
    });
    expect(kill.body.ok).toBe(true);
    const killRec = received.find((r) => r.path === "/kill");
    expect(killRec).toBeTruthy();
    const ts = String(killRec!.headers["x-killswitch-timestamp"]);
    const sig = String(killRec!.headers["x-killswitch-signature"]);
    const dash = await jsonReq(dashboard, "http://local/api/app/dashboard", { headers: { cookie } });
    expect(verify(dash.body.settings.kill_switch_secret, ts, killRec!.body, sig)).toBe(true);
    server.close();
  });

  it("stores wallet rows for the signed-in user only", async () => {
    const signupRes = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "wallet@example.com", password: "password1" }),
    });
    const cookie = cookieFrom(signupRes.res);
    const added = await jsonReq(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        chain: "base",
        address: "0x" + "11".repeat(20),
        max_outflow: 0.05,
      }),
    });
    expect(added.res.status).toBe(201);
    const dash = await jsonReq(dashboard, "http://local/api/app/dashboard", { headers: { cookie } });
    expect(dash.body.wallets).toHaveLength(1);
  });
});
