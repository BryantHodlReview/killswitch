import { recordSecurityEvent } from "./audit";
import { autoTripBot, loadAutoTripRules } from "./auto-trip-rules";
import { dispatchBotAlertChannels } from "./bot-alerts";
import { sql, sqlOne } from "./db";
import { sendKillSwitch } from "./dispatcher";
import { armKillSwitch, getSettings } from "./engine";
import { newId, nowSeconds } from "./ids";
import { chainLabel, isChain, validateWallet, type Chain } from "./wallet";
import {
  fetchCounterparties,
  normalizeGraphAddress,
  type CounterpartyHit,
} from "./threat-graph-rpc";

export type BlastRadius = "CLEAN" | "ELEVATED" | "CRITICAL";

export type GraphWallet = {
  id: string;
  chain: string;
  address: string;
  botId: string | null;
  drained: boolean;
};

export type GraphEdge = {
  walletId: string;
  chain: string;
  counterparty: string;
  direction: string;
  txCount: number;
  lastSeenAt: number;
};

export type GraphFlag = {
  chain: string;
  address: string;
  reason: string | null;
};

export type ThreatNode = {
  id: string;
  kind: "wallet" | "counterparty";
  chain: string;
  address: string;
  label: string;
  flagged: boolean;
  shared: boolean;
  drainLinked: boolean;
  drained: boolean;
};

export type ThreatCluster = {
  id: string;
  tier: BlastRadius;
  reason: string;
  counterparty: string;
  chain: string;
  walletIds: string[];
};

export type ThreatGraphView = {
  status: BlastRadius;
  nodes: ThreatNode[];
  edges: Array<{
    walletId: string;
    counterparty: string;
    chain: string;
    direction: string;
    txCount: number;
    lastSeenAt: number;
  }>;
  clusters: ThreatCluster[];
  counts: {
    watchedNodes: number;
    counterparties: number;
    sharedCounterparties: number;
    flaggedCounterparties: number;
  };
};

const SCAN_WALLET_CAP = 25;

function keyOf(chain: string, address: string): string {
  return `${chain}:${normalizeGraphAddress(chain, address)}`;
}

function shortAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function walletDrained(lastResult: string | null): boolean {
  if (!lastResult) return false;
  try {
    const parsed = JSON.parse(lastResult) as { velocity?: { spiked?: boolean; status?: string } };
    return parsed.velocity?.spiked === true || parsed.velocity?.status === "DRAIN_VELOCITY_SPIKE";
  } catch {
    return false;
  }
}

