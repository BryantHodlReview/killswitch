import { isUser, requireUser } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { autoTripBot, loadAutoTripRules } from "@/lib/auto-trip-rules";
import { dispatchBotAlertChannels } from "@/lib/bot-alerts";
import { getBotById, raiseAlert, type BotRow } from "@/lib/engine";
import { clientKey, json, rateLimit } from "@/lib/http";
import { nowSeconds } from "@/lib/ids";
import { recordSecurityEvent } from "@/lib/audit";
import { detectDrainVelocity } from "@/lib/drain";
import { evaluateQes } from "@/lib/qes";
import { monitoringBlock } from "@/lib/trial";
import { evaluateWallet, isChain, snapshotWallet } from "@/lib/wallet";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const blocked = await monitoringBlock(user.id);
  if (blocked) return blocked;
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
    const chain = String(wallet.chain);
    if (!isChain(chain)) return json({ error: "Unsupported chain" }, 400);
    let previous: { snapshot?: { balance?: number }; qes?: { grade?: string } } | null = null;
    if (wallet.last_result) {
      try {
        previous = JSON.parse(String(wallet.last_result)) as {
          snapshot?: { balance?: number };
          qes?: { grade?: string };
        };
      } catch {
        previous = null;
      }
    }
    const snapshot = await snapshotWallet(chain, String(wallet.address));
    const qes = evaluateQes(snapshot, Number(wallet.qes_hot_cap ?? 1));
    let bot: BotRow | null = null;
    if (wallet.bot_id) bot = await getBotById(user.id, String(wallet.bot_id));
    if (!bot) {
      const first = await sqlOne<Record<string, unknown>>("select * from bots where user_id = $1 order by name limit 1", [
        user.id,
      ]);
      if (first) bot = await getBotById(user.id, String(first.id));
    }
    const rules = bot ? await loadAutoTripRules(user.id, bot.id) : null;
    const drainThresholdPct = rules?.drainVelocityThresholdPct ?? 35;
    const velocity = detectDrainVelocity(
      previous?.snapshot?.balance == null ? null : Number(previous.snapshot.balance),
      snapshot.balance,
      drainThresholdPct / 100,
    );
    if (previous?.qes?.grade && previous.qes.grade !== qes.grade) {
      await recordSecurityEvent(
        user.id,
        "QES_GRADE_CHANGE",
        `QES_GRADE_CHANGE ${previous.qes.grade} -> ${qes.grade}`,
        "warning",
      );
    }
    if (velocity.spiked) {
      await recordSecurityEvent(
        user.id,
        "DRAIN_VELOCITY_SPIKE",
        `DRAIN_VELOCITY_SPIKE drop=${(velocity.dropRatio * 100).toFixed(1)}%`,
      );
    }
    const checks = [
      ...evaluateWallet(snapshot, { maxOutflow: Number(wallet.max_outflow) }),
      {
        rule: "qes_hot_cap",
        observed: qes.balance,
        op: "<=" as const,
        threshold: qes.cap,
        severity: "critical" as const,
        detail: qes.detail,
        passed: qes.grade !== "HIGH",
      },
      {
        rule: "drain_velocity",
        observed: velocity.dropRatio,
        op: "<=" as const,
        threshold: drainThresholdPct / 100,
        severity: "critical" as const,
        detail: velocity.spiked
          ? `DRAIN_VELOCITY_SPIKE: native balance dropped ${(velocity.dropRatio * 100).toFixed(1)}%`
          : velocity.status === "PENDING"
            ? "Velocity radar pending a previous balance snapshot"
            : "Velocity radar stable",
        passed: !velocity.spiked,
      },
    ];
    const result = { snapshot, checks, qes, velocity, checked_at: nowSeconds() };
    await sql("update wallets set last_check_at = $1, last_result = $2 where id = $3 and user_id = $4", [
      result.checked_at,
      JSON.stringify(result),
      id,
      user.id,
    ]);
    const failed = checks.filter((c) => !c.passed);
    let alert = null;
    if (failed.length > 0) {
      if (bot) {
        const severity = failed.some((c) => c.severity === "critical") ? "critical" : "warning";
        alert = await raiseAlert(
          bot,
          severity === "critical" ? "CRITICAL" : "WALLET",
          severity,
          `${wallet.chain} wallet ${String(wallet.address).slice(0, 10)}…: ${failed.map((c) => c.detail).join("; ")}`,
          `${bot.id}|WALLET|${id}`,
        );
        if (velocity.spiked) {
          await dispatchBotAlertChannels(
            user.id,
            bot.id,
            bot.name,
            "DRAIN_VELOCITY_SPIKE",
            "critical",
            `DRAIN_VELOCITY_SPIKE drop=${(velocity.dropRatio * 100).toFixed(1)}% threshold=${drainThresholdPct}%`,
          );
        }
        const otherCritical = failed.some((c) => c.severity === "critical" && c.rule !== "drain_velocity");
        if (velocity.spiked && rules?.autoTripOnDrain) {
          await autoTripBot(
            user.id,
            bot.id,
            `DRAIN_VELOCITY_SPIKE drop=${(velocity.dropRatio * 100).toFixed(1)}% threshold=${drainThresholdPct}%`,
            "drain_velocity",
          );
        } else if (otherCritical || (severity === "critical" && !velocity.spiked)) {
          await sql("update bots set kill_switch = 'armed', kill_switch_reason = $1, kill_switch_at = $2 where id = $3", [
            failed[0].detail,
            nowSeconds(),
            bot.id,
          ]);
          await recordSecurityEvent(user.id, "KILLSWITCH_TRIGGERED", `KILLSWITCH_TRIGGERED wallet check`);
          await dispatchBotAlertChannels(user.id, bot.id, bot.name, "KILLSWITCH", "critical", failed[0].detail);
        }
      }
    } else if (velocity.spiked && bot) {
      await dispatchBotAlertChannels(
        user.id,
        bot.id,
        bot.name,
        "DRAIN_VELOCITY_SPIKE",
        "critical",
        `DRAIN_VELOCITY_SPIKE drop=${(velocity.dropRatio * 100).toFixed(1)}% threshold=${drainThresholdPct}%`,
      );
    }
    return json({ ...result, alert });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Wallet check failed" }, 502);
  }
}
