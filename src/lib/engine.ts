import { createHash } from "node:crypto";
import { sql, sqlOne } from "./db";
import { sendAlert, sendKillSwitch, type Delivery, type DispatchSettings } from "./dispatcher";
import { newId, nowSeconds, randomToken, sha256Hex } from "./ids";
import { evaluateRule, type RuleCheck, type RuleResult } from "./rules";
import { recordSecurityEvent } from "./audit";
import { autoTripBot, loadAutoTripRules } from "./auto-trip-rules";
import { dispatchBotAlertChannels } from "./bot-alerts";
import { getAccountPlan, upgradeMessage } from "./plans";
import { trialState } from "./trial";
import { MAX_RULES, clampNumber, validateBotName } from "./validate";

export type BotRow = {
  id: string;
  user_id: string;
  name: string;
  label: string | null;
  token: string;
  token_hash: string;
  timeout_s: number;
  spam_window_s: number;
  spam_threshold: number;
  expect_heartbeats: boolean;
  reported_status: string | null;
  reported_message: string | null;
  last_heartbeat: number | null;
  registered_at: number;
  spam_active: boolean;
  kill_switch: string;
  kill_switch_reason: string | null;
  kill_switch_at: number | null;
  status: string;
  sharing_paused: boolean;
  threat_paused: boolean;
  defense_paused: boolean;
};

export type SettingsRow = DispatchSettings & {
  user_id: string;
  alert_cooldown_s: number;
};

type Clock = () => number;

let clock: Clock = nowSeconds;

export function setClock(next: Clock | null): void {
  clock = next ?? nowSeconds;
}

function now(): number {
  return clock();
}

function asBool(v: unknown): boolean {
  return v === true || v === "t" || v === "true" || v === 1;
}

function mapBot(row: Record<string, unknown>): BotRow {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    name: String(row.name),
    label: (row.label as string | null) ?? null,
    token: String(row.token),
    token_hash: String(row.token_hash),
    timeout_s: Number(row.timeout_s),
    spam_window_s: Number(row.spam_window_s),
    spam_threshold: Number(row.spam_threshold),
    expect_heartbeats: asBool(row.expect_heartbeats),
    reported_status: (row.reported_status as string | null) ?? null,
    reported_message: (row.reported_message as string | null) ?? null,
    last_heartbeat: row.last_heartbeat == null ? null : Number(row.last_heartbeat),
    registered_at: Number(row.registered_at),
    spam_active: asBool(row.spam_active),
    kill_switch: String(row.kill_switch),
    kill_switch_reason: (row.kill_switch_reason as string | null) ?? null,
    kill_switch_at: row.kill_switch_at == null ? null : Number(row.kill_switch_at),
    status: String(row.status),
    sharing_paused: asBool(row.sharing_paused),
    threat_paused: asBool(row.threat_paused),
    defense_paused: asBool(row.defense_paused),
  };
}

export async function getSettings(userId: string): Promise<SettingsRow> {
  const row = await sqlOne<Record<string, unknown>>("select * from user_settings where user_id = $1", [userId]);
  if (!row) {
    const secret = randomToken(32);
    await sql(
      "insert into user_settings (user_id, kill_switch_secret, alert_format, alert_cooldown_s) values ($1,$2,'generic',900)",
      [userId, secret],
    );
    return {
      user_id: userId,
      alert_webhook_url: null,
      alert_format: "generic",
      telegram_chat_id: null,
      kill_switch_url: null,
      kill_switch_secret: secret,
      alert_cooldown_s: 900,
    };
  }
  return {
    user_id: userId,
    alert_webhook_url: (row.alert_webhook_url as string | null) ?? null,
    alert_format: String(row.alert_format || "generic"),
    telegram_chat_id: (row.telegram_chat_id as string | null) ?? null,
    kill_switch_url: (row.kill_switch_url as string | null) ?? null,
    kill_switch_secret: String(row.kill_switch_secret),
    alert_cooldown_s: Number(row.alert_cooldown_s || 900),
  };
}

