import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as publicScan } from "../src/app/api/public/qes-scan/route";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { resetRateLimits } from "../src/lib/http";
import { detectPublicChain, shareOnXText, shareOnXUrl } from "../src/lib/public-qes-shared";
import { setWalletSnapshotForTests, type WalletSnapshot } from "../src/lib/wallet";

process.env.KILLSWITCH_DB_MEMORY = "1";

const SOLANA = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const EVM = "0x" + "11".repeat(20);
const BITCOIN = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
const MNEMONIC =
  "abandon ability able about above absent absorb abstract absurd abuse access accident";

function snapshot(chain: WalletSnapshot["chain"], address: string, extra: WalletSnapshot["extra"] = {}): WalletSnapshot {
  return {
    chain,
    address,
    rpc: "test",
    balance: chain === "solana" ? 0.4 : 0.2,
    unit: chain === "solana" ? "SOL" : chain === "bitcoin" ? "BTC" : "ETH",
    total_outflow: 0,
    outgoing_count: chain === "solana" ? 2 : 0,
    outflows: [],
    inflows: [],
    elapsed_ms: 1,
    extra,
  };
}

async function scan(body: Record<string, unknown>, ip = "203.0.113.10") {
  const res = await publicScan(
    new Request("http://local/api/public/qes-scan", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
  return { res, body: await res.json() };
}

describe("public zero-signup QES scanner", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setWalletSnapshotForTests(null);
    delete process.env.KILLSWITCH_PUBLIC_QES_RATE_LIMIT;
  });

  afterEach(() => {
    resetRateLimits();
    setWalletSnapshotForTests(null);
    delete process.env.KILLSWITCH_PUBLIC_QES_RATE_LIMIT;
  });

  it("auto-detects Solana, EVM, and Bitcoin addresses", () => {
    expect(detectPublicChain(SOLANA)).toBe("solana");
    expect(detectPublicChain(EVM)).toBe("ethereum");
    expect(detectPublicChain(BITCOIN)).toBe("bitcoin");
    expect(detectPublicChain("bc1qgdjqv0av3q56jvd82tkdjpy7gdp9ut8tlqmgrpmv24sq90ecnvqqjwvw97")).toBe("bitcoin");
  });

  it("returns live QES results for Solana, EVM, and Bitcoin scans", async () => {
    setWalletSnapshotForTests(async (chain, address) => {
      if (chain === "solana") return snapshot("solana", address);
      if (chain === "bitcoin") return snapshot("bitcoin", address, { spent_txo_count: 0, tx_count: 1 });
      return snapshot(chain, address, { nonce: 0 });
    });

    const sol = await scan({ chain: "solana", address: SOLANA });
    expect(sol.res.status).toBe(200);
    expect(sol.body.chain).toBe("solana");
    expect(sol.body.exposureTier).toBe("ELEVATED");
    expect(sol.body.pubkeyExposed).toBe(true);
    expect(sol.body.exposureEvidence).toMatch(/Ed25519/);
    expect(sol.body.summary).toBeTruthy();
    expect(sol.body.recommendation).toBeTruthy();
    expect(sol.body.scannedAt).toBeTruthy();

    const evm = await scan({ address: EVM });
    expect(evm.res.status).toBe(200);
    expect(evm.body.chain).toBe("ethereum");
    expect(evm.body.address).toBe(EVM.toLowerCase());
    expect(evm.body.exposureTier).toBe("LOW");
    expect(evm.body.pubkeyExposed).toBe(false);

    const btc = await scan({ chain: "bitcoin", address: BITCOIN });
    expect(btc.res.status).toBe(200);
    expect(btc.body.chain).toBe("bitcoin");
    expect(btc.body.exposureTier).toBe("LOW");
    expect(btc.body.pubkeyExposed).toBe(false);
  });

  it("blocks leaked secrets without storing or echoing them", async () => {
    const blocked = await scan({ chain: "auto", address: MNEMONIC });
    expect(blocked.res.status).toBe(400);
    expect(blocked.body.code).toBe("SECRET_LEAK_BLOCKED");
    expect(JSON.stringify(blocked.body)).not.toContain(MNEMONIC);
    const stored = JSON.stringify(await sql("select * from audit_logs")) + JSON.stringify(await sql("select * from wallets"));
    expect(stored).not.toContain(MNEMONIC);
    expect(await sql("select * from wallets")).toHaveLength(0);
  });

  it("rejects an invalid public address", async () => {
    const bad = await scan({ chain: "ethereum", address: "not-an-address" });
    expect(bad.res.status).toBe(400);
    expect(String(bad.body.error)).toMatch(/Invalid/);
  });

  it("rate-limits public scans per IP", async () => {
    process.env.KILLSWITCH_PUBLIC_QES_RATE_LIMIT = "2";
    resetRateLimits();
    setWalletSnapshotForTests(async (chain, address) => snapshot(chain, address, { nonce: 0 }));
    expect((await scan({ chain: "ethereum", address: EVM }, "198.51.100.20")).res.status).toBe(200);
    expect((await scan({ chain: "ethereum", address: EVM }, "198.51.100.20")).res.status).toBe(200);
    const limited = await scan({ chain: "ethereum", address: EVM }, "198.51.100.20");
    expect(limited.res.status).toBe(429);
    expect(limited.res.headers.get("Retry-After")).toBe("600");
  });

  it("returns 503 when the live chain endpoint fails", async () => {
    setWalletSnapshotForTests(async () => {
      throw new Error("upstream rate limited");
    });
    const failed = await scan({ chain: "solana", address: SOLANA });
    expect(failed.res.status).toBe(503);
    expect(failed.body.code).toBe("QES_UPSTREAM_UNAVAILABLE");
    expect(failed.body.exposureTier).toBeUndefined();
  });

  it("builds Share on X text with @killswitch5bot and no apps.grok.bot URL", () => {
    const text = shareOnXText("base", "HIGH");
    const url = shareOnXUrl("base", "HIGH");
    expect(text).toContain("@killswitch5bot");
    expect(text).toContain("Exposure: HIGH");
    expect(text).not.toContain("apps.grok.bot");
    expect(url).toContain("https://x.com/intent/tweet?text=");
    expect(decodeURIComponent(url)).not.toContain("apps.grok.bot");
    expect(text).not.toContain(EVM);
  });
});
