import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as createBotRoute } from "../src/app/api/app/bots/route";
import { PUT as saveSettings } from "../src/app/api/app/settings/route";
import { POST as addWallet } from "../src/app/api/app/wallets/route";
import { GET as getThreatGraphRoute } from "../src/app/api/threat-graph/route";
import { POST as scanThreatGraphRoute } from "../src/app/api/threat-graph/scan/route";
import { POST as flagCounterpartyRoute } from "../src/app/api/threat-graph/flag-counterparty/route";
import { POST as tripLinkedRoute } from "../src/app/api/threat-graph/trip-linked/route";
import { verifyAuditChain } from "../src/lib/audit";
import { resetLocalDbForTests, sql, sqlOne } from "../src/lib/db";
import { resetRateLimits } from "../src/lib/http";
import { correlateThreatGraph } from "../src/lib/threat-graph";
import { setCounterpartyFetchForTests } from "../src/lib/threat-graph-rpc";

process.env.KILLSWITCH_DB_MEMORY = "1";
process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "1";

const WALLET_A = "0x" + "11".repeat(20);
const WALLET_B = "0x" + "22".repeat(20);
const SHARED = "0x" + "33".repeat(20);
const LONER = "0x" + "44".repeat(20);
const MNEMONIC =
  "abandon ability able about above absent absorb abstract absurd abuse access accident";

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
  const cookie = cookieFrom(signupRes.res);
  const user = await sqlOne<{ id: string }>("select id from users where email = $1", [email]);
  await sql("update users set plan = 'max', plan_expires_at = $1 where id = $2", [Date.now() / 1000 + 86400, user?.id]);
  return { cookie, userId: String(user?.id) };
}

async function createBot(cookie: string, name: string) {
  const created = await jsonReq(createBotRoute, "http://local/api/app/bots", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name, timeout_s: 60 }),
  });
  expect(created.res.status).toBe(201);
  const bot = await sqlOne<{ id: string }>("select id from bots where name = $1", [name]);
  return String(bot?.id);
}

async function addWatchedWallet(cookie: string, address: string, botId: string) {
  const added = await jsonReq(addWallet, "http://local/api/app/wallets", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ chain: "ethereum", address, max_outflow: 10, qes_hot_cap: 10, bot_id: botId }),
  });
  expect(added.res.status).toBe(201);
  return String(added.body.id);
}

