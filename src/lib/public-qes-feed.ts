import { sql, sqlOne } from "./db";
import { newId, nowSeconds } from "./ids";
import type { PublicQesScan } from "./public-qes";
import { scanForSecrets } from "./security-scanner";

export type FeedRiskLevel = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export type PublicQesFeedItem = {
  id: string;
  chain: string;
  addressMasked: string;
  riskLevel: FeedRiskLevel;
  pubkeyExposed: boolean;
  summary: string;
  scannedAt: string;
};

const FEED_CAP = 50;

export function maskFeedAddress(address: string): string {
  const trimmed = address.trim();
  if (trimmed.length <= 8) return "masked";
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function feedRiskLevel(scan: Pick<PublicQesScan, "exposureTier" | "pubkeyExposed">): FeedRiskLevel {
  if (scan.exposureTier === "HIGH") return "CRITICAL";
  if (scan.exposureTier === "ELEVATED") return scan.pubkeyExposed ? "HIGH" : "MEDIUM";
  return "LOW";
}

export function clampFeedLimit(raw: string | null): number {
  if (raw == null || raw.trim() === "") return 20;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 20;
  return Math.min(50, Math.max(1, Math.floor(parsed)));
}

export async function recordPublicQesFeed(scan: PublicQesScan): Promise<void> {
  const item = {
    chain: scan.chain,
    addressMasked: maskFeedAddress(scan.address),
    riskLevel: feedRiskLevel(scan),
    pubkeyExposed: scan.pubkeyExposed,
    summary: scan.summary.replace(/\s+/g, " ").trim().slice(0, 240),
    scannedAt: scan.scannedAt,
  };
  if (scanForSecrets(item) || scanForSecrets(scan.address)) return;
  if (item.addressMasked.includes(scan.address) && scan.address.length > 8) return;
  await sql(
    `insert into public_qes_feed
      (id, chain, address_masked, risk_level, pubkey_exposed, summary, scanned_at, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      newId(),
      item.chain,
      item.addressMasked,
      item.riskLevel,
      item.pubkeyExposed,
      item.summary,
      item.scannedAt,
      nowSeconds(),
    ],
  );
  await sql("update public_qes_feed_stats set total_recorded = total_recorded + 1 where id = 1");
  const stale = await sql<{ id: string }>(
    `select id from public_qes_feed order by created_at desc, id desc offset $1`,
    [FEED_CAP],
  );
  for (const row of stale) {
    await sql("delete from public_qes_feed where id = $1", [row.id]);
  }
}

export async function listPublicQesFeed(limit: number): Promise<{ totalRecorded: number; items: PublicQesFeedItem[] }> {
  const stats = await sqlOne<{ total_recorded: number }>("select total_recorded from public_qes_feed_stats where id = 1");
  const rows = await sql<{
    id: string;
    chain: string;
    address_masked: string;
    risk_level: FeedRiskLevel;
    pubkey_exposed: boolean | string;
    summary: string;
    scanned_at: string;
  }>(
    `select id, chain, address_masked, risk_level, pubkey_exposed, summary, scanned_at
     from public_qes_feed
     order by created_at desc, id desc
     limit $1`,
    [limit],
  );
  return {
    totalRecorded: Number(stats?.total_recorded ?? 0),
    items: rows.map((row) => ({
      id: row.id,
      chain: row.chain,
      addressMasked: row.address_masked,
      riskLevel: row.risk_level,
      pubkeyExposed: row.pubkey_exposed === true || row.pubkey_exposed === "t" || row.pubkey_exposed === "true",
      summary: row.summary,
      scannedAt: row.scanned_at,
    })),
  };
}
