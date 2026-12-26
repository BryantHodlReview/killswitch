import { isUser, requireUser } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { getBotById } from "@/lib/engine";
import { json, readJson } from "@/lib/http";
import { newId, nowSeconds } from "@/lib/ids";
import { getAccountPlan, upgradeMessage } from "@/lib/plans";
import { DEFAULT_QES_HOT_CAP } from "@/lib/qes";
import { assertTrialWalletAvailable, recordTrialWallet, trialState } from "@/lib/trial";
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
    const qesHotCap = body.qes_hot_cap == null || body.qes_hot_cap === "" ? DEFAULT_QES_HOT_CAP : Number(body.qes_hot_cap);
    const err = validateWallet(chain, address);
    if (err) return json({ error: err }, 400);
    if (!Number.isFinite(maxOutflow) || maxOutflow < 0) return json({ error: "max_outflow must be a non-negative number" }, 400);
    if (!Number.isFinite(qesHotCap) || qesHotCap < 0) return json({ error: "qes_hot_cap must be a non-negative number" }, 400);
    const count = await sqlOne<{ c: number }>("select count(*)::int as c from wallets where user_id = $1", [user.id]);
    const plan = await getAccountPlan(user.id);
    const trial = await trialState(user.id);
    if (trial.expired) return json({ status: "TRIAL_EXPIRED", error: "TRIAL_EXPIRED — the 30-day free trial has ended. Upgrade to Pro or Max to keep monitoring active." }, 402);
    if (plan.id === "free") {
      const locked = await sqlOne<{ chain: string; address: string }>(
        "select chain, address from wallets where user_id = $1 order by created_at asc limit 1",
        [user.id],
      );
      if (locked && (locked.chain !== chain || locked.address !== address)) {
        return json({ error: "The trial wallet is locked for 30 days and cannot be swapped." }, 409);
      }
      await assertTrialWalletAvailable(chain, address);
    }
    if (Number(count?.c ?? 0) >= plan.wallets) return json({ error: upgradeMessage("wallet", plan.id) }, 400);
    let botId: string | null = null;
    if (body.bot_id) {
      const bot = await getBotById(user.id, String(body.bot_id));
      if (!bot) return json({ error: "Unknown bot" }, 404);
      botId = bot.id;
    }
    const id = newId();
    await sql(
      "insert into wallets (id, user_id, bot_id, chain, address, max_outflow, qes_hot_cap, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, user.id, botId, chain, address, maxOutflow, qesHotCap, nowSeconds()],
    );
    if (plan.id === "free") await recordTrialWallet(user.id, chain, address);
    return json({ id, chain, address, max_outflow: maxOutflow, qes_hot_cap: qesHotCap }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not add wallet" }, 400);
  }
}
