import { isUser, requireUser } from "@/lib/auth";
import { dashboardData } from "@/lib/engine";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  return json(await dashboardData(user.id, user.is_demo));
}
