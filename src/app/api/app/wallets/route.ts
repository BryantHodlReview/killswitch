import { isUser, requireUser } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { getBotById } from "@/lib/engine";
import { json, readJson } from "@/lib/http";
import { newId, nowSeconds } from "@/lib/ids";
import { MAX_WALLETS } from "@/lib/validate";
import { validateWallet } from "@/lib/wallet";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  try {
    const body = await readJson(request);
    const chain = String(body.chain || "").toLowerCase();
    const address = String(body.address || "").trim();
    const maxOutflow = Number(body.max_outflow);
    const err = validateWallet(chain, address);
    if (err) return json({ error: err }, 400);
    if (!Number.isFinite(maxOutflow) || maxOutflow < 0) return json({ error: "max_outflow must be a non-negative number" }, 400);
    const count = await sqlOne<{ c: number }>("select count(*)::int as c from wallets where user_id = $1", [user.id]);
    if (Number(count?.c ?? 0) >= MAX_WALLETS) return json({ error: `You can watch up to ${MAX_WALLETS} wallets` }, 400);
    let botId: string | null = null;
    if (body.bot_id) {
      const bot = await getBotById(user.id, String(body.bot_id));
      if (!bot) return json({ error: "Unknown bot" }, 404);
      botId = bot.id;
    }
    const id = newId();
    await sql(
      "insert into wallets (id, user_id, bot_id, chain, address, max_outflow, created_at) values ($1,$2,$3,$4,$5,$6,$7)",
      [id, user.id, botId, chain, address, maxOutflow, nowSeconds()],
    );
    return json({ id, chain, address, max_outflow: maxOutflow }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not add wallet" }, 400);
  }
}
