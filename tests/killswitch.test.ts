import { readFile } from "node:fs/promises";
import { generateKeyPairSync, sign as signBytes } from "node:crypto";
import { createServer } from "node:http";
import { secp256k1 } from "@noble/curves/secp256k1.js";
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
import { DELETE as deleteWallet } from "../src/app/api/app/wallets/[id]/route";
import { POST as challengePayment } from "../src/app/api/app/billing/challenge/route";
import { POST as verifyPayment } from "../src/app/api/app/billing/verify/route";
import { authenticate, createUser } from "../src/lib/auth";
import { base58Encode } from "../src/lib/base58";
import {
  RECEIVING_ADDRESS,
  USDC_MINT,
  ZCASH_RECEIVING_ADDRESS,
  confirmPaymentChallenge,
  issuePaymentChallenge,
  setPaymentTxFetcher,
  verifyPaymentSender,
  verifyPaymentTx,
  type PaymentTx,
} from "../src/lib/billing";
import { zcashAddressFromPublicKey, zcashMessageHash } from "../src/lib/payment-proof";
import { setZcashTxFetcher, setZecPriceFetcher, type ZcashPaymentTx } from "../src/lib/zcash";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { getAccountPlan } from "../src/lib/plans";
import { buildKillSwitch, formatDiscord, formatTelegram, sign, signQes, verify, verifyQes } from "../src/lib/dispatcher";
import { evaluateQes } from "../src/lib/qes";
import {
  createBot,
  event,
  heartbeat,
  recompute,
  reportChecks,
  setClock,
} from "../src/lib/engine";
import { evaluateRule } from "../src/lib/rules";
import { clientKey, resetRateLimits } from "../src/lib/http";
import { assertSafeWebhookUrl, isPrivateIp } from "../src/lib/ssrf";
import { evaluateWallet, isBitcoinAddress, validateWallet } from "../src/lib/wallet";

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

  it("adds a keyed SHA3-512 QES signature beside HMAC-SHA256", () => {
    const body = '{"a":1}';
    const ts = String(Math.floor(Date.now() / 1000));
    const signature = signQes("secret", ts, body);
    expect(signature.startsWith("sha3-512=")).toBe(true);
    expect(verifyQes("secret", ts, body, signature)).toBe(true);
    expect(verifyQes("secret", ts, body + "x", signature)).toBe(false);
    const built = buildKillSwitch("secret", "bot", "test");
    expect(built.headers["X-Killswitch-Signature"]).toMatch(/^sha256=/);
    expect(built.headers["X-Killswitch-QES-Sig"]).toMatch(/^sha3-512=/);
    expect(verifyQes("secret", built.headers["X-Killswitch-Timestamp"], built.body, built.headers["X-Killswitch-QES-Sig"])).toBe(true);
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
    expect(validateWallet("ethereum", "0x" + "cd".repeat(20))).toBeNull();
    expect(validateWallet("arbitrum", "0x" + "ef".repeat(20))).toBeNull();
    expect(validateWallet("worldchain", "0x" + "12".repeat(20))).toBeNull();
    expect(validateWallet("bnb", "0x" + "34".repeat(20))).toBeNull();
    expect(validateWallet("polygon", "0x" + "56".repeat(20))).toBeNull();
    expect(validateWallet("optimism", "0x" + "78".repeat(20))).toBeNull();
    expect(validateWallet("avalanche", "0x" + "9a".repeat(20))).toBeNull();
    expect(validateWallet("bitcoin", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")).toBeNull();
    expect(validateWallet("bitcoin", "3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy")).toBeNull();
    expect(validateWallet("bitcoin", "bc1qgdjqv0av3q56jvd82tkdjpy7gdp9ut8tlqmgrpmv24sq90ecnvqqjwvw97")).toBeNull();
    expect(validateWallet("bitcoin", "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0")).toBeNull();
    expect(isBitcoinAddress("not-a-bitcoin-address")).toBe(false);
    expect(validateWallet("bitcoin", "0x" + "ab".repeat(20))).toBeTruthy();
    expect(validateWallet("ethereum", "not-an-address")).toBeTruthy();
    expect(validateWallet("fantom", "0x" + "ab".repeat(20))).toMatch(/avalanche, or bitcoin/);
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

  it("grades quantum exposure from chain, nonce, and hot-wallet cap", () => {
    const sol = evaluateQes(
      {
        chain: "solana",
        address: "x",
        rpc: "x",
        balance: 2,
        unit: "SOL",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
      },
      1,
    );
    expect(sol.exposure).toBe("PUBKEY EXPOSED (Ed25519)");
    expect(sol.grade).toBe("HIGH");
    const shielded = evaluateQes(
      {
        chain: "ethereum",
        address: "0xabc",
        rpc: "x",
        balance: 5,
        unit: "ETH",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { nonce: 0 },
      },
      1,
    );
    expect(shielded.exposure).toBe("HASH-SHIELDED (0 outgoing tx)");
    expect(shielded.grade).toBe("LOW");
    const exposed = evaluateQes(
      {
        chain: "base",
        address: "0xabc",
        rpc: "x",
        balance: 0.4,
        unit: "ETH",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { nonce: 3 },
      },
      1,
    );
    expect(exposed.exposure).toBe("PUBKEY EXPOSED (secp256k1)");
    expect(exposed.grade).toBe("ELEVATED");
    const worldShielded = evaluateQes(
      {
        chain: "worldchain",
        address: "0xabc",
        rpc: "x",
        balance: 0.2,
        unit: "ETH",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { nonce: 0 },
      },
      1,
    );
    expect(worldShielded.exposure).toBe("HASH-SHIELDED (0 outgoing tx)");
    expect(worldShielded.grade).toBe("LOW");
    const worldExposed = evaluateQes(
      {
        chain: "worldchain",
        address: "0xabc",
        rpc: "x",
        balance: 2,
        unit: "ETH",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { nonce: 4 },
      },
      1,
    );
    expect(worldExposed.exposure).toBe("PUBKEY EXPOSED (secp256k1)");
    expect(worldExposed.grade).toBe("HIGH");
    const bnbShielded = evaluateQes(
      {
        chain: "bnb",
        address: "0xabc",
        rpc: "x",
        balance: 0.2,
        unit: "BNB",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { nonce: 0 },
      },
      1,
    );
    expect(bnbShielded.exposure).toBe("HASH-SHIELDED (0 outgoing tx)");
    expect(bnbShielded.grade).toBe("LOW");
    const polygonExposed = evaluateQes(
      {
        chain: "polygon",
        address: "0xabc",
        rpc: "x",
        balance: 4,
        unit: "POL",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { nonce: 2 },
      },
      1,
    );
    expect(polygonExposed.exposure).toBe("PUBKEY EXPOSED (secp256k1)");
    expect(polygonExposed.grade).toBe("HIGH");
    const btcShielded = evaluateQes(
      {
        chain: "bitcoin",
        address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa",
        rpc: "x",
        balance: 50,
        unit: "BTC",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { spent_txo_count: 0, tx_count: 10 },
      },
      1,
    );
    expect(btcShielded.exposure).toBe("HASH-SHIELDED (0 spends)");
    expect(btcShielded.grade).toBe("LOW");
    const btcSpent = evaluateQes(
      {
        chain: "bitcoin",
        address: "bc1qgdjqv0av3q56jvd82tkdjpy7gdp9ut8tlqmgrpmv24sq90ecnvqqjwvw97",
        rpc: "x",
        balance: 0.4,
        unit: "BTC",
        total_outflow: 1,
        outgoing_count: 2,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { spent_txo_count: 2, tx_count: 4 },
      },
      1,
    );
    expect(btcSpent.exposure).toBe("PUBKEY EXPOSED (spent output)");
    expect(btcSpent.grade).toBe("ELEVATED");
    const btcTaproot = evaluateQes(
      {
        chain: "bitcoin",
        address: "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0",
        rpc: "x",
        balance: 2,
        unit: "BTC",
        total_outflow: 0,
        outgoing_count: 0,
        outflows: [],
        inflows: [],
        elapsed_ms: 1,
        extra: { spent_txo_count: 0, tx_count: 1 },
      },
      1,
    );
    expect(btcTaproot.exposure).toBe("PUBKEY EXPOSED (Taproot / P2TR)");
    expect(btcTaproot.grade).toBe("HIGH");
  });

  it("does not key rate limits on a forwarding header", () => {
    const spoofed = new Request("http://local/login", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } });
    const other = new Request("http://local/login", { headers: { "x-forwarded-for": "198.51.100.4" } });
    expect(clientKey(spoofed, "login:a@example.com")).toBe("login:a@example.com");
    expect(clientKey(other, "login:a@example.com")).toBe(clientKey(spoofed, "login:a@example.com"));
  });

  it("blocks private webhook targets", async () => {
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("::")).toBe(true);
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("::ffff:7f00:1")).toBe(true);
    expect(isPrivateIp("::ffff:a9fe:a9fe")).toBe(true);
    expect(isPrivateIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIp("2001:4860:4860::8888")).toBe(false);
    expect(isPrivateIp("64:ff9b::a9fe:a9fe")).toBe(true);
    const blocked = await assertSafeWebhookUrl("http://127.0.0.1/hook", { allowPrivate: false });
    expect(blocked.ok).toBe(false);
    const mapped = await assertSafeWebhookUrl("http://[::ffff:a9fe:a9fe]/hook", { allowPrivate: false });
    expect(mapped.ok).toBe(false);
    const mappedLoopback = await assertSafeWebhookUrl("http://[::ffff:7f00:1]/hook", { allowPrivate: false });
    expect(mappedLoopback.ok).toBe(false);
    const unspecified = await assertSafeWebhookUrl("http://[::]/hook", { allowPrivate: false });
    expect(unspecified.ok).toBe(false);
    const allowed = await assertSafeWebhookUrl("https://example.com/hook", { allowPrivate: false });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.addresses.length).toBeGreaterThan(0);
  });
});

