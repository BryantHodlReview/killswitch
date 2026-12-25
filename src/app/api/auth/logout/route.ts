import { SESSION_COOKIE, clearSessionCookie, cookieSecure, destroySession, readCookie } from "@/lib/auth";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  await destroySession(readCookie(request, SESSION_COOKIE));
  return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie(cookieSecure(request)) });
}
