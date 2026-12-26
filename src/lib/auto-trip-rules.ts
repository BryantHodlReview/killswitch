import { appendAudit, recordSecurityEvent } from "./audit";
import { dispatchBotAlertChannels } from "./bot-alerts";
import { sql, sqlOne } from "./db";
import { sendKillSwitch } from "./dispatcher";
import { nowSeconds } from "./ids";

export const DEFAULT_HEARTBEAT_TIMEOUT_SEC = 300;
export const DEFAULT_DRAIN_VELOCITY_THRESHOLD_PCT = 35;

export type AutoTripRules = {
  heartbeatTimeoutSec: number;
  drainVelocityThresholdPct: number;
  autoTripOnStale: boolean;
  autoTripOnDrain: boolean;
  autoTripOnThreatGraphCritical: boolean;
};

function asBool(value: unknown, fallback: boolean): boolean {
  if (value == null) return fallback;
  if (value === true || value === "t" || value === "true" || value === 1 || value === "1") return true;
  if (value === false || value === "f" || value === "false" || value === 0 || value === "0") return false;
  return fallback;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampPct(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pick(body: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(body, key)) return body[key];
  }
  return undefined;
}

export function defaultAutoTripRules(timeoutS = DEFAULT_HEARTBEAT_TIMEOUT_SEC): AutoTripRules {
  return {
    heartbeatTimeoutSec: Number.isFinite(timeoutS) ? timeoutS : DEFAULT_HEARTBEAT_TIMEOUT_SEC,
    drainVelocityThresholdPct: DEFAULT_DRAIN_VELOCITY_THRESHOLD_PCT,
    autoTripOnStale: false,
    autoTripOnDrain: true,
    autoTripOnThreatGraphCritical: false,
  };
}

export function clampAutoTripRules(input: Record<string, unknown>, current: AutoTripRules): AutoTripRules {
  const heartbeat = pick(input, "heartbeatTimeoutSec", "heartbeat_timeout_sec");
  const drain = pick(input, "drainVelocityThresholdPct", "drain_velocity_threshold_pct");
  const stale = pick(input, "autoTripOnStale", "auto_trip_on_stale");
  const drainTrip = pick(input, "autoTripOnDrain", "auto_trip_on_drain");
  const threat = pick(input, "autoTripOnThreatGraphCritical", "auto_trip_on_threat_graph_critical");
  return {
    heartbeatTimeoutSec:
      heartbeat === undefined ? current.heartbeatTimeoutSec : clampInt(heartbeat, current.heartbeatTimeoutSec, 30, 86400),
    drainVelocityThresholdPct:
      drain === undefined
        ? current.drainVelocityThresholdPct
        : clampPct(drain, current.drainVelocityThresholdPct, 5, 90),
    autoTripOnStale: stale === undefined ? current.autoTripOnStale : asBool(stale, current.autoTripOnStale),
    autoTripOnDrain: drainTrip === undefined ? current.autoTripOnDrain : asBool(drainTrip, current.autoTripOnDrain),
    autoTripOnThreatGraphCritical:
      threat === undefined ? current.autoTripOnThreatGraphCritical : asBool(threat, current.autoTripOnThreatGraphCritical),
  };
}

export async function loadAutoTripRules(userId: string, botId: string): Promise<AutoTripRules | null> {
  const row = await sqlOne<Record<string, unknown>>(
    `select timeout_s, drain_velocity_threshold_pct, auto_trip_on_stale, auto_trip_on_drain, auto_trip_on_threat_graph_critical
     from bots where id = $1 and user_id = $2`,
    [botId, userId],
  );
  if (!row) return null;
  const timeout = Number(row.timeout_s);
  return {
    heartbeatTimeoutSec: Number.isFinite(timeout) ? timeout : DEFAULT_HEARTBEAT_TIMEOUT_SEC,
    drainVelocityThresholdPct: clampPct(
      row.drain_velocity_threshold_pct,
      DEFAULT_DRAIN_VELOCITY_THRESHOLD_PCT,
      5,
      90,
    ),
    autoTripOnStale: asBool(row.auto_trip_on_stale, false),
    autoTripOnDrain: asBool(row.auto_trip_on_drain, true),
    autoTripOnThreatGraphCritical: asBool(row.auto_trip_on_threat_graph_critical, false),
  };
}

export async function saveAutoTripRules(
  userId: string,
  botId: string,
  body: Record<string, unknown>,
): Promise<AutoTripRules> {
  const current = await loadAutoTripRules(userId, botId);
  if (!current) throw new Error("Unknown bot");
  const next = clampAutoTripRules(body, current);
  await sql(
    `update bots
     set timeout_s = $1,
         drain_velocity_threshold_pct = $2,
         auto_trip_on_stale = $3,
         auto_trip_on_drain = $4,
         auto_trip_on_threat_graph_critical = $5
     where id = $6 and user_id = $7`,
    [
      next.heartbeatTimeoutSec,
      next.drainVelocityThresholdPct,
      next.autoTripOnStale,
      next.autoTripOnDrain,
      next.autoTripOnThreatGraphCritical,
      botId,
      userId,
    ],
  );
  await appendAudit(
    userId,
    "AUTO_TRIP_RULES_UPDATED",
    `AUTO_TRIP_RULES_UPDATED bot=${botId} heartbeat=${next.heartbeatTimeoutSec} drain=${next.drainVelocityThresholdPct} stale=${next.autoTripOnStale} drainTrip=${next.autoTripOnDrain} threat=${next.autoTripOnThreatGraphCritical}`,
  );
  return next;
}

async function loadKillSwitchSettings(userId: string): Promise<{
  kill_switch_url: string | null;
  kill_switch_secret: string | null;
}> {
  const row = await sqlOne<Record<string, unknown>>(
    "select kill_switch_url, kill_switch_secret from user_settings where user_id = $1",
    [userId],
  );
  return {
    kill_switch_url: (row?.kill_switch_url as string | null) ?? null,
    kill_switch_secret: (row?.kill_switch_secret as string | null) ?? null,
  };
}

export async function autoTripBot(
  userId: string,
  botId: string,
  reason: string,
  rule: string,
): Promise<{ paused: boolean; killSwitch: string }> {
  const bot = await sqlOne<{ id: string; name: string; defense_paused: unknown }>(
    "select id, name, defense_paused from bots where id = $1 and user_id = $2",
    [botId, userId],
  );
  if (!bot) throw new Error("Unknown bot");
  const alreadyPaused = asBool(bot.defense_paused, false);
  await sql(
    `update bots
     set defense_paused = true,
         status = 'paused',
         kill_switch = 'armed',
         kill_switch_reason = $1,
         kill_switch_at = $2
     where id = $3 and user_id = $4`,
    [reason.slice(0, 400), nowSeconds(), botId, userId],
  );
  if (!alreadyPaused) {
    await recordSecurityEvent(userId, "KILLSWITCH_TRIGGERED", `KILLSWITCH_TRIGGERED bot=${bot.name}`);
  }
  const settings = await loadKillSwitchSettings(userId);
  await sendKillSwitch(settings, bot.name, reason);
  await dispatchBotAlertChannels(userId, botId, bot.name, "KILLSWITCH", "critical", reason);
  await appendAudit(
    userId,
    "AUTO_TRIP_FIRED",
    `AUTO_TRIP_FIRED bot=${bot.name} rule=${rule} reason=${reason.slice(0, 160)}`,
  );
  return { paused: true, killSwitch: "armed" };
}
