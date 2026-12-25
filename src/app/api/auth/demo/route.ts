import { cookieSecure, createSession, createUser, sessionCookie } from "@/lib/auth";
import { seedDemoBots } from "@/lib/engine";
import { clientKey, json, rateLimit } from "@/lib/http";
import { randomToken } from "@/lib/ids";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!rateLimit(clientKey(request, "demo"), 10, 60_000)) {
    return json({ error: "Too many demo sessions" }, 429);
  }
  const email = `demo-${randomToken(8)}@killswitch.local`;
  const password = randomToken(16);
  const user = await createUser(email, password, true);
  await seedDemoBots(user.id);
  const token = await createSession(user.id);
  return json(
    { ok: true, user: { email: user.email, is_demo: true } },
    200,
    { "Set-Cookie": sessionCookie(token, cookieSecure(request)) },
  );
}
