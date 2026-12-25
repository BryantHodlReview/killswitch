import { isUser, requireUser } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { id } = await context.params;
  const row = await sqlOne("select id from wallets where id = $1 and user_id = $2", [id, user.id]);
  if (!row) return json({ error: "Unknown wallet" }, 404);
  await sql("delete from wallets where id = $1 and user_id = $2", [id, user.id]);
  return json({ ok: true });
}