describe("auth, bots, heartbeat, spam, rules", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setClock(null);
  });
  afterEach(() => setClock(null));

  it("isolates users and authenticates passwords", async () => {
    const a = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@example.com", password: "password1", acceptedRequirements: true }),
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
      body: JSON.stringify({ email: "b@example.com", password: "password1", acceptedRequirements: true }),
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
      body: JSON.stringify({ email: "hook@example.com", password: "password1", acceptedRequirements: true }),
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
    const user = await authenticate("hook@example.com", "password1");
    await sql("update users set plan = 'pro', plan_expires_at = $1 where id = $2", [
      Math.floor(Date.now() / 1000) + 86400,
      user!.id,
    ]);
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
      body: JSON.stringify({ email: "wallet@example.com", password: "password1", acceptedRequirements: true }),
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

const SIG_A = "5".repeat(88);
const SIG_B = "6".repeat(88);
const SIG_C = "7".repeat(88);
const ZEC_TX = "ab".repeat(32);

function solanaWallet() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ format: "der", type: "spki" });
  const raw = Buffer.from(spki.subarray(spki.length - 32));
  return {
    address: base58Encode(raw),
    sign(message: string) {
      return base58Encode(signBytes(null, Buffer.from(message, "utf8"), privateKey));
    },
  };
}

