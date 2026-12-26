import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as simulateRoute } from "../src/app/api/public/simulate/route";
import { POST as tokenScanRoute } from "../src/app/api/public/token-scan/route";
import { SYNTHETIC_SEED_PATTERN } from "../src/lib/attack-simulator";
import { hashAuditEntry } from "../src/lib/audit";
import { resetLocalDbForTests } from "../src/lib/db";
import { resetRateLimits } from "../src/lib/http";
import { setTokenScanFetchForTests } from "../src/lib/token-scan";

process.env.KILLSWITCH_DB_MEMORY = "1";

const SOL_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const EVM_TOKEN = "0x6982508145454ce325ddbe47a25d4ec3d2311933";
const MNEMONIC = SYNTHETIC_SEED_PATTERN;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function dexPair(chainId: string, address: string, symbol: string) {
  return {
    pairs: [
      {
        chainId,
        dexId: "raydium",
        priceUsd: "1.23",
        fdv: 1000000,
        liquidity: { usd: 250000 },
        volume: { h24: 88000 },
        baseToken: { address, name: `${symbol} Token`, symbol },
        quoteToken: { address: "quote", name: "USD Coin", symbol: "USDC" },
      },
    ],
  };
}

function mockFetch(handler: (url: string) => unknown) {
  setTokenScanFetchForTests(async (input) => {
    const url = String(input);
    const data = handler(url);
    if (data == null) return jsonResponse({ error: "missing mock" }, 404);
    return jsonResponse(data);
  });
}

async function scan(body: Record<string, unknown>) {
  const res = await tokenScanRoute(
    new Request("http://local/api/public/token-scan", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.90" },
      body: JSON.stringify(body),
    }),
  );
  return { res, body: await res.json() };
}

async function simulate(scenario: string) {
  const res = await simulateRoute(
    new Request("http://local/api/public/simulate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.91" },
      body: JSON.stringify({ scenario }),
    }),
  );
  return { res, body: await res.json() };
}

function verifyHmac(secret: string, timestamp: string, body: string, signature: string): boolean {
  const expected = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  return left.length === right.length && timingSafeEqual(left, right);
}

