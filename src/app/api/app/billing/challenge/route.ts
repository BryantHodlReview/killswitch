import { isUser, requireUser } from "@/lib/auth";
import { issuePaymentChallenge } from "@/lib/billing";
import { recordSecurityEvent } from "@/lib/audit";
import { authRateLimit, clientIp, clientKey, json, rateLimit, rateLimited, readJson } from "@/lib/http";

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
    const chain = String(body.chain || "solana").trim();
    const tx = String(body.signature || body.tx_signature || body.txid || body.tx || "").trim();
    const sender = String(body.sender || body.sender_wallet || body.wallet || "").trim();
    const challenge = await issuePaymentChallenge(user.id, chain, tx, sender);
    return json({ ok: true, ...challenge });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not start payment confirmation" }, 400);
  }
}
