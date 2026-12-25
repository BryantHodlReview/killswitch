import { isUser, requireUser } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { getBotById, raiseAlert, type BotRow } from "@/lib/engine";
import { clientKey, json, rateLimit } from "@/lib/http";
import { nowSeconds } from "@/lib/ids";
import { evaluateWallet, snapshotWallet, type Chain } from "@/lib/wallet";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  if (!rateLimit(clientKey(request, `wallet:${user.id}`), 8, 60_000)) {
    return json({ error: "Wallet checks are limited to 8 per minute" }, 429);
  }
  const { id } = await context.params;
  const wallet = await sqlOne<Record<string, unknown>>("select * from wallets where id = $1 and user_id = $2", [
    id,
    user.id,
  ]);
  if (!wallet) return json({ error: "Unknown wallet" }, 404);
  try {
    const chain = String(wallet.chain) as Chain;
    const snapshot = await snapshotWallet(chain, String(wallet.address));
    const checks = evaluateWallet(snapshot, { maxOutflow: Number(wallet.max_outflow) });
    const result = { snapshot, checks, checked_at: nowSeconds() };
    await sql("update wallets set last_check_at = $1, last_result = $2 where id = $3 and user_id = $4", [
      result.checked_at,
      JSON.stringify(result),
      id,
      user.id,
    ]);
    const failed = checks.filter((c) => !c.passed);
    let alert = null;
    if (failed.length > 0) {
      let bot: BotRow | null = null;
      if (wallet.bot_id) bot = await getBotById(user.id, String(wallet.bot_id));
      if (!bot) {
        const first = await sqlOne<Record<string, unknown>>("select * from bots where user_id = $1 order by name limit 1", [
          user.id,
        ]);
        if (first) bot = await getBotById(user.id, String(first.id));
      }
      if (bot) {
        const severity = failed.some((c) => c.severity === "critical") ? "critical" : "warning";
        alert = await raiseAlert(
          bot,
          severity === "critical" ? "CRITICAL" : "WALLET",
          severity,
          `${wallet.chain} wallet ${String(wallet.address).slice(0, 10)}…: ${failed.map((c) => c.detail).join("; ")}`,
          `${bot.id}|WALLET|${id}`,
        );
        if (severity === "critical") {
          await sql("update bots set kill_switch = 'armed', kill_switch_reason = $1, kill_switch_at = $2 where id = $3", [
            failed[0].detail,
            nowSeconds(),
            bot.id,
          ]);
        }
      }
    }
    return json({ ...result, alert });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Wallet check failed" }, 502);
  }
}
