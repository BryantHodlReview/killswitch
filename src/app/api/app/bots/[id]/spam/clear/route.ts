import { isUser, requireUser } from "@/lib/auth";
import { clearSpam } from "@/lib/engine";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { id } = await context.params;
  try {
    const status = await clearSpam(user.id, id);
    return json({ ok: true, status });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not clear spam" }, 400);
  }
}
