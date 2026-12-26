import { isUser, requireUser } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson } from "@/lib/http";
import { getAccountPlan } from "@/lib/plans";

export const runtime = "nodejs";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { id } = await context.params;
  const row = await sqlOne("select id from wallets where id = $1 and user_id = $2", [id, user.id]);
  if (!row) return json({ error: "Unknown wallet" }, 404);
  try {
    const body = await readJson(request);
    const qesHotCap = Number(body.qes_hot_cap);
    if (!Number.isFinite(qesHotCap) || qesHotCap < 0) return json({ error: "qes_hot_cap must be a non-negative number" }, 400);
    await sql("update wallets set qes_hot_cap = $1 where id = $2 and user_id = $3", [qesHotCap, id, user.id]);
    return json({ ok: true, qes_hot_cap: qesHotCap });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not update wallet" }, 400);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const { id } = await context.params;
  const row = await sqlOne("select id from wallets where id = $1 and user_id = $2", [id, user.id]);
  if (!row) return json({ error: "Unknown wallet" }, 404);
  const plan = await getAccountPlan(user.id);
  if (plan.id === "free") {
    return json({ error: "The trial wallet is locked for 30 days and cannot be removed or swapped." }, 409);
  }
  await sql("delete from wallets where id = $1 and user_id = $2", [id, user.id]);
  return json({ ok: true });
}
