import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as createBotRoute } from "../src/app/api/app/bots/route";
import { GET as badgeRoute } from "../src/app/api/public/badge/[badgeId]/route";
import { GET as feedRoute } from "../src/app/api/public/qes-feed/route";
import { POST as publicScan } from "../src/app/api/public/qes-scan/route";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { resetRateLimits } from "../src/lib/http";
import { maskFeedAddress } from "../src/lib/public-qes-feed";
import { xmlEscape } from "../src/lib/public-badge-shared";
import { setWalletSnapshotForTests, type WalletSnapshot } from "../src/lib/wallet";

process.env.KILLSWITCH_DB_MEMORY = "1";

const SOLANA = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const EVM = "0x" + "11".repeat(20);

function snapshot(chain: WalletSnapshot["chain"], address: string, extra: WalletSnapshot["extra"] = {}): WalletSnapshot {
  return {
    chain,
    address,
    rpc: "test",
    balance: chain === "solana" ? 2 : 0.2,
    unit: chain === "solana" ? "SOL" : "ETH",
    total_outflow: 0,
    outgoing_count: 1,
    outflows: [],
    inflows: [],
    elapsed_ms: 1,
    extra,
  };
}

async function scan(body: Record<string, unknown>) {
  const res = await publicScan(
    new Request("http://local/api/public/qes-scan", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.40" },
      body: JSON.stringify(body),
    }),
  );
  return { res, body: await res.json() };
}

async function feed(query = "") {
  const res = await feedRoute(new Request(`http://local/api/public/qes-feed${query}`));
  return { res, body: await res.json() };
}

async function badge(badgeId: string) {
  return badgeRoute(new Request(`http://local/api/public/badge/${badgeId}`), {
    params: Promise.resolve({ badgeId }),
  });
}

