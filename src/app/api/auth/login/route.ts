import { authenticate, cookieSecure, createSession, sessionCookie } from "@/lib/auth";
import { clientKey, json, rateLimit, readJson } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!rateLimit(clientKey(request, "login"), 12, 60_000)) {
    return json({ error: "Too many login attempts" }, 429);
  }
  try {
    const body = await readJson(request);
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
