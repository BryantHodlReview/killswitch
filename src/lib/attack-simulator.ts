import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { hashAuditEntry } from "./audit";
import { detectDrainVelocity } from "./drain";
import { formatDiscord, formatTelegram, sign } from "./dispatcher";
import { scanForSecrets, secretLeakResponse } from "./security-scanner";
import { correlateThreatGraph } from "./threat-graph";

export const SIMULATE_SCENARIOS = ["drain", "secret", "threat-graph"] as const;
export type SimulateScenario = (typeof SIMULATE_SCENARIOS)[number];

export const SYNTHETIC_SEED_PATTERN =
  "abandon ability able about above absent absorb abstract absurd abuse access accident";

const GENESIS = "0".repeat(64);

export function isSimulateScenario(value: string): value is SimulateScenario {
  return (SIMULATE_SCENARIOS as readonly string[]).includes(value);
}

function sandboxSecret(): string {
  return `sandbox-ephemeral-${randomBytes(16).toString("hex")}`;
}

function verifySandboxSignature(secret: string, timestamp: string, body: string, signature: string): boolean {
  const expected = sign(secret, timestamp, body);
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function auditEntry(eventType: string, summary: string) {
  const createdAt = new Date().toISOString();
  const prevHash = GENESIS;
  const entryHash = hashAuditEntry(prevHash, createdAt, eventType, summary);
  return {
    sandbox: true,
    prevHash,
    createdAt,
    eventType,
    summary,
    entryHash,
    algorithm: "SHA-256",
  };
}

function signedKillSwitch(secret: string, bot: string, reason: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = {
    kind: "KILL_SWITCH",
    bot,
    reason,
    sandbox: true,
    ts: Number(timestamp),
  };
  const body = JSON.stringify(payload);
  const signature = sign(secret, timestamp, body);
  return {
    payload,
    body,
    timestamp,
    signature,
    headers: {
      "X-Killswitch-Signature": signature,
      "X-Killswitch-Timestamp": timestamp,
    },
    verified: verifySandboxSignature(secret, timestamp, body, signature),
  };
}

export function runDrainSimulation() {
  const priorBalance = 10;
  const currentBalance = 6;
  const verdict = detectDrainVelocity(priorBalance, currentBalance);
  const dropPct = Number((verdict.dropRatio * 100).toFixed(2));
  const secret = sandboxSecret();
  const webhook = signedKillSwitch(
    secret,
    "sandbox-drain-bot",
    `DRAIN_VELOCITY_SPIKE drop=${dropPct}%`,
  );
  const alert = {
    kind: "DRAIN_VELOCITY_SPIKE",
    severity: "critical",
    bot: "sandbox-drain-bot",
    message: `Sandbox wallet dropped ${dropPct}% (${priorBalance} → ${currentBalance}). Drain Velocity Radar threshold is 35%.`,
    ts: Math.floor(Date.now() / 1000),
  };
  return {
    scenario: "drain" as const,
    sandbox: true,
    label: "Interactive Sandbox — Synthetic Scenarios, Real Killswitch Defense Engine",
    engine: "detectDrainVelocity",
    verdict,
    dropPct,
    bot: {
      name: "sandbox-drain-bot",
      from: "ONLINE",
      to: verdict.spiked ? "PAUSED" : "ONLINE",
      killSwitch: verdict.spiked ? "armed" : "disarmed",
    },
    sandboxSigningSecret: secret,
    sandboxSigningSecretLabel: "Ephemeral sandbox signing secret — not a customer key",
    webhook,
    alerts: {
      telegram: formatTelegram(alert, "sandbox-chat"),
      discord: formatDiscord(alert),
    },
    audit: auditEntry(
      "DRAIN_VELOCITY_SPIKE",
      `SANDBOX DRAIN_VELOCITY_SPIKE drop=${dropPct}% bot=sandbox-drain-bot`,
    ),
  };
}

export function runSecretSimulation() {
  const payload = {
    note: "SYNTHETIC TEST PATTERN — not a real secret",
    seed_phrase: SYNTHETIC_SEED_PATTERN,
  };
  const hit = scanForSecrets(payload);
  if (!hit) {
    throw new Error("Synthetic leak pattern was not detected");
  }
  return {
    httpStatus: 400 as const,
    body: {
      ...secretLeakResponse(hit.category),
      sandbox: true,
      label: "Interactive Sandbox — Synthetic Scenarios, Real Killswitch Defense Engine",
      defense: "Killswitch blocked the synthetic seed-phrase pattern before storage.",
      stored: false,
      audit: auditEntry("SECRET_LEAK_BLOCKED", `SANDBOX SECRET_LEAK_BLOCKED category=${hit.category}`),
    },
  };
}

export function runThreatGraphSimulation() {
  const counterparty = "0x3333333333333333333333333333333333333333";
  const wallets = [
    { id: "sandbox-wallet-1", chain: "base", address: "0x1111111111111111111111111111111111111111", botId: "sandbox-bot-1", drained: false },
    { id: "sandbox-wallet-2", chain: "base", address: "0x2222222222222222222222222222222222222222", botId: "sandbox-bot-2", drained: false },
    { id: "sandbox-wallet-3", chain: "base", address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", botId: "sandbox-bot-3", drained: false },
  ];
  const edges = wallets.map((wallet) => ({
    walletId: wallet.id,
    chain: "base",
    counterparty,
    direction: "out",
    txCount: 3,
    lastSeenAt: Math.floor(Date.now() / 1000),
  }));
  const graph = correlateThreatGraph({
    wallets,
    edges,
    flagged: [{ chain: "base", address: counterparty, reason: "SANDBOX flagged rogue counterparty" }],
  });
  const linked = new Set(graph.clusters.flatMap((cluster) => cluster.walletIds));
  const tripped = wallets
    .filter((wallet) => linked.has(wallet.id) && wallet.botId)
    .map((wallet) => ({
      botId: wallet.botId,
      walletId: wallet.id,
      from: "ONLINE",
      to: "PAUSED",
      killSwitch: "armed",
    }));
  const secret = sandboxSecret();
  const webhooks = tripped.map((bot) =>
    signedKillSwitch(secret, String(bot.botId), `Threat-graph ${graph.status}: linked counterparty cluster`),
  );
  return {
    scenario: "threat-graph" as const,
    sandbox: true,
    label: "Interactive Sandbox — Synthetic Scenarios, Real Killswitch Defense Engine",
    engine: "correlateThreatGraph",
    graph,
    tripLinkedKillSwitches: {
      fired: graph.status === "CRITICAL" || graph.status === "ELEVATED",
      bots: tripped,
    },
    sandboxSigningSecret: secret,
    sandboxSigningSecretLabel: "Ephemeral sandbox signing secret — not a customer key",
    webhooks,
    audit: auditEntry(
      "THREAT_GRAPH_TRIPPED",
      `SANDBOX THREAT_GRAPH_TRIPPED status=${graph.status} bots=${tripped.length}`,
    ),
  };
}

export function hmacSha256Hex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}