export async function getBotById(userId: string, botId: string): Promise<BotRow | null> {
  const row = await sqlOne<Record<string, unknown>>("select * from bots where id = $1 and user_id = $2", [botId, userId]);
  return row ? mapBot(row) : null;
}

export async function getBotByToken(token: string): Promise<BotRow | null> {
  if (!token) return null;
  const row = await sqlOne<Record<string, unknown>>("select * from bots where token_hash = $1", [sha256Hex(token)]);
  return row ? mapBot(row) : null;
}

export async function countBots(userId: string): Promise<number> {
  const row = await sqlOne<{ c: string | number }>("select count(*)::int as c from bots where user_id = $1", [userId]);
  return Number(row?.c ?? 0);
}

export type RuleInput = {
  rule: string;
  op?: string;
  threshold?: string;
  expect?: string;
  severity?: string;
};

export async function createBot(
  userId: string,
  input: {
    name: string;
    label?: string;
    timeout_s?: number;
    spam_window_s?: number;
    spam_threshold?: number;
    rules?: RuleInput[];
  },
): Promise<{ bot: BotRow; token: string }> {
  const nameErr = validateBotName(input.name);
  if (nameErr) throw new Error(nameErr);
  const existing = await sqlOne("select id from bots where user_id = $1 and name = $2", [userId, input.name]);
  if (existing) throw new Error("A bot with that name already exists");
  const count = await countBots(userId);
  const plan = await getAccountPlan(userId);
  if (count >= plan.bots) {
    throw new Error(upgradeMessage("bot", plan.id));
  }
  const token = `ks_${randomToken(24)}`;
  const id = newId();
  const registered = now();
  await sql(
    `insert into bots (id, user_id, name, label, token, token_hash, timeout_s, spam_window_s, spam_threshold, registered_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      id,
      userId,
      input.name,
      input.label?.trim() || input.name,
      token,
      sha256Hex(token),
      clampNumber(input.timeout_s, 300, 15, 86400),
      clampNumber(input.spam_window_s, 600, 30, 86400),
      clampNumber(input.spam_threshold, 3, 2, 50),
      registered,
    ],
  );
  const rules = (input.rules || []).slice(0, MAX_RULES);
  for (const rule of rules) {
    if (!rule.rule?.trim()) continue;
    await sql(
      "insert into bot_rules (id, bot_id, rule, op, threshold, expect, severity) values ($1,$2,$3,$4,$5,$6,$7)",
      [
        newId(),
        id,
        rule.rule.trim().slice(0, 80),
        rule.op || null,
        rule.threshold ?? null,
        rule.expect ?? null,
        rule.severity === "critical" ? "critical" : "warning",
      ],
    );
  }
  const bot = await getBotById(userId, id);
  if (!bot) throw new Error("Failed to create bot");
  await recompute(bot.id);
  return { bot: (await getBotById(userId, id))!, token };
}

export async function updateBot(
  userId: string,
  botId: string,
  input: { label?: string; timeout_s?: number; spam_window_s?: number; spam_threshold?: number; rules?: RuleInput[] },
): Promise<BotRow> {
  const bot = await getBotById(userId, botId);
  if (!bot) throw new Error("Unknown bot");
  await sql(
    "update bots set label = $1, timeout_s = $2, spam_window_s = $3, spam_threshold = $4 where id = $5 and user_id = $6",
    [
      input.label?.trim() || bot.label,
      clampNumber(input.timeout_s ?? bot.timeout_s, bot.timeout_s, 15, 86400),
      clampNumber(input.spam_window_s ?? bot.spam_window_s, bot.spam_window_s, 30, 86400),
      clampNumber(input.spam_threshold ?? bot.spam_threshold, bot.spam_threshold, 2, 50),
      botId,
      userId,
    ],
  );
  if (input.rules) {
    await sql("delete from bot_rules where bot_id = $1", [botId]);
    for (const rule of input.rules.slice(0, MAX_RULES)) {
      if (!rule.rule?.trim()) continue;
      await sql(
        "insert into bot_rules (id, bot_id, rule, op, threshold, expect, severity) values ($1,$2,$3,$4,$5,$6,$7)",
        [
          newId(),
          botId,
          rule.rule.trim().slice(0, 80),
          rule.op || null,
          rule.threshold ?? null,
          rule.expect ?? null,
          rule.severity === "critical" ? "critical" : "warning",
        ],
      );
    }
  }
  await recompute(botId);
  return (await getBotById(userId, botId))!;
}

export async function deleteBot(userId: string, botId: string): Promise<void> {
  const bot = await getBotById(userId, botId);
  if (!bot) throw new Error("Unknown bot");
  await sql("delete from heartbeats where bot_id = $1", [botId]);
  await sql("delete from events where bot_id = $1", [botId]);
  await sql("delete from rule_results where bot_id = $1", [botId]);
  await sql("delete from bot_rules where bot_id = $1", [botId]);
  await sql("update wallets set bot_id = null where bot_id = $1 and user_id = $2", [botId, userId]);
  await sql("delete from alerts where bot_id = $1 and user_id = $2", [botId, userId]);
  await sql("delete from bot_alert_channels where bot_id = $1 and user_id = $2", [botId, userId]);
  await sql("delete from bots where id = $1 and user_id = $2", [botId, userId]);
}

async function configuredRules(botId: string): Promise<RuleCheck[]> {
  const rows = await sql<Record<string, unknown>>("select * from bot_rules where bot_id = $1", [botId]);
  return rows.map((r) => ({
    rule: String(r.rule),
    op: (r.op as string | undefined) || undefined,
    threshold: r.threshold ?? undefined,
    expect: r.expect ?? undefined,
    severity: String(r.severity || "warning"),
  }));
}

export async function raiseAlert(
  bot: BotRow,
  kind: string,
  severity: string,
  message: string,
  dedupKey?: string,
  opts: { dispatch?: boolean; force?: boolean } = {},
): Promise<Record<string, unknown>> {
  const ts = now();
  const key = dedupKey || `${bot.id}|${kind}`;
  const settings = await getSettings(bot.user_id);
  const plan = await getAccountPlan(bot.user_id, ts);
  const cooldown = plan.priorityAlerts ? plan.alertCooldownS : settings.alert_cooldown_s;
  const prev = await sqlOne<{ ts: number }>(
    "select ts from alerts where dedup_key = $1 and suppressed = false order by ts desc limit 1",
    [key],
  );
  const suppressed = !opts.force && Boolean(prev && ts - Number(prev.ts) < cooldown);
  const id = newId();
  await sql(
    `insert into alerts (id, user_id, bot_id, bot_name, ts, kind, severity, message, dedup_key, suppressed)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, bot.user_id, bot.id, bot.name, ts, kind, severity, message, key, suppressed],
  );
  const result: Record<string, unknown> = {
    id,
    bot: bot.name,
    kind,
    severity,
    message,
    suppressed,
    ts,
    deliveries: [] as Delivery[],
  };
  const dispatch = opts.dispatch !== false;
  if (!suppressed && dispatch) {
    const deliveries = await sendAlert(settings, { id, bot: bot.name, kind, severity, message, ts });
    result.deliveries = deliveries;
    await sql("update alerts set delivered = $1, delivery = $2 where id = $3", [
      deliveries.some((d) => d.ok),
      JSON.stringify(deliveries),
      id,
    ]);
    if (kind === "CRITICAL") {
      if (plan.signedKillSwitch) {
        result.kill_switch_delivery = await sendKillSwitch(settings, bot.name, message, id);
      } else {
        result.kill_switch_delivery = {
          channel: "kill-switch",
          ok: false,
          skipped: upgradeMessage("kill-switch", plan.id),
        };
      }
    }
  }
  return result;
}

