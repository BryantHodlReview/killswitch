import { createHash } from "node:crypto";
import { sql, sqlOne } from "./db";
import { newId, nowSeconds } from "./ids";

export const AUDIT_EVENTS = [
  "QES_GRADE_CHANGE",
  "SECRET_LEAK_BLOCKED",
  "SHARED_KEY_CONFLICT",
  "TRIAL_EXPIRED",
  "DRAIN_VELOCITY_SPIKE",
  "SSRF_BLOCKED",
  "AUTH_RATE_LIMITED",
  "KILLSWITCH_TRIGGERED",
  "COUNTERPARTY_FLAGGED",
  "THREAT_GRAPH_TRIPPED",
  "ALERT_CHANNELS_UPDATED",
  "ALERT_DISPATCH",
  "AUTO_TRIP_RULES_UPDATED",
  "AUTO_TRIP_FIRED",
] as const;

export type AuditEvent = (typeof AUDIT_EVENTS)[number];

const GENESIS = "0".repeat(64);
const locks = new Map<string, Promise<void>>();

export function hashAuditEntry(
  prevHash: string,
  createdAtText: string,
  eventType: string,
  redactedSummary: string,
): string {
  return createHash("sha256")
    .update(`${prevHash}|${createdAtText}|${eventType}|${redactedSummary}`)
    .digest("hex");
}

async function withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(userId) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  locks.set(
    userId,
    previous.then(() => current),
  );
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(userId) === current) locks.delete(userId);
  }
}

export async function appendAudit(
  userId: string | null,
  eventType: AuditEvent,
  redactedSummary: string,
): Promise<void> {
  const owner = userId || "system";
  await withUserLock(owner, async () => {
    const summary = redactedSummary.replace(/\s+/g, " ").trim().slice(0, 400);
    const recent = await sqlOne<{ id: string }>(
      `select id from audit_logs
       where coalesce(user_id, 'system') = $1 and event_type = $2 and redacted_summary = $3 and created_at >= $4
       order by seq desc limit 1`,
      [owner, eventType, summary, nowSeconds() - 300],
    );
    if (recent) return;
    const head = await sqlOne<{ seq: number; entry_hash: string }>(
      `select seq, entry_hash from audit_logs
       where coalesce(user_id, 'system') = $1
       order by seq desc limit 1`,
      [owner],
    );
    const seq = Number(head?.seq ?? 0) + 1;
    const prevHash = head?.entry_hash || GENESIS;
    const createdAt = nowSeconds();
    const createdAtText = createdAt.toFixed(3);
    const entryHash = hashAuditEntry(prevHash, createdAtText, eventType, summary);
    await sql(
      `insert into audit_logs (id, user_id, seq, prev_hash, entry_hash, created_at, created_at_text, event_type, redacted_summary)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [newId(), owner === "system" ? null : owner, seq, prevHash, entryHash, createdAt, createdAtText, eventType, summary],
    );
  });
}

export async function recordSecurityEvent(
  userId: string | null,
  eventType: AuditEvent,
  redactedSummary: string,
  severity: "warning" | "critical" = "critical",
): Promise<void> {
  await appendAudit(userId, eventType, redactedSummary);
  if (!userId) return;
  await sql(
    `insert into alerts (id, user_id, bot_id, bot_name, ts, kind, severity, message, dedup_key, suppressed)
     values ($1,$2,null,null,$3,$4,$5,$6,$7,false)`,
    [newId(), userId, nowSeconds(), eventType, severity, redactedSummary.slice(0, 400), `${userId}|${eventType}|${redactedSummary.slice(0, 80)}`],
  );
}

export async function listAudit(userId: string, limit = 30) {
  return sql<{
    seq: number;
    event_type: string;
    redacted_summary: string;
    created_at: number;
    entry_hash: string;
  }>(
    `select seq, event_type, redacted_summary, created_at, entry_hash
     from audit_logs where user_id = $1
     order by seq desc limit $2`,
    [userId, limit],
  );
}

export async function verifyAuditChain(userId: string): Promise<{
  valid: boolean;
  checkedCount: number;
  headHash: string | null;
}> {
  const rows = await sql<{
    seq: number;
    prev_hash: string;
    entry_hash: string;
    created_at_text: string;
    event_type: string;
    redacted_summary: string;
  }>(
    `select seq, prev_hash, entry_hash, created_at_text, event_type, redacted_summary
     from audit_logs where user_id = $1 order by seq asc`,
    [userId],
  );
  let prev = GENESIS;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const expectedSeq = index + 1;
    const expected = hashAuditEntry(prev, row.created_at_text, row.event_type, row.redacted_summary);
    if (Number(row.seq) !== expectedSeq || row.prev_hash !== prev || row.entry_hash !== expected) {
      return { valid: false, checkedCount: index + 1, headHash: rows[rows.length - 1]?.entry_hash ?? null };
    }
    prev = row.entry_hash;
  }
  return { valid: true, checkedCount: rows.length, headHash: rows.length ? prev : null };
}