function zcashWallet() {
  const keys = secp256k1.keygen();
  const publicKey = secp256k1.getPublicKey(keys.secretKey, true);
  return {
    address: zcashAddressFromPublicKey(publicKey),
    sign(message: string) {
      const recovered = secp256k1.sign(zcashMessageHash(message), keys.secretKey, {
        prehash: false,
        format: "recovered",
      });
      const compact = Buffer.concat([Buffer.from([31 + recovered[0]]), Buffer.from(recovered.subarray(1))]);
      return compact.toString("base64");
    },
  };
}

const PAYER = solanaWallet();
const OTHER = PAYER.address;

function solTx(
  lamports: number,
  recipient = RECEIVING_ADDRESS,
  status = "finalized",
  sender = OTHER,
): PaymentTx {
  return {
    confirmationStatus: status,
    err: null,
    accountKeys: [sender, recipient],
    preBalances: [2_000_000_000, 0],
    postBalances: [2_000_000_000 - lamports - 5000, lamports],
    preTokenBalances: [],
    postTokenBalances: [],
  };
}

function usdcTx(rawAmount: string, owner = RECEIVING_ADDRESS, sender = OTHER): PaymentTx {
  return {
    confirmationStatus: "confirmed",
    err: null,
    accountKeys: [sender, owner],
    preBalances: [1_000_000_000, 1_000_000],
    postBalances: [999_000_000, 1_000_000],
    preTokenBalances: [
      {
        mint: USDC_MINT,
        owner: sender,
        uiTokenAmount: { amount: rawAmount, decimals: 6, uiAmount: Number(rawAmount) / 1_000_000 },
      },
    ],
    postTokenBalances: [
      {
        mint: USDC_MINT,
        owner: sender,
        uiTokenAmount: { amount: "0", decimals: 6, uiAmount: 0 },
      },
      {
        mint: USDC_MINT,
        owner,
        uiTokenAmount: { amount: rawAmount, decimals: 6, uiAmount: Number(rawAmount) / 1_000_000 },
      },
    ],
  };
}

