import { createSession, createUser, cookieSecure, sessionCookie } from "@/lib/auth";
import { recordSecurityEvent } from "@/lib/audit";
import { authRateLimit, clientIp, json, rateLimit, rateLimited, readJson } from "@/lib/http";
import { assertTrialEmailAvailable } from "@/lib/trial";
import { normalizeEmail } from "@/lib/validate";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!rateLimit(`signup:ip:${ip}`, authRateLimit(), 60_000)) {
    await recordSecurityEvent(null, "AUTH_RATE_LIMITED", `AUTH_RATE_LIMITED signup ip=${ip}`);
    return rateLimited();
  }
  try {
    const body = await readJson(request);
    const email = normalizeEmail(String(body.email || ""));
    if (!rateLimit(`signup:${email || "missing"}`, 8, 60_000)) {
      return json({ error: "Too many signup attempts" }, 429);
    }
    if (body.acceptedRequirements !== true) {
      return json({ error: "Accept the Requirements & Restrictions to start a trial" }, 400);
    }
    await assertTrialEmailAvailable(email);
    const user = await createUser(String(body.email || ""), String(body.password || ""));
    const token = await createSession(user.id);
    return json(
      { ok: true, user: { email: user.email } },
      201,
      { "Set-Cookie": sessionCookie(token, cookieSecure(request)) },
    );
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Signup failed" }, 400);
  }
}