export async function armKillSwitch(botId: string, reason: string): Promise<void> {
  await sql("update bots set kill_switch = 'armed', kill_switch_reason = $1, kill_switch_at = $2 where id = $3", [
    reason,
    now(),
    botId,
  ]);
  const bot = await sqlOne<{ user_id: string; name: string }>("select user_id, name from bots where id = $1", [botId]);
  if (bot) {
    await recordSecurityEvent(bot.user_id, "KILLSWITCH_TRIGGERED", `KILLSWITCH_TRIGGERED bot=${bot.name}`);
    await dispatchBotAlertChannels(bot.user_id, botId, bot.name, "KILLSWITCH", "critical", reason);
  }
}

export async function resetKillSwitch(userId: string, botId: string): Promise<void> {
  const bot = await getBotById(userId, botId);
  if (!bot) throw new Error("Unknown bot");
  await sql(
    "update bots set kill_switch = 'disarmed', kill_switch_reason = null, kill_switch_at = null, threat_paused = false, defense_paused = false where id = $1 and user_id = $2",
    [botId, userId],
  );
  await recompute(botId, false);
}

async function latestFailedRules(botId: string): Promise<number> {
  const row = await sqlOne<{ c: number }>(
    `select count(*)::int as c from rule_results r
     where bot_id = $1 and passed = false
       and ts = (select max(ts) from rule_results where bot_id = $1 and rule = r.rule)`,
    [botId],
  );
  return Number(row?.c ?? 0);
}