describe("v2.2 public token scanner and attack simulator", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setTokenScanFetchForTests(null);
  });

  afterEach(() => {
    resetRateLimits();
    setTokenScanFetchForTests(null);
  });

  it("grades a clean Solana mint LOW from mocked live sources", async () => {
    mockFetch((url) => {
      if (url.includes("dexscreener.com")) return dexPair("solana", SOL_MINT, "CLEAN");
      if (url.includes("/report/summary")) return { lpLockedPct: 96, risks: [] };
      if (url.includes("rugcheck.xyz")) {
        return {
          mintAuthority: null,
          freezeAuthority: null,
          transferFee: { pct: 0 },
          token_extensions: null,
          risks: [],
          topHolders: [{ pct: 4.2 }],
          lpLockedPct: 96,
        };
      }
      return null;
    });
    const result = await scan({ chain: "solana", address: SOL_MINT });
    expect(result.res.status).toBe(200);
    expect(result.body.grade).toBe("LOW");
    expect(result.body.market.symbol).toBe("CLEAN");
    expect(result.body.market.priceUsd).toBe("1.23");
    expect(result.body.security.mintAuthority).toBe("revoked");
    expect(result.body.findings[0].text).toContain("Mint & freeze revoked, 0% tax");
    expect(result.body.shareText).toContain("@killswitch5bot");
    expect(result.body.shareText).not.toContain("apps.grok.bot");
    expect(result.body.shareUrl).toContain("x.com/intent/tweet");
    expect(result.body.shareUrl).not.toContain("apps.grok.bot");
  });

  it("grades a Solana mint with live mint authority CRITICAL", async () => {
    mockFetch((url) => {
      if (url.includes("dexscreener.com")) return dexPair("solana", SOL_MINT, "MINTY");
      if (url.includes("/report/summary")) return { lpLockedPct: 10, risks: [] };
      if (url.includes("rugcheck.xyz")) {
        return {
          mintAuthority: { owner: "Tokenkeg" },
          freezeAuthority: null,
          transferFee: { pct: 0 },
          risks: [],
          topHolders: [{ pct: 73 }],
        };
      }
      return null;
    });
    const result = await scan({ chain: "solana", address: SOL_MINT });
    expect(result.res.status).toBe(200);
    expect(result.body.grade).toBe("CRITICAL");
    expect(result.body.findings.map((item: { text: string }) => item.text).join(" ")).toContain(
      "Mint authority still active",
    );
    expect(result.body.findings.map((item: { text: string }) => item.text).join(" ")).toContain(
      "Top holder controls 73% of supply",
    );
  });

  it("grades a clean EVM contract LOW and a honeypot CRITICAL", async () => {
    mockFetch((url) => {
      if (url.includes("dexscreener.com")) return dexPair("ethereum", EVM_TOKEN, "SAFE");
      if (url.includes("gopluslabs.io")) {
        return {
          result: {
            [EVM_TOKEN]: {
              is_honeypot: "0",
              buy_tax: "0",
              sell_tax: "0",
              is_mintable: "0",
              is_proxy: "0",
              owner_change_balance: "0",
              hidden_owner: "0",
              holders: [{ percent: "0.04" }],
              token_symbol: "SAFE",
            },
          },
        };
      }
      return null;
    });
    const low = await scan({ chain: "ethereum", address: EVM_TOKEN });
    expect(low.res.status).toBe(200);
    expect(low.body.grade).toBe("LOW");
    expect(low.body.shareText).toContain("@killswitch5bot");
    expect(low.body.shareText).not.toContain("apps.grok.bot");

    mockFetch((url) => {
      if (url.includes("dexscreener.com")) return dexPair("base", EVM_TOKEN, "TRAP");
      if (url.includes("gopluslabs.io")) {
        return {
          result: {
            [EVM_TOKEN]: {
              is_honeypot: "1",
              buy_tax: "0.12",
              sell_tax: "0.25",
              is_mintable: "1",
              is_proxy: "0",
              owner_change_balance: "0",
              hidden_owner: "0",
              holders: [{ percent: "0.61" }],
            },
          },
        };
      }
      return null;
    });
    const critical = await scan({ chain: "base", address: EVM_TOKEN });
    expect(critical.res.status).toBe(200);
    expect(critical.body.grade).toBe("CRITICAL");
    expect(critical.body.security.honeypot).toBe(true);
    expect(critical.body.findings.map((item: { text: string }) => item.text).join(" ")).toMatch(/Honeypot/);
  });

  it("blocks leaked secrets and rejects invalid token addresses", async () => {
    const leak = await scan({ chain: "solana", address: MNEMONIC });
    expect(leak.res.status).toBe(400);
    expect(leak.body.code).toBe("SECRET_LEAK_BLOCKED");

    const invalid = await scan({ chain: "solana", address: "not-a-mint" });
    expect(invalid.res.status).toBe(400);
    expect(invalid.body.error).toMatch(/Invalid Solana mint/);

    const badEvm = await scan({ chain: "ethereum", address: "0x1234" });
    expect(badEvm.res.status).toBe(400);
    expect(badEvm.body.error).toMatch(/Invalid EVM contract/);
  });

  it("labels timed-out upstream fields unavailable instead of fabricating numbers", async () => {
    setTokenScanFetchForTests(async () => {
      throw new Error("upstream down");
    });
    const result = await scan({ chain: "solana", address: SOL_MINT });
    expect(result.res.status).toBe(200);
    expect(result.body.market.priceUsd).toBe("Unavailable (upstream timeout)");
    expect(result.body.market.liquidityUsd).toBe("Unavailable (upstream timeout)");
    expect(result.body.security.mintAuthority).toBe("Unavailable (upstream timeout)");
    expect(result.body.grade).not.toBe("LOW");
  });

  it("runs the drain sandbox with a real HMAC signature and SHA-256 audit hash", async () => {
    const result = await simulate("drain");
    expect(result.res.status).toBe(200);
    expect(result.body.dropPct).toBe(40);
    expect(result.body.verdict.spiked).toBe(true);
    expect(result.body.bot.from).toBe("ONLINE");
    expect(result.body.bot.to).toBe("PAUSED");
    expect(result.body.sandboxSigningSecretLabel).toMatch(/Ephemeral sandbox signing secret/);
    const webhook = result.body.webhook;
    expect(
      verifyHmac(result.body.sandboxSigningSecret, webhook.timestamp, webhook.body, webhook.signature),
    ).toBe(true);
    expect(webhook.verified).toBe(true);
    expect(result.body.audit.entryHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.body.audit.entryHash).toBe(
      hashAuditEntry(
        result.body.audit.prevHash,
        result.body.audit.createdAt,
        result.body.audit.eventType,
        result.body.audit.summary,
      ),
    );
    expect(result.body.alerts.telegram.text).toContain("DRAIN_VELOCITY_SPIKE");
    expect(result.body.alerts.discord.content).toContain("Killswitch");
  });

  it("returns the real SECRET_LEAK_BLOCKED defense for the synthetic leak scenario", async () => {
    const result = await simulate("secret");
    expect(result.res.status).toBe(400);
    expect(result.body.code).toBe("SECRET_LEAK_BLOCKED");
    expect(result.body.stored).toBe(false);
    expect(result.body.audit.entryHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("trips three sandbox bots from a real threat-graph CRITICAL correlation", async () => {
    const result = await simulate("threat-graph");
    expect(result.res.status).toBe(200);
    expect(result.body.graph.status).toBe("CRITICAL");
    expect(result.body.tripLinkedKillSwitches.bots).toHaveLength(3);
    expect(result.body.tripLinkedKillSwitches.bots.every((bot: { to: string }) => bot.to === "PAUSED")).toBe(true);
    expect(result.body.webhooks).toHaveLength(3);
    for (const webhook of result.body.webhooks) {
      expect(
        verifyHmac(result.body.sandboxSigningSecret, webhook.timestamp, webhook.body, webhook.signature),
      ).toBe(true);
    }
    expect(result.body.audit.entryHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("accepts bsc as an EVM chain and rejects an unknown sandbox scenario", async () => {
    mockFetch((url) => {
      if (url.includes("dexscreener.com")) return dexPair("bsc", EVM_TOKEN, "BSC");
      if (url.includes("/token_security/56")) {
        return {
          result: {
            [EVM_TOKEN]: {
              is_honeypot: "0",
              buy_tax: "0",
              sell_tax: "0",
              is_mintable: "0",
              is_proxy: "0",
              owner_change_balance: "0",
              hidden_owner: "0",
              holders: [{ percent: "0.03" }],
            },
          },
        };
      }
      return null;
    });
    const bsc = await scan({ chain: "bsc", address: EVM_TOKEN });
    expect(bsc.res.status).toBe(200);
    expect(bsc.body.chain).toBe("bsc");
    expect(bsc.body.grade).toBe("LOW");

    const unknown = await simulate("not-a-scenario");
    expect(unknown.res.status).toBe(400);
  });

  it("renders /scan and /simulate with obsidian styling and v2.2 navigation", async () => {
    const scanPage = await readFile("src/app/scan/page.tsx", "utf8");
    const scanUi = await readFile("src/components/TokenScanPanel.tsx", "utf8");
    const simulatePage = await readFile("src/app/simulate/page.tsx", "utf8");
    const simulateUi = await readFile("src/components/AttackSimulator.tsx", "utf8");
    const chrome = await readFile("src/components/SiteChrome.tsx", "utf8");
    const releases = await readFile("src/components/ReleaseFeed.tsx", "utf8");
    const layout = await readFile("src/app/layout.tsx", "utf8");
    const css = await readFile("src/app/globals.css", "utf8");
    const roadmap = await readFile("src/components/SurveillanceRoadmap.tsx", "utf8");
    expect(scanPage).toContain("TokenScanPanel");
    expect(scanUi).toContain("Copy X Risk Summary");
    expect(scanUi).toContain("Post on X");
    expect(simulatePage).toContain("Interactive Sandbox — Synthetic Scenarios, Real Killswitch Defense Engine");
    expect(simulateUi).toContain("40% Wallet Drain Velocity Spike");
    expect(simulateUi).toContain("Secret / Seed-Phrase Leak Attempt");
    expect(simulateUi).toContain("Rogue Counterparty Threat-Graph Blast Radius");
    expect(chrome).toContain('href="/scan"');
    expect(chrome).toContain('href="/simulate"');
    expect(releases).toContain("v2.2");
    expect(releases).toContain(
      "Free Public Token & Contract Risk Scanner (/scan) & Live Interactive Attack Simulator (/simulate)",
    );
    expect(releases.indexOf("v2.2")).toBeLessThan(releases.indexOf("v2.1"));
    expect(releases.indexOf("v2.1")).toBeLessThan(releases.indexOf("v2.0"));
    expect(layout).toContain("#040507");
    expect(css).toContain("background: #040507 !important");
    expect(roadmap).toContain("Coming Soon");
  });
});
