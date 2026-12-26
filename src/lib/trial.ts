import { createHash } from "node:crypto";
import { recordSecurityEvent } from "./audit";
import { sql, sqlOne } from "./db";
import type { BotRow } from "./engine";
import { json } from "./http";
import { nowSeconds } from "./ids";
import { getAccountPlan } from "./plans";
import { normalizeEmail } from "./validate";

export const TRIAL_DAYS = 30;
export const TRIAL_PERIOD_S = TRIAL_DAYS * 24 * 60 * 60;
export const SHARE_WINDOW_S = 300;
export const TRIAL_ALREADY_USED =
  "TRIAL_ALREADY_USED — upgrade to Pro or Max to monitor this wallet";
export const TRIAL_EXPIRED_MESSAGE =
  "TRIAL_EXPIRED — the 30-day free trial has ended. Upgrade to Pro or Max to keep monitoring active.";

export type TrialState = {
  active: boolean;
  expired: boolean;
  demo: boolean;
  paid: boolean;
  startedAt: number | null;
  expiresAt: number | null;
  daysLeft: number;
  badge: string;
};

export function normalizeWalletKey(chain: string, address: string): string {
  const trimmed = address.trim();
  const evm = ["base", "ethereum", "arbitrum", "worldchain", "bnb", "polygon", "optimism", "avalanche"];
  const normalized =
    evm.includes(chain) || (chain === "bitcoin" && trimmed.toLowerCase().startsWith("bc1"))
      ? trimmed.toLowerCase()
      : trimmed;
  return `${chain}:${normalized}`;
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "0.0.0.0";
  return request.headers.get("x-real-ip")?.trim() || "0.0.0.0";
}

export function ipSubnet(ip: string): string {
  if (ip.includes(":")) {
    const parts = ip.split(":").filter(Boolean);
    return parts.slice(0, 4).join(":") || ip;
  }
  const parts = ip.split(".");
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
  return ip;
}

export function hostFingerprint(input: {
  installId: string;
  hostname: string;
  machine: string;
  ip: string;
}): string {
  return createHash("sha256")
    .update(`${input.installId}|${input.hostname}|${input.machine}|${ipSubnet(input.ip)}`)
    .digest("hex");
}

export function heartbeatIdentity(request: Request, body: Record<string, unknown>) {
  const ip = clientIp(request);
  const installId = String(body.install_id || "legacy").slice(0, 120);
  const hostname = String(body.hostname || body.source || request.headers.get("user-agent") || "unknown").slice(0, 180);
  const machine = String(body.machine_fingerprint || body.host_fingerprint || "").slice(0, 180);
  const fingerprint = hostFingerprint({ installId, hostname, machine, ip });
  const instanceId = String(body.instance_id || fingerprint.slice(0, 32)).slice(0, 80);
  return { ip, installId, hostname, machine, fingerprint, instanceId };
}

export async function trialState(userId: string, now = nowSeconds()): Promise<TrialState> {
  const row = await sqlOne<{
    is_demo: boolean | string;
    trial_started_at: number | null;
    trial_expires_at: number | null;
  }>("select is_demo, trial_started_at, trial_expires_at from users where id = $1", [userId]);
  const demo = row?.is_demo === true || row?.is_demo === "t" || row?.is_demo === "true";
  const plan = await getAccountPlan(userId, now);
  const paid = plan.id === "pro" || plan.id === "max";
  const startedAt = row?.trial_started_at == null ? null : Number(row.trial_started_at);
  const expiresAt = row?.trial_expires_at == null ? null : Number(row.trial_expires_at);
  const expired = !demo && !paid && expiresAt != null && now >= expiresAt;
  const daysLeft =
    expiresAt == null ? TRIAL_DAYS : Math.max(0, Math.ceil((expiresAt - now) / 86400));
  let badge = "";
  if (!demo && !paid) {
    badge = expired ? "TRIAL EXPIRED" : `TRIAL · ${daysLeft} DAY${daysLeft === 1 ? "" : "S"} LEFT`;
  }
  return {
    active: !expired,
    expired,
    demo,
    paid,
    startedAt,
    expiresAt,
    daysLeft,
    badge,
  };
}

export async function assertTrialEmailAvailable(emailRaw: string): Promise<void> {
  const email = normalizeEmail(emailRaw);
  const hit = await sqlOne("select id from trial_history where kind = 'email' and value = $1", [email]);
  if (hit) throw new Error(TRIAL_ALREADY_USED);
}

export async function recordTrialEmail(userId: string, emailRaw: string, now = nowSeconds()): Promise<void> {
  const email = normalizeEmail(emailRaw);
  await sql(
    `insert into trial_history (id, kind, value, user_id, created_at)
     values ($1, 'email', $2, $3, $4)
     on conflict (kind, value) do nothing`,
    [`email:${email}`, email, userId, now],
  );
}