describe("plan limits and solana billing", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setPaymentTxFetcher(null);
    setZcashTxFetcher(null);
    setZecPriceFetcher(null);
  });
  afterEach(() => {
    setPaymentTxFetcher(null);
    setZcashTxFetcher(null);
    setZecPriceFetcher(null);
  });

  it("enforces Free bot and wallet limits with an upgrade prompt", async () => {
    const signupRes = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "free-limit@example.com", password: "password1", acceptedRequirements: true }),
    });
    const cookie = cookieFrom(signupRes.res);
    const first = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "one" }),
    });
    expect(first.res.status).toBe(201);
    const second = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "two" }),
    });
    expect(second.res.status).toBe(400);
    expect(String(second.body.error)).toMatch(/Upgrade to Pro/);

    const wallet = await jsonReq(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "base", address: "0x" + "22".repeat(20), max_outflow: 1 }),
    });
    expect(wallet.res.status).toBe(201);
    const wallet2 = await jsonReq(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "base", address: "0x" + "33".repeat(20), max_outflow: 1 }),
    });
    expect(wallet2.res.status).toBe(409);
    expect(String(wallet2.body.error)).toMatch(/locked for 30 days/);

    const kill = await jsonReq(testKill, "http://local/api/app/kill-switch/test", {
      method: "POST",
      headers: { cookie },
    });
    expect(kill.res.status).toBe(403);
    expect(String(kill.body.error)).toMatch(/Pro and Max/);
  });

  it("keeps demo accounts on Free limits", async () => {
    const demo = await createUser("demo-plan@killswitch.local", "password1", true);
    const plan = await getAccountPlan(demo.id);
    expect(plan.id).toBe("free");
    expect(plan.signedKillSwitch).toBe(false);
    expect(plan.priorityAlerts).toBe(false);
    expect(plan.bots).toBe(1);
  });

  it("allows Pro up to 5 bots and Max beyond 5", async () => {
    const user = await createUser("tiers@example.com", "password1");
    const expires = Math.floor(Date.now() / 1000) + 86400;
    await sql("update users set plan = 'pro', plan_expires_at = $1 where id = $2", [expires, user.id]);
    for (let i = 0; i < 5; i += 1) {
      await createBot(user.id, { name: `pro-${i}` });
    }
    await expect(createBot(user.id, { name: "pro-5" })).rejects.toThrow(/Upgrade to Max/);

    await sql("update users set plan = 'max', plan_expires_at = $1 where id = $2", [expires, user.id]);
    const sixth = await createBot(user.id, { name: "max-5" });
    expect(sixth.bot.name).toBe("max-5");
    expect((await getAccountPlan(user.id)).unlimitedBots).toBe(true);
  });

  it("verifies Pro and Max payment amounts and rejects bad transactions", () => {
    expect(verifyPaymentTx(solTx(65_000_000)).ok).toBe(true);
    expect(verifyPaymentTx(solTx(65_000_000))).toMatchObject({ tier: "pro", asset: "SOL" });
    expect(verifyPaymentTx(solTx(130_000_000))).toMatchObject({ tier: "max", asset: "SOL" });
    expect(verifyPaymentTx(usdcTx("9990000"))).toMatchObject({ tier: "pro", asset: "USDC" });
    expect(verifyPaymentTx(usdcTx("19990000"))).toMatchObject({ tier: "max", asset: "USDC" });
    expect(verifyPaymentTx(solTx(10_000_000)).ok).toBe(false);
    expect(verifyPaymentTx(solTx(65_000_000, OTHER)).ok).toBe(false);
    expect(verifyPaymentTx(solTx(65_000_000, RECEIVING_ADDRESS, "processed")).ok).toBe(false);
    expect(verifyPaymentTx({ ...solTx(65_000_000), err: { InstructionError: [0, "Custom"] } }).ok).toBe(false);

    const solPayment = verifyPaymentTx(solTx(65_000_000));
    expect(solPayment.ok).toBe(true);
    if (solPayment.ok) {
      expect(verifyPaymentSender(solTx(65_000_000), solPayment, OTHER).ok).toBe(true);
      expect(verifyPaymentSender(solTx(65_000_000), solPayment, "2".repeat(32)).ok).toBe(false);
      expect(verifyPaymentSender(solTx(65_000_000), solPayment, RECEIVING_ADDRESS).ok).toBe(false);
    }
    const usdcPayment = verifyPaymentTx(usdcTx("9990000"));
    expect(usdcPayment.ok).toBe(true);
    if (usdcPayment.ok) {
      expect(verifyPaymentSender(usdcTx("9990000"), usdcPayment, OTHER).ok).toBe(true);
      expect(verifyPaymentSender(usdcTx("9990000"), usdcPayment, "2".repeat(32)).ok).toBe(false);
    }
  });

  it("activates a plan only after the paying wallet signs, and blocks replay", async () => {
    const user = await createUser("pay@example.com", "password1");
    const stranger = solanaWallet();
    setPaymentTxFetcher(async (signature) => {
      if (signature === SIG_A) return solTx(65_000_000);
      if (signature === SIG_B) return usdcTx("19990000");
      return null;
    });

    await expect(issuePaymentChallenge(user.id, "solana", SIG_A, "2".repeat(32), 1_700_000_000)).rejects.toThrow(
      /Solana wallet|did not send/,
    );
    const challenge = await issuePaymentChallenge(user.id, "solana", SIG_A, OTHER, 1_700_000_000);
    await expect(confirmPaymentChallenge(user.id, challenge.challenge_id, stranger.sign(challenge.message), 1_700_000_000)).rejects.toThrow(
      /does not match the paying wallet/,
    );
    const pro = await confirmPaymentChallenge(user.id, challenge.challenge_id, PAYER.sign(challenge.message), 1_700_000_000);
    expect(pro.tier).toBe("pro");
    expect(pro.expires_at).toBe(1_700_000_000 + 30 * 86400);
    expect((await getAccountPlan(user.id, 1_700_000_000)).id).toBe("pro");

    await expect(issuePaymentChallenge(user.id, "solana", SIG_A, OTHER, 1_700_000_100)).rejects.toThrow(/already been redeemed/);

    const other = await createUser("pay2@example.com", "password1");
    await expect(issuePaymentChallenge(other.id, "solana", SIG_A, OTHER, 1_700_000_100)).rejects.toThrow(/already been redeemed/);

    const maxChallenge = await issuePaymentChallenge(user.id, "solana", SIG_B, OTHER, 1_700_000_200);
    const maxed = await confirmPaymentChallenge(
      user.id,
      maxChallenge.challenge_id,
      PAYER.sign(maxChallenge.message),
      1_700_000_200,
    );
    expect(maxed.tier).toBe("max");
    expect((await getAccountPlan(user.id, 1_700_000_200)).id).toBe("max");

    const signupRes = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "pay-api@example.com", password: "password1", acceptedRequirements: true }),
    });
    const cookie = cookieFrom(signupRes.res);
    setPaymentTxFetcher(async () => usdcTx("9990000"));
    const unsigned = await jsonReq(verifyPayment, "http://local/api/app/billing/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ signature: SIG_C, sender: OTHER }),
    });
    expect(unsigned.res.status).toBe(400);
    const started = await jsonReq(challengePayment, "http://local/api/app/billing/challenge", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "solana", signature: SIG_C, sender: OTHER }),
    });
    expect(started.res.status).toBe(200);
    const verified = await jsonReq(verifyPayment, "http://local/api/app/billing/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        challenge_id: started.body.challenge_id,
        wallet_signature: PAYER.sign(String(started.body.message)),
      }),
    });
    expect(verified.res.status).toBe(200);
    expect(verified.body.plan).toBe("pro");
    const replay = await jsonReq(verifyPayment, "http://local/api/app/billing/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        challenge_id: started.body.challenge_id,
        wallet_signature: PAYER.sign(String(started.body.message)),
      }),
    });
    expect(replay.res.status).toBe(400);
  });

  it("activates Pro from a signed transparent Zcash payment", async () => {
    const user = await createUser("zec@example.com", "password1");
    const payer = zcashWallet();
    const tx: ZcashPaymentTx = {
      txid: ZEC_TX,
      confirmed: true,
      outputs: [{ address: ZCASH_RECEIVING_ADDRESS, zatoshis: 2_000_000n }],
      inputAddresses: [payer.address],
    };
    setZcashTxFetcher(async (txid) => (txid === ZEC_TX ? tx : null));
    setZecPriceFetcher(async () => 500);
    const challenge = await issuePaymentChallenge(user.id, "zcash", ZEC_TX, payer.address, 1_700_000_000);
    expect(challenge.tier).toBe("pro");
    expect(challenge.asset).toBe("ZEC");
    const redeemed = await confirmPaymentChallenge(user.id, challenge.challenge_id, payer.sign(challenge.message), 1_700_000_000);
    expect(redeemed.tier).toBe("pro");
    expect((await getAccountPlan(user.id, 1_700_000_000)).id).toBe("pro");
    await expect(issuePaymentChallenge(user.id, "zcash", ZEC_TX, payer.address, 1_700_000_100)).rejects.toThrow(
      /already been redeemed/,
    );
    setZcashTxFetcher(null);
    setZecPriceFetcher(null);
  });
});

