import { isUser, requireUser } from "@/lib/auth";
import { billingPublicInfo } from "@/lib/billing";
import { recordSecurityEvent } from "@/lib/audit";
import { authRateLimit, clientIp, json, rateLimit, rateLimited } from "@/lib/http";
import { PLAN_CATALOG } from "@/lib/plan-catalog";
import { getAccountPlan } from "@/lib/plans";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const ip = clientIp(request);
  if (!rateLimit(`billing:ip:${ip}`, authRateLimit(), 60_000)) {
    await recordSecurityEvent(user.id, "AUTH_RATE_LIMITED", `AUTH_RATE_LIMITED billing ip=${ip}`);
    return rateLimited();
  }
  const plan = await getAccountPlan(user.id);
  return json({
    plan: plan.id,
    plan_label: plan.label,
    expires_at: plan.expiresAt,
    limits: plan,
    catalog: PLAN_CATALOG,
    billing: await billingPublicInfo(),
  });
}