describe("v1.8 cross-wallet threat-graph correlation", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setCounterpartyFetchForTests(null);
    delete process.env.KILLSWITCH_THREAT_GRAPH_RATE_LIMIT;
    process.env.KILLSWITCH_ALLOW_PRIVATE_WEBHOOKS = "1";
  });

  afterEach(() => {
    resetRateLimits();
    setCounterpartyFetchForTests(null);
    delete process.env.KILLSWITCH_THREAT_GRAPH_RATE_LIMIT;
  });

  it("grades CLEAN, ELEVATED shared counterparties, and CRITICAL flagged drainers", () => {
    const wallets = [
      { id: "w1", chain: "ethereum", address: WALLET_A, botId: "b1", drained: false },
      { id: "w2", chain: "ethereum", address: WALLET_B, botId: "b2", drained: false },
    ];
    const clean = correlateThreatGraph({
      wallets,
      edges: [
        { walletId: "w1", chain: "ethereum", counterparty: LONER, direction: "out", txCount: 1, lastSeenAt: 1 },
      ],
      flagged: [],
    });
    expect(clean.status).toBe("CLEAN");

    const elevated = correlateThreatGraph({
      wallets,
      edges: [
        { walletId: "w1", chain: "ethereum", counterparty: SHARED, direction: "out", txCount: 2, lastSeenAt: 2 },
        { walletId: "w2", chain: "ethereum", counterparty: SHARED, direction: "in", txCount: 1, lastSeenAt: 3 },
      ],
      flagged: [],
    });
    expect(elevated.status).toBe("ELEVATED");
    expect(elevated.counts.sharedCounterparties).toBe(1);

    const critical = correlateThreatGraph({
      wallets,
      edges: [
        { walletId: "w1", chain: "ethereum", counterparty: SHARED, direction: "out", txCount: 2, lastSeenAt: 2 },
      ],
      flagged: [{ chain: "ethereum", address: SHARED, reason: "drainer" }],
    });
    expect(critical.status).toBe("CRITICAL");

    const drained = correlateThreatGraph({
      wallets: [
        { id: "w1", chain: "ethereum", address: WALLET_A, botId: "b1", drained: true },
        { id: "w2", chain: "ethereum", address: WALLET_B, botId: "b2", drained: false },
      ],
      edges: [
        { walletId: "w1", chain: "ethereum", counterparty: SHARED, direction: "out", txCount: 1, lastSeenAt: 1 },
        { walletId: "w2", chain: "ethereum", counterparty: SHARED, direction: "out", txCount: 1, lastSeenAt: 2 },
      ],
      flagged: [],
    });
    expect(drained.status).toBe("CRITICAL");
  });

  it("returns the authenticated threat graph and records live shared counterparties", async () => {
    const unauth = await getThreatGraphRoute(new Request("http://local/api/threat-graph"));
    expect(unauth.status).toBe(401);

    const { cookie } = await signupAccount("graph@example.com");
    const botA = await createBot(cookie, "graph-a");
    const botB = await createBot(cookie, "graph-b");
    await addWatchedWallet(cookie, WALLET_A, botA);
    await addWatchedWallet(cookie, WALLET_B, botB);

    setCounterpartyFetchForTests(async (_chain, address) => {
      if (address.toLowerCase() === WALLET_A || address.toLowerCase() === WALLET_B) {
        return [{ address: SHARED, direction: "out", txCount: 2, lastSeenAt: 100 }];
      }
      return [];
    });

    const scanned = await jsonReq(scanThreatGraphRoute, "http://local/api/threat-graph/scan", {
      method: "POST",
      headers: { cookie },
    });
    expect(scanned.res.status).toBe(200);
    expect(scanned.body.status).toBe("ELEVATED");
    expect(scanned.body.counts.watchedNodes).toBe(2);
    expect(scanned.body.counts.sharedCounterparties).toBe(1);
    expect(scanned.body.edges).toHaveLength(2);

    const listed = await jsonReq(getThreatGraphRoute, "http://local/api/threat-graph", { headers: { cookie } });
    expect(listed.res.status).toBe(200);
    expect(listed.body.status).toBe("ELEVATED");
    expect(listed.body.nodes.some((node: { kind: string }) => node.kind === "wallet")).toBe(true);
    expect(listed.body.nodes.some((node: { kind: string; shared: boolean }) => node.kind === "counterparty" && node.shared)).toBe(true);
    expect(listed.body.clusters[0].tier).toBe("ELEVATED");
  });

  it("blocks leaked secrets on flag-counterparty and never stores them", async () => {
    const { cookie, userId } = await signupAccount("flag-leak@example.com");
    const blocked = await jsonReq(flagCounterpartyRoute, "http://local/api/threat-graph/flag-counterparty", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "ethereum", address: MNEMONIC }),
    });
    expect(blocked.res.status).toBe(400);
    expect(blocked.body.code).toBe("SECRET_LEAK_BLOCKED");
    expect(JSON.stringify(blocked.body)).not.toContain(MNEMONIC);
    const flags = await sql("select * from flagged_counterparties");
    expect(flags).toHaveLength(0);
    const stored = JSON.stringify(await sql("select * from audit_logs where user_id = $1", [userId]));
    expect(stored).not.toContain(MNEMONIC);
    expect(stored).toContain("SECRET_LEAK_BLOCKED");
  });

  it("flags a counterparty, marks linked wallets CRITICAL, and writes a hash-chained audit entry", async () => {
    const { cookie, userId } = await signupAccount("flag@example.com");
    const botA = await createBot(cookie, "flag-a");
    await addWatchedWallet(cookie, WALLET_A, botA);
    setCounterpartyFetchForTests(async () => [{ address: SHARED, direction: "out", txCount: 1, lastSeenAt: 50 }]);
    const scanned = await jsonReq(scanThreatGraphRoute, "http://local/api/threat-graph/scan", {
      method: "POST",
      headers: { cookie },
    });
    expect(scanned.res.status).toBe(200);
    expect(scanned.body.status).toBe("CLEAN");

    const flagged = await jsonReq(flagCounterpartyRoute, "http://local/api/threat-graph/flag-counterparty", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ chain: "ethereum", address: SHARED, reason: "suspected drainer" }),
    });
    expect(flagged.res.status).toBe(200);
    expect(flagged.body.graph.status).toBe("CRITICAL");
    expect(flagged.body.affectedWallets).toHaveLength(1);
    expect(flagged.body.affectedBots[0].name).toBe("flag-a");

    const audit = await sql<{ event_type: string }>(
      "select event_type from audit_logs where user_id = $1 and event_type = 'COUNTERPARTY_FLAGGED'",
      [userId],
    );
    expect(audit).toHaveLength(1);
    const chain = await verifyAuditChain(userId);
    expect(chain.valid).toBe(true);
  });

  it("trips linked kill switches, pauses every linked bot, and emits dual-signed webhooks", async () => {
    const received: Array<{ headers: IncomingMessage["headers"]; body: string }> = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      req.on("end", () => {
        received.push({ headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
        res.statusCode = 200;
        res.end("ok");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const { cookie, userId } = await signupAccount("trip@example.com");
      const botA = await createBot(cookie, "trip-a");
      const botB = await createBot(cookie, "trip-b");
      await addWatchedWallet(cookie, WALLET_A, botA);
      await addWatchedWallet(cookie, WALLET_B, botB);
      const saved = await jsonReq(saveSettings, "http://local/api/app/settings", {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ kill_switch_url: `http://127.0.0.1:${port}/kill` }),
      });
      expect(saved.res.status).toBe(200);

      setCounterpartyFetchForTests(async () => [{ address: SHARED, direction: "out", txCount: 1, lastSeenAt: 9 }]);
      const scanned = await jsonReq(scanThreatGraphRoute, "http://local/api/threat-graph/scan", {
        method: "POST",
        headers: { cookie },
      });
      expect(scanned.body.status).toBe("ELEVATED");

      const tripped = await jsonReq(tripLinkedRoute, "http://local/api/threat-graph/trip-linked", {
        method: "POST",
        headers: { cookie },
      });
      expect(tripped.res.status).toBe(200);
      expect(tripped.body.pausedBots).toHaveLength(2);
      const bots = await sql<{ name: string; status: string; kill_switch: string; threat_paused: boolean }>(
        "select name, status, kill_switch, threat_paused from bots where user_id = $1 order by name",
        [userId],
      );
      expect(bots.every((bot) => bot.kill_switch === "armed" && bot.status === "paused" && bot.threat_paused)).toBe(true);
      expect(received).toHaveLength(2);
      for (const hit of received) {
        expect(String(hit.headers["x-killswitch-signature"] || "")).toMatch(/^sha256=/);
        expect(String(hit.headers["x-killswitch-qes-sig"] || "")).toMatch(/^sha3-512=/);
      }
      const audit = await sql<{ event_type: string }>(
        "select event_type from audit_logs where user_id = $1 and event_type in ('THREAT_GRAPH_TRIPPED', 'KILLSWITCH_TRIGGERED')",
        [userId],
      );
      expect(audit.some((row) => row.event_type === "THREAT_GRAPH_TRIPPED")).toBe(true);
      expect(audit.filter((row) => row.event_type === "KILLSWITCH_TRIGGERED").length).toBeGreaterThanOrEqual(2);
      const chain = await verifyAuditChain(userId);
      expect(chain.valid).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  });

  it("returns 503 and stores no edges when every upstream counterparty fetch fails", async () => {
    const { cookie } = await signupAccount("rpc@example.com");
    const botA = await createBot(cookie, "rpc-a");
    await addWatchedWallet(cookie, WALLET_A, botA);
    setCounterpartyFetchForTests(async () => {
      throw new Error("HTTP 429");
    });
    const scanned = await jsonReq(scanThreatGraphRoute, "http://local/api/threat-graph/scan", {
      method: "POST",
      headers: { cookie },
    });
    expect(scanned.res.status).toBe(503);
    expect(scanned.body.code).toBe("THREAT_GRAPH_UPSTREAM_UNAVAILABLE");
    const edges = await sql("select * from threat_graph_edges");
    expect(edges).toHaveLength(0);
  });
});