export function correlateThreatGraph(input: {
  wallets: GraphWallet[];
  edges: GraphEdge[];
  flagged: GraphFlag[];
}): ThreatGraphView {
  const watched = new Set(input.wallets.map((wallet) => keyOf(wallet.chain, wallet.address)));
  const flagged = new Set(input.flagged.map((item) => keyOf(item.chain, item.address)));
  const drainedIds = new Set(input.wallets.filter((wallet) => wallet.drained).map((wallet) => wallet.id));
  const drainLinked = new Set<string>();
  for (const edge of input.edges) {
    if (drainedIds.has(edge.walletId)) drainLinked.add(keyOf(edge.chain, edge.counterparty));
  }

  const walletsByCounterparty = new Map<string, Set<string>>();
  for (const edge of input.edges) {
    const counterKey = keyOf(edge.chain, edge.counterparty);
    if (watched.has(counterKey)) continue;
    const set = walletsByCounterparty.get(counterKey) ?? new Set<string>();
    set.add(edge.walletId);
    walletsByCounterparty.set(counterKey, set);
  }

  const clusters: ThreatCluster[] = [];
  for (const [counterKey, walletIds] of walletsByCounterparty) {
    const [chain, counterparty] = counterKey.split(":");
    const ids = [...walletIds];
    if (flagged.has(counterKey)) {
      clusters.push({
        id: `flag:${counterKey}`,
        tier: "CRITICAL",
        reason: "Watched wallet interacts with a flagged drainer or rogue counterparty",
        counterparty,
        chain,
        walletIds: ids,
      });
    } else if (drainLinked.has(counterKey)) {
      clusters.push({
        id: `drain:${counterKey}`,
        tier: "CRITICAL",
        reason: "Counterparty is linked to a watched wallet that already triggered a 35% drain-velocity event",
        counterparty,
        chain,
        walletIds: ids,
      });
    } else if (ids.length >= 2) {
      clusters.push({
        id: `share:${counterKey}`,
        tier: "ELEVATED",
        reason: "Two or more watched wallets share this external counterparty",
        counterparty,
        chain,
        walletIds: ids,
      });
    }
  }

  for (const flag of input.flagged) {
    const counterKey = keyOf(flag.chain, flag.address);
    if (clusters.some((cluster) => cluster.id === `flag:${counterKey}`)) continue;
    const linked = input.edges
      .filter((edge) => keyOf(edge.chain, edge.counterparty) === counterKey)
      .map((edge) => edge.walletId);
    if (linked.length === 0) continue;
    clusters.push({
      id: `flag:${counterKey}`,
      tier: "CRITICAL",
      reason: "Watched wallet interacts with a flagged drainer or rogue counterparty",
      counterparty: normalizeGraphAddress(flag.chain, flag.address),
      chain: flag.chain,
      walletIds: [...new Set(linked)],
    });
  }

  const status: BlastRadius = clusters.some((cluster) => cluster.tier === "CRITICAL")
    ? "CRITICAL"
    : clusters.some((cluster) => cluster.tier === "ELEVATED")
      ? "ELEVATED"
      : "CLEAN";

  const sharedKeys = new Set(
    [...walletsByCounterparty.entries()].filter(([, ids]) => ids.size >= 2).map(([counterKey]) => counterKey),
  );
  const counterpartyKeys = new Set(input.edges.map((edge) => keyOf(edge.chain, edge.counterparty)));
  const ranked = [...counterpartyKeys].sort((a, b) => {
    const score = (key: string) =>
      (flagged.has(key) ? 4 : 0) + (drainLinked.has(key) ? 3 : 0) + (sharedKeys.has(key) ? 2 : 0);
    return score(b) - score(a);
  });

  const nodes: ThreatNode[] = input.wallets.map((wallet) => ({
    id: `wallet:${wallet.id}`,
    kind: "wallet",
    chain: wallet.chain,
    address: wallet.address,
    label: `${chainLabel(wallet.chain)} ${shortAddress(wallet.address)}`,
    flagged: false,
    shared: false,
    drainLinked: false,
    drained: wallet.drained,
  }));

  for (const counterKey of ranked.slice(0, 48)) {
    const split = counterKey.indexOf(":");
    const chain = counterKey.slice(0, split);
    const address = counterKey.slice(split + 1);
    nodes.push({
      id: `cp:${counterKey}`,
      kind: "counterparty",
      chain,
      address,
      label: shortAddress(address),
      flagged: flagged.has(counterKey),
      shared: sharedKeys.has(counterKey),
      drainLinked: drainLinked.has(counterKey),
      drained: false,
    });
  }

  return {
    status,
    nodes,
    edges: input.edges.map((edge) => ({
      walletId: edge.walletId,
      counterparty: edge.counterparty,
      chain: edge.chain,
      direction: edge.direction,
      txCount: edge.txCount,
      lastSeenAt: edge.lastSeenAt,
    })),
    clusters,
    counts: {
      watchedNodes: input.wallets.length,
      counterparties: counterpartyKeys.size,
      sharedCounterparties: sharedKeys.size,
      flaggedCounterparties: input.flagged.length,
    },
  };
}

async function loadGraphInputs(userId: string): Promise<{
  wallets: GraphWallet[];
  edges: GraphEdge[];
  flagged: GraphFlag[];
}> {
  const walletRows = await sql<{
    id: string;
    chain: string;
    address: string;
    bot_id: string | null;
    last_result: string | null;
  }>("select id, chain, address, bot_id, last_result from wallets where user_id = $1 order by created_at asc", [userId]);
  const edgeRows = await sql<{
    wallet_id: string;
    chain: string;
    counterparty_address: string;
    direction: string;
    tx_count: number;
    last_seen_at: number;
  }>(
    `select wallet_id, chain, counterparty_address, direction, tx_count, last_seen_at
     from threat_graph_edges where user_id = $1`,
    [userId],
  );
  const flagRows = await sql<{ chain: string; address: string; reason: string | null }>(
    "select chain, address, reason from flagged_counterparties where user_id = $1",
    [userId],
  );
  return {
    wallets: walletRows.map((row) => ({
      id: row.id,
      chain: row.chain,
      address: row.address,
      botId: row.bot_id,
      drained: walletDrained(row.last_result),
    })),
    edges: edgeRows.map((row) => ({
      walletId: row.wallet_id,
      chain: row.chain,
      counterparty: row.counterparty_address,
      direction: row.direction,
      txCount: Number(row.tx_count),
      lastSeenAt: Number(row.last_seen_at),
    })),
    flagged: flagRows.map((row) => ({
      chain: row.chain,
      address: row.address,
      reason: row.reason,
    })),
  };
}