describe("v1.5 trial, anti-sharing, and requirements", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setClock(null);
  });
  afterEach(() => setClock(null));

  async function signupAccount(email: string) {
    const signupRes = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "password1", acceptedRequirements: true }),
    });
    expect(signupRes.res.status).toBe(201);
    return cookieFrom(signupRes.res);
  }

  it("rejects signup unless Requirements & Restrictions are accepted", async () => {
    const denied = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "needs-terms@example.com", password: "password1" }),
    });
    expect(denied.res.status).toBe(400);
    expect(String(denied.body.error)).toMatch(/Requirements & Restrictions/);
  });

  it("starts a 30-day trial and pauses monitoring after expiry", async () => {
    const cookie = await signupAccount("trial-expire@example.com");
    const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "trial-bot" }),
    });
    expect(created.res.status).toBe(201);
    const dash = await jsonReq(dashboard, "http://local/api/app/dashboard", { headers: { cookie } });
    expect(String(dash.body.limits.trial_badge)).toMatch(/^TRIAL · \d+ DAYS? LEFT$/);
    expect(dash.body.limits.trial_expired).toBe(false);

    const user = await authenticate("trial-expire@example.com", "password1");
    const row = await sql<{ trial_started_at: number; trial_expires_at: number }>(
      "select trial_started_at, trial_expires_at from users where id = $1",
      [user!.id],
    );
    expect(Number(row[0].trial_expires_at) - Number(row[0].trial_started_at)).toBe(30 * 24 * 60 * 60);

    await sql("update users set trial_expires_at = $1 where id = $2", [Math.floor(Date.now() / 1000) - 10, user!.id]);
    const expiredDash = await jsonReq(dashboard, "http://local/api/app/dashboard", { headers: { cookie } });
    expect(expiredDash.body.limits.trial_badge).toBe("TRIAL EXPIRED");
    expect(expiredDash.body.limits.trial_expired).toBe(true);
    expect(expiredDash.body.bots[0].status).toBe("paused");

    const hb = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${created.body.token}` },
      body: JSON.stringify({ status: "ok", instance_id: "one", install_id: "install", hostname: "host-a" }),
    });
    expect(hb.res.status).toBe(402);
    expect(hb.body.status).toBe("TRIAL_EXPIRED");
  });

  it("blocks a second trial for the same email or wallet", async () => {
    const cookie = await signupAccount("ledger@example.com");
    const added = await jsonReq(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "base", address: "0x" + "ab".repeat(20), max_outflow: 1 }),
    });
    expect(added.res.status).toBe(201);

    const again = await jsonReq(signup, "http://local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ledger@example.com", password: "password1", acceptedRequirements: true }),
    });
    expect(again.res.status).toBe(400);
    expect(String(again.body.error)).toContain("TRIAL_ALREADY_USED");

    const other = await signupAccount("ledger-two@example.com");
    const reused = await jsonReq(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: other },
      body: JSON.stringify({ chain: "base", address: "0x" + "AB".repeat(20), max_outflow: 1 }),
    });
    expect(reused.res.status).toBe(400);
    expect(String(reused.body.error)).toContain("TRIAL_ALREADY_USED");
  });

  it("locks the trial wallet and rejects multi-host or multi-instance heartbeats", async () => {
    const cookie = await signupAccount("share@example.com");
    const added = await jsonReq(addWallet, "http://local/api/app/wallets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "solana", address: "11111111111111111111111111111111", max_outflow: 1 }),
    });
    expect(added.res.status).toBe(201);
    const removed = await jsonReq(
      (req) => deleteWallet(req, { params: Promise.resolve({ id: String(added.body.id) }) }),
      "http://local/api/app/wallets/" + added.body.id,
      { method: "DELETE", headers: { cookie } },
    );
    expect(removed.res.status).toBe(409);
    expect(String(removed.body.error)).toMatch(/locked for 30 days/);

    const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "share-bot" }),
    });
    const token = String(created.body.token);
    const first = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
        "x-forwarded-for": "203.0.113.10",
      },
      body: JSON.stringify({
        status: "ok",
        instance_id: "instance-a",
        install_id: "install-a",
        hostname: "host-a",
        machine_fingerprint: "machine-a",
      }),
    });
    expect(first.res.status).toBe(200);

    const otherHost = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
        "x-forwarded-for": "198.51.100.20",
      },
      body: JSON.stringify({
        status: "ok",
        instance_id: "instance-b",
        install_id: "install-b",
        hostname: "host-b",
        machine_fingerprint: "machine-b",
      }),
    });
    expect(otherHost.res.status).toBe(409);
    expect(otherHost.body.status).toBe("SHARED_KEY_CONFLICT");

    const dash = await jsonReq(dashboard, "http://local/api/app/dashboard", { headers: { cookie } });
    expect(dash.body.bots[0].status).toBe("paused");
    expect(dash.body.recent_alerts.some((alert: { kind: string }) => alert.kind === "SHARED_KEY_CONFLICT")).toBe(true);
  });

  it("flags a second instance on the same trial slot inside five minutes", async () => {
    const cookie = await signupAccount("instance@example.com");
    const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "instance-bot" }),
    });
    const token = String(created.body.token);
    const headers = {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      "x-forwarded-for": "203.0.113.44",
    };
    const first = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        status: "ok",
        instance_id: "instance-a",
        install_id: "install-a",
        hostname: "host-a",
        machine_fingerprint: "machine-a",
      }),
    });
    expect(first.res.status).toBe(200);
    const second = await jsonReq(heartbeatRoute, "http://local/api/v1/heartbeat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        status: "ok",
        instance_id: "instance-b",
        install_id: "install-a",
        hostname: "host-a",
        machine_fingerprint: "machine-a",
      }),
    });
    expect(second.res.status).toBe(409);
    expect(second.body.status).toBe("SHARED_KEY_CONFLICT");
  });

  it("renders the requirements page and required disclosures", async () => {
    const source = await readFile(new URL("../src/app/requirements/page.tsx", import.meta.url), "utf8");
    expect(source).toContain('title: "Requirements & Restrictions · Killswitch"');
    expect(source).toContain("export default function RequirementsPage");
    for (const heading of [
      "30-Day Free Trial Terms",
      "Anti-Sharing & Single-Bot Restrictions",
      "Read-Only & Zero-Key Security Requirements",
      "Supported Chains & Billing Requirements",
      "Independent Service & Disclaimers",
    ]) {
      expect(source).toContain(heading);
    }
    expect(source).toContain("World Chain");
    expect(source).toContain("non-refundable");
  });
});