export async function assertTrialWalletAvailable(chain: string, address: string): Promise<void> {
  const value = normalizeWalletKey(chain, address);
  const hit = await sqlOne("select id from trial_history where kind = 'wallet' and value = $1", [value]);
  if (hit) throw new Error(TRIAL_ALREADY_USED);
}

export async function recordTrialWallet(
  userId: string,
  chain: string,
  address: string,
  now = nowSeconds(),
): Promise<void> {
  const value = normalizeWalletKey(chain, address);
  await sql(
    `insert into trial_history (id, kind, value, user_id, created_at)
     values ($1, 'wallet', $2, $3, $4)
     on conflict (kind, value) do nothing`,
    [`wallet:${value}`, value, userId, now],
  );
}

export async function monitoringBlock(userId: string): Promise<Response | null> {
  const state = await trialState(userId);
  if (!state.expired) return null;
  await sql("update bots set status = 'paused' where user_id = $1", [userId]);
  await recordSecurityEvent(userId, "TRIAL_EXPIRED", "TRIAL_EXPIRED monitoring paused");
  return json({ status: "TRIAL_EXPIRED", error: TRIAL_EXPIRED_MESSAGE }, 402);
}

export type HeartbeatGuard =
  | { ok: true; identity: ReturnType<typeof heartbeatIdentity> }
  | { ok: false; response: Response; conflict?: string };

async function pauseForSharing(bot: BotRow, reason: string): Promise<HeartbeatGuard> {
  await sql(
    "update bots set sharing_paused = true, sharing_reason = $1, status = 'paused' where id = $2",
    [reason, bot.id],
  );
  return {
    ok: false,
    conflict: reason,
    response: json({ status: "SHARED_KEY_CONFLICT", error: reason }, 409),
  };
}

export async function guardHeartbeat(
  bot: BotRow,
  request: Request,
  body: Record<string, unknown>,
): Promise<HeartbeatGuard> {
  const identity = heartbeatIdentity(request, body);
  const blocked = await monitoringBlock(bot.user_id);
  if (blocked) return { ok: false, response: blocked };

  const plan = await getAccountPlan(bot.user_id);
  if (plan.id !== "free") {
    await sql("update bots set sharing_paused = false, sharing_reason = null where id = $1 and sharing_paused = true", [
      bot.id,
    ]);
    return { ok: true, identity };
  }

  const row = await sqlOne<{
    host_fingerprint: string | null;
    bound_instance_id: string | null;
    bound_ip: string | null;
    sharing_paused: boolean | string;
    last_heartbeat: number | null;
  }>(
    "select host_fingerprint, bound_instance_id, bound_ip, sharing_paused, last_heartbeat from bots where id = $1",
    [bot.id],
  );

  if (row?.sharing_paused === true || row?.sharing_paused === "t" || row?.sharing_paused === "true") {
    return {
      ok: false,
      response: json(
        {
          status: "SHARED_KEY_CONFLICT",
          error: "SHARED_KEY_CONFLICT — this trial bot slot is paused until the account is upgraded.",
        },
        409,
      ),
    };
  }

  if (!row?.host_fingerprint) {
    await sql(
      "update bots set host_fingerprint = $1, bound_instance_id = $2, bound_ip = $3 where id = $4",
      [identity.fingerprint, identity.instanceId, identity.ip, bot.id],
    );
    return { ok: true, identity };
  }

  if (row.host_fingerprint !== identity.fingerprint) {
    return pauseForSharing(
      bot,
      "SHARED_KEY_CONFLICT — this trial bot token is bound to one host. A different host tried to heartbeat.",
    );
  }

  const last = row.last_heartbeat == null ? null : Number(row.last_heartbeat);
  const withinWindow = last != null && nowSeconds() - last <= SHARE_WINDOW_S;
  const instanceChanged = Boolean(row.bound_instance_id && row.bound_instance_id !== identity.instanceId);
  const ipChanged = Boolean(row.bound_ip && row.bound_ip !== identity.ip);
  if (withinWindow && (instanceChanged || ipChanged)) {
    return pauseForSharing(
      bot,
      "SHARED_KEY_CONFLICT — two instances or source IPs used this trial bot slot inside 5 minutes.",
    );
  }

  await sql("update bots set bound_instance_id = $1, bound_ip = $2 where id = $3", [
    identity.instanceId,
    identity.ip,
    bot.id,
  ]);
  return { ok: true, identity };
}

export function newTrialWindow(now = nowSeconds()): { startedAt: number; expiresAt: number } {
  return { startedAt: now, expiresAt: now + TRIAL_PERIOD_S };
}
