import { sqlOne } from "./db";
import { nowSeconds } from "./ids";
import { isPlanId, limitsFor, type PlanId, type PlanLimits } from "./plan-catalog";

export {
  FREE_ALERT_COOLDOWN_S,
  FREE_BOT_LIMIT,
  FREE_WALLET_LIMIT,
  MAX_ALERT_COOLDOWN_S,
  MAX_BOT_LIMIT,
  MAX_WALLET_LIMIT,
  PLAN_CATALOG,
  PLAN_DAYS,
  PLAN_PERIOD_S,
  PRO_ALERT_COOLDOWN_S,
  PRO_BOT_LIMIT,
  PRO_WALLET_LIMIT,
  isPlanId,
  limitsFor,
  planRank,
  upgradeMessage,
  type PlanId,
  type PlanLimits,
} from "./plan-catalog";

export async function getAccountPlan(userId: string, now = nowSeconds()): Promise<PlanLimits> {
  const row = await sqlOne<{ plan: string | null; plan_expires_at: number | null }>(
    "select plan, plan_expires_at from users where id = $1",
    [userId],
  );
  if (!row) return limitsFor("free");
  const stored = isPlanId(String(row.plan || "free")) ? (row.plan as PlanId) : "free";
  const expiresAt = row.plan_expires_at == null ? null : Number(row.plan_expires_at);
  if ((stored === "pro" || stored === "max") && expiresAt != null && expiresAt > now) {
    return limitsFor(stored, expiresAt);
  }
  return limitsFor("free");
}
