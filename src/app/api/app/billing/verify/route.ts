import { isUser, requireUser } from "@/lib/auth";
import { confirmPaymentChallenge } from "@/lib/billing";
import { recordSecurityEvent } from "@/lib/audit";
import { authRateLimit, clientIp, clientKey, json, rateLimit, rateLimited, readJson } from "@/lib/http";
import { getAccountPlan } from "@/lib/plans";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  if (!rateLimit(clientKey(request, `bill:${user.id}`), 8, 60_000)) {
    return json({ error: "Too many payment checks. Wait a minute and try again." }, 429);
  }
  const ip = clientIp(request);
  if (!rateLimit(`billing:ip:${ip}`, authRateLimit(), 60_000)) {
    await recordSecurityEvent(user.id, "AUTH_RATE_LIMITED", `AUTH_RATE_LIMITED billing ip=${ip}`);
    return rateLimited();
  }
  try {
    const body = await readJson(request);
    const challengeId = String(body.challenge_id || body.challengeId || "").trim();
    const walletSignature = String(body.wallet_signature || body.walletSignature || body.proof || "").trim();
    if (!challengeId || !walletSignature) {
      return json(
        {
          error:
            "Sign the one-time confirmation with the paying wallet, then submit that signature. A transaction id alone cannot activate a plan.",
        },
        400,
      );
    }
    const redeemed = await confirmPaymentChallenge(user.id, challengeId, walletSignature);
    const plan = await getAccountPlan(user.id);
    return json({
      ok: true,
      ...redeemed,
      plan: plan.id,
      plan_label: plan.label,
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not verify payment" }, 400);
  }
}
