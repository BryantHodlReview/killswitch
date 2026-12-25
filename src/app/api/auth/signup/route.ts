import { createSession, createUser, cookieSecure, sessionCookie } from "@/lib/auth";
import { clientKey, json, rateLimit, readJson } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!rateLimit(clientKey(request, "signup"), 8, 60_000)) {
    return json({ error: "Too many signup attempts" }, 429);
  }
  try {
    const body = await readJson(request);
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