export async function computeStatus(bot: BotRow): Promise<string> {
  if (bot.sharing_paused || bot.threat_paused || bot.defense_paused) return "paused";
  const t = now();
  const stale = bot.expect_heartbeats && t - (bot.last_heartbeat || bot.registered_at) > bot.timeout_s;
  if (stale || bot.reported_status === "down") return "down";
  if (bot.last_heartbeat == null && bot.expect_heartbeats) return "pending";
  const fails = await latestFailedRules(bot.id);
  if (fails || bot.spam_active || bot.reported_status === "warning") return "warning";
  return "green";
}

export async function recompute(botId: string, allowAlerts = true): Promise<string | null> {
  const row = await sqlOne<Record<string, unknown>>("select * from bots where id = $1", [botId]);
  if (!row) return null;
  const bot = mapBot(row);
  const trial = await trialState(bot.user_id);
  if (trial.expired) {
    if (bot.status !== "paused") await sql("update bots set status = 'paused' where id = $1", [botId]);
    return "paused";
  }
  const next = await computeStatus(bot);
  if (next !== bot.status) {
    await sql("update bots set status = $1 where id = $2", [next, botId]);
  }
  if (allowAlerts && next === "down" && bot.status !== "down") {
    const ref = bot.last_heartbeat || bot.registered_at;
    const age = now() - ref;
    const why =
      bot.reported_status === "down"
        ? "reported down by probe"
        : `no heartbeat for ${age.toFixed(0)}s (timeout ${bot.timeout_s.toFixed(0)}s)`;
    await raiseAlert(bot, "DOWN", "critical", `${bot.name} is DOWN: ${why}`);
    await dispatchBotAlertChannels(bot.user_id, bot.id, bot.name, "DOWN", "critical", `${bot.name} is DOWN: ${why}`);
    const rules = await loadAutoTripRules(bot.user_id, bot.id);
    if (rules?.autoTripOnStale && bot.reported_status !== "down") {
      await autoTripBot(bot.user_id, bot.id, `${bot.name} auto-tripped: ${why}`, "heartbeat_stale");
      return "paused";
    }
  }
  return next;
}

export async function sweepUser(userId: string): Promise<void> {
  const rows = await sql<{ id: string }>("select id from bots where user_id = $1", [userId]);
  for (const row of rows) await recompute(row.id);
}