describe("v1.9 public feed and badges", () => {
  beforeEach(async () => {
    await resetLocalDbForTests();
    resetRateLimits();
    setWalletSnapshotForTests(null);
  });

  afterEach(() => {
    resetRateLimits();
    setWalletSnapshotForTests(null);
  });

  it("returns an empty public QES feed before any live scan", async () => {
    const empty = await feed();
    expect(empty.res.status).toBe(200);
    expect(empty.body).toEqual({ totalRecorded: 0, items: [] });
  });

  it("records a masked live scan and returns newest items first", async () => {
    setWalletSnapshotForTests(async (chain, address) => snapshot(chain, address, { nonce: 4 }));
    const first = await scan({ chain: "solana", address: SOLANA });
    expect(first.res.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await scan({ chain: "ethereum", address: EVM });
    expect(second.res.status).toBe(200);

    const listed = await feed("?limit=20");
    expect(listed.res.status).toBe(200);
    expect(listed.body.totalRecorded).toBe(2);
    expect(listed.body.items).toHaveLength(2);
    expect(listed.body.items[0].chain).toBe("ethereum");
    expect(listed.body.items[1].chain).toBe("solana");
    expect(listed.body.items[1].addressMasked).toBe("9WzD...AWWM");
    expect(listed.body.items[1].addressMasked).toBe(maskFeedAddress(SOLANA));
    expect(JSON.stringify(listed.body)).not.toContain(SOLANA);
    expect(listed.body.items[1].riskLevel).toBe("CRITICAL");
    expect(listed.body.items[1].pubkeyExposed).toBe(true);
    expect(listed.body.items[1].summary).toBeTruthy();
    expect(listed.body.items[1].scannedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const stored = JSON.stringify(await sql("select * from public_qes_feed"));
    expect(stored).not.toContain(SOLANA);
    expect(stored).toContain("9WzD...AWWM");

    const clamped = await feed("?limit=1");
    expect(clamped.body.items).toHaveLength(1);
    const high = await feed("?limit=99");
    expect(high.body.items.length).toBeLessThanOrEqual(50);
    const low = await feed("?limit=0");
    expect(low.body.items).toHaveLength(1);
  });

  it("does not record a secret-leak scan into the public feed", async () => {
    const blocked = await scan({
      chain: "ethereum",
      address: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
    });
    expect(blocked.res.status).toBe(400);
    const listed = await feed();
    expect(listed.body.totalRecorded).toBe(0);
    expect(listed.body.items).toEqual([]);
  });

  it("serves demo, live, paused, and unknown SVG badges with safe headers", async () => {
    const demo = await badge("demo.svg");
    const demoSvg = await demo.text();
    expect(demo.status).toBe(200);
    expect(demo.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(demo.headers.get("cache-control")).toBe("public, max-age=30, no-cache");
    expect(demo.headers.get("x-content-type-options")).toBe("nosniff");
    expect(demoSvg).toContain("PROTECTED BY KILLSWITCH");
    expect(demoSvg).toContain("LIVE v1.9");
    expect(demoSvg).toContain("#040507");

    const signupRes = await signup(
      new Request("http://local/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "badge@example.com", password: "password1", acceptedRequirements: true }),
      }),
    );
    expect(signupRes.status).toBe(201);
    const cookie = (signupRes.headers.get("set-cookie") || "").split(";")[0];
    const created = await createBotRoute(
      new Request("http://local/api/app/bots", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ name: "badge-bot", timeout_s: 60 }),
      }),
    );
    expect(created.status).toBe(201);
    const bot = await sql<{ id: string }>("select id from bots where name = 'badge-bot'");
    const botId = bot[0].id;

    await sql("update bots set status = 'green', kill_switch = 'disarmed' where id = $1", [botId]);
    const online = await badge(`${botId}.svg`);
    const onlineSvg = await online.text();
    expect(online.status).toBe(200);
    expect(onlineSvg).toContain("ONLINE · ARMED");
    expect(onlineSvg).not.toContain("badge@example.com");

    await sql("update bots set status = 'paused', kill_switch = 'armed' where id = $1", [botId]);
    const paused = await badge(`${botId}.svg`);
    expect(await paused.text()).toContain("PAUSED · KILL SWITCH");

    await sql("update bots set status = 'down', kill_switch = 'disarmed' where id = $1", [botId]);
    const stale = await badge(`${botId}.svg`);
    expect(await stale.text()).toContain("ALERT · STALE");

    const missing = await badge("missing-bot.svg");
    const missingSvg = await missing.text();
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(missingSvg).toContain("KILLSWITCH");
    expect(missingSvg).toContain("UNREGISTERED");
    expect(missingSvg).not.toContain("missing-bot");

    const xss = await badge(`${encodeURIComponent('"><script>alert(1)</script>')}.svg`);
    const xssSvg = await xss.text();
    expect(xss.status).toBe(404);
    expect(xssSvg).not.toContain("<script>");
    expect(xssSvg).not.toContain("alert(1)");
    expect(xmlEscape(`<script>"'`)).toBe("&lt;script&gt;&quot;&apos;");
  });

  it("renders landing HTML sections and the pure-black root background", async () => {
    const page = await readFile("src/app/page.tsx", "utf8");
    const feedUi = await readFile("src/components/LivePublicQesFeed.tsx", "utf8");
    const badgeUi = await readFile("src/components/TrustBadgeCard.tsx", "utf8");
    const architecture = await readFile("src/components/ArchitectureLayers.tsx", "utf8");
    const releases = await readFile("src/components/ReleaseFeed.tsx", "utf8");
    const layout = await readFile("src/app/layout.tsx", "utf8");
    const css = await readFile("src/app/globals.css", "utf8");
    expect(page).toContain("LivePublicQesFeed");
    expect(page).toContain("TrustBadgeCard");
    expect(page).toContain("ArchitectureLayers");
    expect(architecture).toContain("01 · Watchdog Core");
    expect(architecture).toContain("02 · Surveillance & Threat Graph");
    expect(architecture).toContain("03 · Open Ecosystem");
    expect(architecture).toContain("Coming Soon");
    expect(releases).toContain("v1.9");
    expect(releases).toContain("Live Public QES Threat Feed");
    expect(feedUi).toContain("Live Public QES Threat Feed");
    expect(feedUi).toContain("Awaiting live scan — run the Public QES Scanner above to see your real-time result appear here");
    expect(badgeUi).toContain("Embeddable Trust Badge");
    expect(badgeUi).toContain("Copy Markdown");
    expect(badgeUi).toContain("Copy HTML");
    expect(layout).toContain("#040507");
    expect(css).toContain("background: #040507 !important");
  });
});