export async function getThreatGraph(userId: string): Promise<ThreatGraphView> {
  return correlateThreatGraph(await loadGraphInputs(userId));
}

async function upsertEdge(
  userId: string,
  walletId: string,
  chain: string,
  hit: CounterpartyHit,
): Promise<void> {
  const existing = await sqlOne<{ id: string }>(
    `select id from threat_graph_edges
     where user_id = $1 and wallet_id = $2 and counterparty_address = $3 and chain = $4`,
    [userId, walletId, hit.address, chain],
  );
  if (existing) {
    await sql(
      `update threat_graph_edges
       set direction = $1, last_seen_at = $2, tx_count = $3
       where id = $4 and user_id = $5`,
      [hit.direction, hit.lastSeenAt, hit.txCount, existing.id, userId],
    );
    return;
  }
  await sql(
    `insert into threat_graph_edges
      (id, user_id, wallet_id, counterparty_address, chain, direction, last_seen_at, tx_count)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [newId(), userId, walletId, hit.address, chain, hit.direction, hit.lastSeenAt, hit.txCount],
  );
}

export async function scanThreatGraph(userId: string): Promise<
  ThreatGraphView & {
    scannedWallets: number;
    rpcErrors: Array<{ walletId: string; chain: string; error: string }>;
  }
> {
  const wallets = await sql<{ id: string; chain: string; address: string }>(
    "select id, chain, address from wallets where user_id = $1 order by created_at asc",
    [userId],
  );
  const targets = wallets.slice(0, SCAN_WALLET_CAP);
  const rpcErrors: Array<{ walletId: string; chain: string; error: string }> = [];
  let scanned = 0;
  for (const wallet of targets) {
    if (!isChain(wallet.chain)) {
      rpcErrors.push({ walletId: wallet.id, chain: wallet.chain, error: "Unsupported chain" });
      continue;
    }
    try {
      const hits = await fetchCounterparties(wallet.chain, wallet.address);
      for (const hit of hits) {
        await upsertEdge(userId, wallet.id, wallet.chain, {
          ...hit,
          address: normalizeGraphAddress(wallet.chain, hit.address),
        });
      }
      scanned += 1;
    } catch (error) {
      rpcErrors.push({
        walletId: wallet.id,
        chain: wallet.chain,
        error: error instanceof Error ? error.message : "RPC unavailable",
      });
    }
  }
  if (targets.length > 0 && scanned === 0) {
    const failure = new Error("THREAT_GRAPH_UPSTREAM_UNAVAILABLE");
    failure.name = "ThreatGraphUpstreamError";
    throw failure;
  }
  const graph = await getThreatGraph(userId);
  await notifyThreatGraphCritical(userId, graph);
  return { ...graph, scannedWallets: scanned, rpcErrors };
}

async function notifyThreatGraphCritical(userId: string, graph: ThreatGraphView): Promise<void> {
  if (graph.status !== "CRITICAL") return;
  const linkedWalletIds = new Set(
    graph.clusters.filter((cluster) => cluster.tier === "CRITICAL").flatMap((cluster) => cluster.walletIds),
  );
  const wallets = await sql<{ id: string; bot_id: string | null }>(
    "select id, bot_id from wallets where user_id = $1",
    [userId],
  );
  const botIds = [
    ...new Set(
      wallets.filter((wallet) => linkedWalletIds.has(wallet.id) && wallet.bot_id).map((wallet) => wallet.bot_id as string),
    ),
  ];
  for (const botId of botIds) {
    const bot = await sqlOne<{ id: string; name: string }>("select id, name from bots where id = $1 and user_id = $2", [
      botId,
      userId,
    ]);
    if (!bot) continue;
    const message = `Threat-graph CRITICAL correlation on linked wallets for ${bot.name}`;
    await dispatchBotAlertChannels(userId, bot.id, bot.name, "THREAT_GRAPH", "critical", message);
    const rules = await loadAutoTripRules(userId, bot.id);
    if (rules?.autoTripOnThreatGraphCritical) {
      await autoTripBot(userId, bot.id, message, "threat_graph_critical");
    }
  }
}

export async function flagCounterparty(
  userId: string,
  chainRaw: string,
  addressRaw: string,
  reasonRaw?: string,
): Promise<{
  flagged: GraphFlag;
  affectedWallets: Array<{ id: string; chain: string; address: string; botId: string | null }>;
  affectedBots: Array<{ id: string; name: string }>;
  graph: ThreatGraphView;
}> {
  const chain = chainRaw.trim().toLowerCase();
  const address = addressRaw.trim();
  const invalid = validateWallet(chain, address);
  if (invalid) throw new Error(invalid);
  const normalized = normalizeGraphAddress(chain, address);
  const reason = (reasonRaw || "Operator flagged counterparty").replace(/\s+/g, " ").trim().slice(0, 160);
  const existing = await sqlOne<{ id: string }>(
    "select id from flagged_counterparties where user_id = $1 and chain = $2 and address = $3",
    [userId, chain, normalized],
  );
  if (existing) {
    await sql("update flagged_counterparties set reason = $1, flagged_at = $2 where id = $3 and user_id = $4", [
      reason,
      nowSeconds(),
      existing.id,
      userId,
    ]);
  } else {
    await sql(
      `insert into flagged_counterparties (id, user_id, chain, address, reason, flagged_at)
       values ($1,$2,$3,$4,$5,$6)`,
      [newId(), userId, chain, normalized, reason, nowSeconds()],
    );
  }
  await recordSecurityEvent(
    userId,
    "COUNTERPARTY_FLAGGED",
    `COUNTERPARTY_FLAGGED chain=${chain} address=${normalized.slice(0, 10)}`,
  );
  const inputs = await loadGraphInputs(userId);
  const affectedIds = new Set(
    inputs.edges
      .filter((edge) => edge.chain === chain && normalizeGraphAddress(chain, edge.counterparty) === normalized)
      .map((edge) => edge.walletId),
  );
  const affectedWallets = inputs.wallets
    .filter((wallet) => affectedIds.has(wallet.id))
    .map((wallet) => ({
      id: wallet.id,
      chain: wallet.chain,
      address: wallet.address,
      botId: wallet.botId,
    }));
  const botIds = [...new Set(affectedWallets.map((wallet) => wallet.botId).filter(Boolean))] as string[];
  const affectedBots: Array<{ id: string; name: string }> = [];
  for (const botId of botIds) {
    const bot = await sqlOne<{ id: string; name: string }>("select id, name from bots where id = $1 and user_id = $2", [
      botId,
      userId,
    ]);
    if (bot) affectedBots.push(bot);
  }
  const graph = correlateThreatGraph(await loadGraphInputs(userId));
  await notifyThreatGraphCritical(userId, graph);
  return {
    flagged: { chain, address: normalized, reason },
    affectedWallets,
    affectedBots,
    graph,
  };
}

export async function tripLinkedKillSwitches(userId: string): Promise<{
  status: BlastRadius;
  pausedBots: Array<{ id: string; name: string; killSwitch: string }>;
  deliveries: Array<{ bot: string; ok: boolean; skipped?: string; error?: string }>;
  graph: ThreatGraphView;
}> {
  const inputs = await loadGraphInputs(userId);
  const graph = correlateThreatGraph(inputs);
  if (graph.status === "CLEAN") {
    throw new Error("No CRITICAL or ELEVATED threat cluster is active");
  }
  const linkedWalletIds = new Set(graph.clusters.flatMap((cluster) => cluster.walletIds));
  const botIds = [
    ...new Set(
      inputs.wallets.filter((wallet) => linkedWalletIds.has(wallet.id) && wallet.botId).map((wallet) => wallet.botId as string),
    ),
  ];
  const settings = await getSettings(userId);
  const pausedBots: Array<{ id: string; name: string; killSwitch: string }> = [];
  const deliveries: Array<{ bot: string; ok: boolean; skipped?: string; error?: string }> = [];
  for (const botId of botIds) {
    const bot = await sqlOne<{ id: string; name: string }>("select id, name from bots where id = $1 and user_id = $2", [
      botId,
      userId,
    ]);
    if (!bot) continue;
    const reason = `Threat-graph ${graph.status}: linked counterparty cluster`;
    await armKillSwitch(bot.id, reason);
    await sql("update bots set threat_paused = true, status = 'paused' where id = $1 and user_id = $2", [bot.id, userId]);
    const delivery = await sendKillSwitch(settings, bot.name, reason);
    deliveries.push({
      bot: bot.name,
      ok: delivery.ok,
      skipped: delivery.skipped,
      error: delivery.error,
    });
    pausedBots.push({ id: bot.id, name: bot.name, killSwitch: "armed" });
  }
  await recordSecurityEvent(
    userId,
    "THREAT_GRAPH_TRIPPED",
    `THREAT_GRAPH_TRIPPED status=${graph.status} bots=${pausedBots.length}`,
  );
  return { status: graph.status, pausedBots, deliveries, graph: await getThreatGraph(userId) };
}

export function isSupportedGraphChain(chain: string): chain is Chain {
  return isChain(chain);
}