function mergeChecks(configured: RuleCheck[], incoming: RuleCheck[]): RuleCheck[] {
  if (configured.length === 0) return incoming;
  const byName = new Map(incoming.map((c) => [String(c.rule || c.name || ""), c]));
  const merged: RuleCheck[] = [];
  for (const rule of configured) {
    const hit = byName.get(String(rule.rule));
    if (hit) {
      merged.push({ ...rule, ...hit, rule: rule.rule, severity: hit.severity || rule.severity });
      byName.delete(String(rule.rule));
    }
  }
  for (const leftover of byName.values()) merged.push(leftover);
  return merged;
}

export async function reportChecks(bot: BotRow, checks: RuleCheck[], recomputeAfter = true) {
  const ts = now();
  const results: RuleResult[] = [];
  for (const check of checks.slice(0, 50)) {
    const r = evaluateRule(check);
    await sql(
      `insert into rule_results (id, bot_id, ts, rule, severity, passed, observed, expected, detail)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        newId(),
        bot.id,
        ts,
        r.rule,
        r.severity,
        r.passed,
        JSON.stringify(r.observed),
        JSON.stringify(r.expected),
        r.detail,
      ],
    );
    results.push(r);
  }
  const alerts = [];
  for (const r of results) {
    if (r.passed) continue;
    let msg =
      `${bot.name}: rule '${r.rule}' FAILED (observed=${JSON.stringify(r.observed)}, ` +
      (r.op === "probe" ? "expected pass" : `expected ${r.op} ${JSON.stringify(r.expected)}`) +
      ")";
    if (r.detail) msg += ` - ${r.detail}`;
    if (r.severity === "critical") {
      await armKillSwitch(bot.id, msg);
      alerts.push(await raiseAlert(bot, "CRITICAL", "critical", msg, `${bot.id}|CRITICAL|${r.rule}`));
    } else {
      alerts.push(await raiseAlert(bot, "RULE_FAIL", r.severity, msg, `${bot.id}|RULE_FAIL|${r.rule}`));
    }
  }
  const status = recomputeAfter ? await recompute(bot.id) : null;
  return { results, alerts, status, failed: results.filter((r) => !r.passed).length };
}

export async function heartbeat(
  bot: BotRow,
  input: {
    status?: string;
    message?: string;
    source?: string;
    checks?: RuleCheck[];
    instance_id?: string;
    host_fingerprint?: string;
    source_ip?: string;
  },
) {
  const ts = now();
  let reported: string | null = null;
  if (input.status) {
    const s = String(input.status).toLowerCase();
    reported =
      { ok: "ok", green: "ok", pass: "ok", warning: "warning", warn: "warning", down: "down", fail: "down", critical: "warning" }[
        s
      ] || "ok";
  }
  await sql(
    "insert into heartbeats (id, bot_id, ts, status, message, source, instance_id, host_fingerprint, source_ip) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [
      newId(),
      bot.id,
      ts,
      reported,
      input.message ?? null,
      input.source ?? null,
      input.instance_id ?? null,
      input.host_fingerprint ?? null,
      input.source_ip ?? null,
    ],
  );
  await sql(
    "update bots set last_heartbeat = $1, reported_status = coalesce($2, reported_status), reported_message = $3 where id = $4",
    [ts, reported, input.message ?? null, bot.id],
  );
  const out: Record<string, unknown> = { bot: bot.name, accepted: true };
  const configured = await configuredRules(bot.id);
  const incoming = input.checks || [];
  if (incoming.length > 0) {
    const checks = mergeChecks(configured, incoming);
    out.checks = await reportChecks({ ...bot, last_heartbeat: ts, reported_status: reported }, checks, false);
  }
  out.status = await recompute(bot.id);
  const fresh = await sqlOne<Record<string, unknown>>("select kill_switch, status from bots where id = $1", [bot.id]);
  out.kill_switch = fresh?.kill_switch;
  return out;
}

export async function event(
  bot: BotRow,
  input: { kind?: string; message?: string; fingerprint?: string },
) {
  const ts = now();
  const kind = input.kind || "event";
  const message = input.message || "";
  const fp = input.fingerprint || createHash("sha256").update(`${kind}|${message}`).digest("hex").slice(0, 16);
  await sql("insert into events (id, bot_id, ts, kind, message, fingerprint) values ($1,$2,$3,$4,$5,$6)", [
    newId(),
    bot.id,
    ts,
    kind,
    message,
    fp,
  ]);
  const countRow = await sqlOne<{ c: number }>(
    "select count(*)::int as c from events where bot_id = $1 and fingerprint = $2 and ts >= $3",
    [bot.id, fp, ts - bot.spam_window_s],
  );
  const n = Number(countRow?.c ?? 0);
  const out: Record<string, unknown> = { bot: bot.name, fingerprint: fp, repeats_in_window: n, spam: false };
  if (n >= bot.spam_threshold) {
    out.spam = true;
    await sql("update bots set spam_active = true where id = $1", [bot.id]);
    out.alert = await raiseAlert(
      bot,
      "SPAM",
      "warning",
      `${bot.name}: duplicate-alert spam - same event repeated ${n}x within ${bot.spam_window_s.toFixed(0)}s: ${message.slice(0, 160)}`,
      `${bot.id}|SPAM|${fp}`,
    );
  }
  out.status = await recompute(bot.id);
  return out;
}

export async function clearSpam(userId: string, botId: string): Promise<string | null> {
  const bot = await getBotById(userId, botId);
  if (!bot) throw new Error("Unknown bot");
  await sql("update bots set spam_active = false where id = $1", [botId]);
  return recompute(botId);
}

export async function dashboardData(userId: string, demo = false) {
  await sweepUser(userId);
  const t = now();
  const bots = await sql<Record<string, unknown>>("select * from bots where user_id = $1 order by name", [userId]);
  const views = [];
  for (const raw of bots) {
    const bot = mapBot(raw);
    const rules = await sql<Record<string, unknown>>(
      `select rule, severity, passed, observed, expected, detail, ts from rule_results r
       where bot_id = $1 and ts = (select max(ts) from rule_results where bot_id = $1 and rule = r.rule)
       order by passed, rule`,
      [bot.id],
    );
    const alerts = await sql<Record<string, unknown>>(
      "select id, ts, kind, severity, message, suppressed, delivered from alerts where bot_id = $1 order by ts desc limit 10",
      [bot.id],
    );
    const hb = await sqlOne<{ c: number }>("select count(*)::int as c from heartbeats where bot_id = $1", [bot.id]);
    const configured = await sql<Record<string, unknown>>("select rule, op, threshold, expect, severity from bot_rules where bot_id = $1", [
      bot.id,
    ]);
    views.push({
      id: bot.id,
      name: bot.name,
      label: bot.label,
      token: bot.token,
      status: bot.status,
      last_heartbeat: bot.last_heartbeat,
      heartbeat_age_s: bot.last_heartbeat ? t - bot.last_heartbeat : null,
      timeout_s: bot.timeout_s,
      spam_window_s: bot.spam_window_s,
      spam_threshold: bot.spam_threshold,
      heartbeat_count: Number(hb?.c ?? 0),
      reported_status: bot.reported_status,
      message: bot.reported_message,
      spam_active: bot.spam_active,
      kill_switch: bot.kill_switch,
      kill_switch_reason: bot.kill_switch_reason,
      rules: rules.map((r) => ({ ...r, passed: asBool(r.passed) })),
      configured_rules: configured,
      rules_failed: rules.filter((r) => !asBool(r.passed)).length,
      alerts: alerts.map((a) => ({ ...a, suppressed: asBool(a.suppressed), delivered: asBool(a.delivered) })),
    });
  }
  const recent = await sql<Record<string, unknown>>(
    "select id, bot_name as bot, ts, kind, severity, message, suppressed, delivered from alerts where user_id = $1 order by ts desc limit 50",
    [userId],
  );
  const wallets = await sql<Record<string, unknown>>(
    "select id, bot_id, chain, address, max_outflow, qes_hot_cap, last_check_at, last_result, created_at from wallets where user_id = $1 order by created_at desc",
    [userId],
  );
  const settings = await getSettings(userId);
  const plan = await getAccountPlan(userId, t);
  const trial = await trialState(userId, t);
  const counts = { green: 0, warning: 0, down: 0, pending: 0, paused: 0, armed: 0 };
  for (const b of views) {
    counts[b.status as keyof typeof counts] = (counts[b.status as keyof typeof counts] || 0) + 1;
    if (b.kill_switch === "armed") counts.armed += 1;
  }
  return {
    generated_at: t,
    counts,
    bots: views,
    recent_alerts: recent.map((a) => ({ ...a, suppressed: asBool(a.suppressed), delivered: asBool(a.delivered) })),
    wallets: wallets.map((w) => ({
      ...w,
      last_result: w.last_result ? JSON.parse(String(w.last_result)) : null,
    })),
    settings: {
      alert_webhook_url: settings.alert_webhook_url,
      alert_format: settings.alert_format,
      telegram_chat_id: settings.telegram_chat_id,
      kill_switch_url: settings.kill_switch_url,
      kill_switch_secret: settings.kill_switch_secret,
      alert_cooldown_s: settings.alert_cooldown_s,
    },
    limits: {
      plan: plan.id,
      plan_label: plan.label,
      bots: plan.bots,
      used: views.length,
      wallets: plan.wallets,
      wallets_used: wallets.length,
      unlimited_bots: plan.unlimitedBots,
      unlimited_wallets: plan.unlimitedWallets,
      signed_kill_switch: plan.signedKillSwitch,
      priority_alerts: plan.priorityAlerts,
      expires_at: plan.expiresAt,
      trial_badge: trial.badge,
      trial_expires_at: trial.expiresAt,
      trial_expired: trial.expired,
      trial_days_left: trial.daysLeft,
    },
    demo,
  };
}

export async function seedDemoBots(userId: string): Promise<void> {
  const t = now();
  const samples = [
    {
      name: "sol-momentum",
      label: "SOL momentum bot",
      status: "ok",
      message: "heartbeat ok · 4 checks passed",
      age: 12,
      kill: false,
      checks: [{ rule: "mcap_floor", observed: 82000, op: ">=", threshold: 50000, severity: "warning" }],
    },
    {
      name: "base-arb-bot",
      label: "Base arb bot",
      status: "warning",
      message: "spread compressed; watching",
      age: 40,
      kill: false,
      checks: [{ rule: "max_slippage_bps", observed: 48, op: "<=", threshold: 30, severity: "warning" }],
    },
    {
      name: "silent-scanner",
      label: "Silent scanner",
      status: "ok",
      message: "last seen before stall",
      age: 1800,
      kill: false,
      timeout: 120,
      checks: [],
    },
    {
      name: "vault-guard",
      label: "Vault guard",
      status: "ok",
      message: "outflow cap breached",
      age: 20,
      kill: true,
      checks: [{ rule: "max_outflow", observed: 2.4, op: "<=", threshold: 1.0, severity: "critical" }],
    },
  ];
  // Demo accounts may exceed the free-tier cap so the preview can show every state.
  for (const sample of samples) {
    const token = `ks_${randomToken(24)}`;
    const id = newId();
    await sql(
      `insert into bots (id, user_id, name, label, token, token_hash, timeout_s, spam_window_s, spam_threshold, registered_at, last_heartbeat, reported_status, reported_message)
       values ($1,$2,$3,$4,$5,$6,$7,600,3,$8,$9,$10,$11)`,
      [
        id,
        userId,
        sample.name,
        sample.label,
        token,
        sha256Hex(token),
        sample.timeout ?? 300,
        t - 3600,
        t - sample.age,
        sample.status,
        sample.message,
      ],
    );
    const bot = (await getBotById(userId, id))!;
    if (sample.checks.length) await reportChecks(bot, sample.checks, false);
    if (sample.kill) await armKillSwitch(id, "max_outflow breached");
    await recompute(id, false);
  }
}
