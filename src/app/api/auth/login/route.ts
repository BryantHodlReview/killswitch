import { authenticate, cookieSecure, createSession, sessionCookie } from "@/lib/auth";
import { recordSecurityEvent } from "@/lib/audit";
import { sqlOne } from "@/lib/db";
import { authRateLimit, clientIp, json, rateLimit, rateLimited, readJson } from "@/lib/http";
import { normalizeEmail } from "@/lib/validate";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!rateLimit(`login:ip:${ip}`, authRateLimit(), 60_000)) {
    await recordSecurityEvent(null, "AUTH_RATE_LIMITED", `AUTH_RATE_LIMITED login ip=${ip}`);
    return rateLimited();
  }
  try {
    const body = await readJson(request);
    const email = normalizeEmail(String(body.email || ""));
    if (!rateLimit(`login:${email || "missing"}`, 12, 60_000)) {
      const user = email ? await sqlOne<{ id: string }>("select id from users where email = $1", [email]) : null;
      await recordSecurityEvent(user?.id ?? null, "AUTH_RATE_LIMITED", `AUTH_RATE_LIMITED login email`);
      return rateLimited();
    }
    const user = await authenticate(String(body.email || ""), String(body.password || ""));
    if (!user) return json({ error: "Invalid email or password" }, 401);
    const token = await createSession(user.id);
    return json(
      { ok: true, user: { email: user.email, is_demo: user.is_demo } },
      200,
      { "Set-Cookie": sessionCookie(token, cookieSecure(request)) },
    );
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Login failed" }, 400);
  }
}
