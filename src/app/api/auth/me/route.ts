import { isUser, requireUser } from "@/lib/auth";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  return json({ user: { email: user.email, is_demo: user.is_demo } });
}
