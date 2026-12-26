export type Chain =
  | "solana"
  | "base"
  | "ethereum"
  | "arbitrum"
  | "worldchain"
  | "bnb"
  | "polygon"
  | "optimism"
  | "avalanche"
  | "bitcoin";
export type EvmChain = Exclude<Chain, "solana" | "bitcoin">;
export type NativeUnit = "SOL" | "ETH" | "BNB" | "POL" | "AVAX" | "BTC";

export const WATCHED_CHAINS: Chain[] = [
  "solana",
  "base",
  "ethereum",
  "arbitrum",
  "worldchain",
  "bnb",
  "polygon",
  "optimism",
  "avalanche",
  "bitcoin",
];

export type WalletSnapshot = {
  chain: Chain;
  address: string;
  rpc: string;
  balance: number;
  unit: NativeUnit;
  total_outflow: number;
  outgoing_count: number;
  outflows: Array<Record<string, unknown>>;
  inflows: Array<Record<string, unknown>>;
  elapsed_ms: number;
  extra?: Record<string, unknown>;
};

export type WalletCheck = {
  rule: string;
  observed: number;
  op: "<=" | ">=";
  threshold: number;
  severity: "critical" | "warning";
  detail: string;
  passed: boolean;
};

const PUBLIC_RPC: Record<Chain, string[]> = {
  solana: ["https://api.mainnet-beta.solana.com"],
  base: ["https://mainnet.base.org", "https://base.publicnode.com", "https://1rpc.io/base"],
  ethereum: ["https://ethereum.publicnode.com", "https://cloudflare-eth.com", "https://1rpc.io/eth"],
  arbitrum: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one.publicnode.com", "https://1rpc.io/arb"],
  worldchain: [
    "https://worldchain-mainnet.g.alchemy.com/public",
    "https://480.rpc.thirdweb.com",
    "https://worldchain.drpc.org",
    "https://worldchain-mainnet.gateway.tenderly.co",
  ],
  bnb: ["https://bsc-dataseed.binance.org", "https://bsc-rpc.publicnode.com"],
  polygon: ["https://polygon-bor-rpc.publicnode.com", "https://1rpc.io/matic"],
  optimism: ["https://mainnet.optimism.io", "https://optimism-rpc.publicnode.com"],
  avalanche: ["https://api.avax.network/ext/bc/C/rpc", "https://avalanche-c-chain-rpc.publicnode.com"],
  bitcoin: ["https://mempool.space/api", "https://blockstream.info/api"],
};

const ENV_RPC: Record<Chain, string | undefined> = {
  solana: process.env.KILLSWITCH_SOLANA_RPC,
  base: process.env.KILLSWITCH_BASE_RPC,
  ethereum: process.env.KILLSWITCH_ETHEREUM_RPC,
  arbitrum: process.env.KILLSWITCH_ARBITRUM_RPC,
  worldchain: process.env.KILLSWITCH_WORLDCHAIN_RPC,
  bnb: process.env.KILLSWITCH_BNB_RPC,
  polygon: process.env.KILLSWITCH_POLYGON_RPC,
  optimism: process.env.KILLSWITCH_OPTIMISM_RPC,
  avalanche: process.env.KILLSWITCH_AVALANCHE_RPC,
  bitcoin: process.env.KILLSWITCH_BITCOIN_API,
};

const EVM_LOOKBACK: Record<EvmChain, number> = {
  base: 24,
  ethereum: 16,
  arbitrum: 80,
  worldchain: 36,
  bnb: 40,
  polygon: 40,
  optimism: 40,
  avalanche: 40,
};

export function isChain(value: string): value is Chain {
  return (WATCHED_CHAINS as string[]).includes(value);
}

export function isEvmChain(value: string): value is EvmChain {
  return isChain(value) && value !== "solana" && value !== "bitcoin";
}

export function nativeUnit(chain: string): NativeUnit {
  switch (chain) {
    case "solana":
      return "SOL";
    case "bnb":
      return "BNB";
    case "polygon":
      return "POL";
    case "avalanche":
      return "AVAX";
    case "bitcoin":
      return "BTC";
    case "base":
    case "ethereum":
    case "arbitrum":
    case "worldchain":
    case "optimism":
      return "ETH";
    default:
      return "ETH";
  }
}

export function rpcUrls(chain: Chain): string[] {
  const override = ENV_RPC[chain]?.trim();
  if (override) return [override];
  return PUBLIC_RPC[chain];
}

export function rpcUrl(chain: Chain): string {
  return rpcUrls(chain)[0];
}

export function isSolanaAddress(address: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
}

export function isEvmAddress(address: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(address);
}

export function isBaseAddress(address: string): boolean {
  return isEvmAddress(address);
}

export function isBitcoinAddress(address: string): boolean {
  if (/^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(address)) return true;
  if (address !== address.toLowerCase() && address !== address.toUpperCase()) return false;
  const lower = address.toLowerCase();
  return /^bc1q[ac-hj-np-z02-9]{38}$/.test(lower) || /^bc1q[ac-hj-np-z02-9]{58}$/.test(lower) || /^bc1p[ac-hj-np-z02-9]{58}$/.test(lower);
}

export function bitcoinAddressKind(address: string): "taproot" | "segwit" | "p2sh" | "legacy" | null {
  if (!isBitcoinAddress(address)) return null;
  const lower = address.toLowerCase();
  if (lower.startsWith("bc1p")) return "taproot";
  if (lower.startsWith("bc1q")) return "segwit";
  if (address.startsWith("3")) return "p2sh";
  if (address.startsWith("1")) return "legacy";
  return null;
}

export function validateWallet(chain: string, address: string): string | null {
  if (!isChain(chain)) {
    return "Chain must be solana, base, ethereum, arbitrum, worldchain, bnb, polygon, optimism, avalanche, or bitcoin";
  }
  if (chain === "solana" && !isSolanaAddress(address)) return "Invalid Solana address";
  if (chain === "bitcoin" && !isBitcoinAddress(address)) return "Invalid Bitcoin address";
  if (isEvmChain(chain) && !isEvmAddress(address)) return "Invalid EVM address";
  return null;
}

export function chainLabel(chain: string): string {
  switch (chain) {
    case "solana":
      return "Solana";
    case "base":
      return "Base";
    case "ethereum":
      return "Ethereum";
    case "arbitrum":
      return "Arbitrum";
    case "worldchain":
      return "World Chain";
    case "bnb":
      return "BNB Chain";
    case "polygon":
      return "Polygon";
    case "optimism":
      return "Optimism";
    case "avalanche":
      return "Avalanche";
    case "bitcoin":
      return "Bitcoin";
    default:
      return chain;
  }
}

class RpcError extends Error {}

async function rpc(url: string, method: string, params: unknown[], timeoutMs = 20000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "killswitch/1.1" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
    if (!resp.ok) throw new RpcError(`${method}: HTTP ${resp.status}`);
    const data = (await resp.json()) as { error?: unknown; result?: unknown };
    if (data.error) throw new RpcError(`${method}: ${JSON.stringify(data.error)}`);
    return data.result;
  } catch (error) {
    if (error instanceof RpcError) throw error;
    throw new RpcError(`${method}: ${error instanceof Error ? error.name : "Error"}`);
  } finally {
    clearTimeout(timer);
  }
}

function weiToEth(hex: string): number {
  const wei = BigInt(hex || "0x0");
  const base = 10n ** 18n;
  const whole = wei / base;
  const frac = wei % base;
  return Number(whole) + Number(frac) / 1e18;
}

export async function solanaSnapshot(
  address: string,
  url: string,
  lookbackS = 86400,
  maxTxs = 15,
): Promise<WalletSnapshot> {
  const started = Date.now();
  const bal = (await rpc(url, "getBalance", [address])) as { value: number };
  const sigs = (await rpc(url, "getSignaturesForAddress", [address, { limit: maxTxs }])) as Array<{
    signature: string;
    blockTime?: number;
  }>;
  const now = Date.now() / 1000;
  const outflows: Array<Record<string, unknown>> = [];
  const inflows: Array<Record<string, unknown>> = [];
  let inspected = 0;
  for (const s of sigs || []) {
    if (s.blockTime != null && now - s.blockTime > lookbackS) continue;
    type SolTx = {
      transaction?: { message?: { accountKeys?: Array<string | { pubkey: string }> } };
      meta?: { preBalances?: number[]; postBalances?: number[]; err?: unknown };
    };
    let tx: SolTx | null = null;
    try {
      tx = (await rpc(url, "getTransaction", [
        s.signature,
        { encoding: "json", maxSupportedTransactionVersion: 1 },
      ])) as SolTx | null;
    } catch {
      continue;
    }
    if (!tx) continue;
    inspected += 1;
    const keys = (tx.transaction?.message?.accountKeys || []).map((k) => (typeof k === "string" ? k : k.pubkey));
    const i = keys.indexOf(address);
    if (i < 0) continue;
    const pre = tx.meta?.preBalances || [];
    const post = tx.meta?.postBalances || [];
    if (i >= pre.length || i >= post.length) continue;
    const delta = (post[i] - pre[i]) / 1e9;
    const rec = {
      signature: s.signature,
      block_time: s.blockTime ?? null,
      delta_sol: Number(delta.toFixed(9)),
      err: tx.meta?.err ?? null,
    };
    if (delta < 0) outflows.push(rec);
    else if (delta > 0) inflows.push(rec);
  }
  const totalOut = Number(outflows.reduce((sum, o) => sum + -Number(o.delta_sol), 0).toFixed(9));
  return {
    chain: "solana",
    address,
    rpc: url,
    balance: (bal?.value ?? 0) / 1e9,
    unit: "SOL",
    total_outflow: totalOut,
    outgoing_count: outflows.length,
    outflows,
    inflows,
    elapsed_ms: Date.now() - started,
    extra: { signatures_returned: (sigs || []).length, txs_inspected_in_window: inspected },
  };
}

export async function evmSnapshot(
  chain: EvmChain,
  address: string,
  url: string,
  lookbackBlocks = EVM_LOOKBACK[chain],
): Promise<WalletSnapshot> {
  const started = Date.now();
  const addr = address.toLowerCase();
  const balHex = (await rpc(url, "eth_getBalance", [address, "latest"])) as string;
  const nonceHex = (await rpc(url, "eth_getTransactionCount", [address, "latest"])) as string;
  const headHex = (await rpc(url, "eth_blockNumber", [])) as string;
  const head = Number.parseInt(headHex, 16);
  const outflows: Array<Record<string, unknown>> = [];
  const inflows: Array<Record<string, unknown>> = [];
  let scanned = 0;
  const start = Math.max(head - lookbackBlocks, 0);
  const blockNums: number[] = [];
  for (let n = head; n > start; n -= 1) blockNums.push(n);
  const batchSize = 6;
  for (let i = 0; i < blockNums.length; i += batchSize) {
    const slice = blockNums.slice(i, i + batchSize);
    const blocks = await Promise.all(
      slice.map((n) => rpc(url, "eth_getBlockByNumber", ["0x" + n.toString(16), true])),
    );
    for (let j = 0; j < slice.length; j += 1) {
      const blk = blocks[j] as {
        timestamp?: string;
        transactions?: Array<{ from?: string; to?: string; value?: string; hash?: string }>;
      } | null;
      if (!blk) continue;
      scanned += 1;
      const n = slice[j];
      const bts = Number.parseInt(blk.timestamp || "0x0", 16);
      for (const tx of blk.transactions || []) {
        const frm = (tx.from || "").toLowerCase();
        const to = (tx.to || "").toLowerCase();
        const val = weiToEth(tx.value || "0x0");
        if (frm === addr && val > 0) {
          outflows.push({ hash: tx.hash, block: n, block_time: bts, value_eth: val, to: tx.to });
        } else if (to === addr && val > 0) {
          inflows.push({ hash: tx.hash, block: n, block_time: bts, value_eth: val, from: tx.from });
        }
      }
    }
  }
  const totalOut = Number(outflows.reduce((sum, o) => sum + Number(o.value_eth), 0).toFixed(12));
  return {
    chain,
    address,
    rpc: url,
    balance: weiToEth(balHex),
    unit: nativeUnit(chain),
    total_outflow: totalOut,
    outgoing_count: outflows.length,
    outflows,
    inflows,
    elapsed_ms: Date.now() - started,
    extra: {
      nonce: Number.parseInt(nonceHex, 16),
      head_block: head,
      blocks_scanned: scanned,
    },
  };
}

async function httpJson(url: string, timeoutMs = 20000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "killswitch/1.4" },
      signal: controller.signal,
    });
    if (!resp.ok) throw new RpcError(`HTTP ${resp.status}`);
    return await resp.json();
  } catch (error) {
    if (error instanceof RpcError) throw error;
    throw new RpcError(error instanceof Error ? error.name : "Error");
  } finally {
    clearTimeout(timer);
  }
}

export async function bitcoinSnapshot(address: string, apiBase: string): Promise<WalletSnapshot> {
  const started = Date.now();
  const data = (await httpJson(`${apiBase.replace(/\/$/, "")}/address/${encodeURIComponent(address)}`)) as {
    chain_stats?: {
      funded_txo_sum?: number;
      spent_txo_sum?: number;
      tx_count?: number;
      spent_txo_count?: number;
    };
  };
  const stats = data.chain_stats || {};
  const funded = Number(stats.funded_txo_sum || 0);
  const spent = Number(stats.spent_txo_sum || 0);
  const txCount = Number(stats.tx_count || 0);
  const spentCount = Number(stats.spent_txo_count || 0);
  const balance = (funded - spent) / 1e8;
  const outflow = spent / 1e8;
  return {
    chain: "bitcoin",
    address,
    rpc: apiBase,
    balance,
    unit: "BTC",
    total_outflow: outflow,
    outgoing_count: spentCount,
    outflows: spentCount > 0 ? [{ spent_txo_count: spentCount, spent_btc: outflow }] : [],
    inflows: [],
    elapsed_ms: Date.now() - started,
    extra: {
      tx_count: txCount,
      spent_txo_count: spentCount,
      funded_txo_sum: funded,
      spent_txo_sum: spent,
      address_kind: bitcoinAddressKind(address),
    },
  };
}

export async function baseSnapshot(address: string, url: string, lookbackBlocks = 24): Promise<WalletSnapshot> {
  return evmSnapshot("base", address, url, lookbackBlocks);
}

export function evaluateWallet(
  snapshot: WalletSnapshot,
  opts: { maxOutflow?: number | null; expectIdle?: boolean; minBalance?: number | null },
): WalletCheck[] {
  const checks: WalletCheck[] = [];
  const unit = snapshot.unit;
  if (opts.maxOutflow != null) {
    const obs = snapshot.total_outflow;
    checks.push({
      rule: "max_outflow",
      observed: obs,
      op: "<=",
      threshold: opts.maxOutflow,
      severity: "critical",
      detail:
        snapshot.chain === "bitcoin"
          ? `${snapshot.chain} spent outflow ${obs} ${unit} across ${snapshot.outgoing_count} spent outputs (cap ${opts.maxOutflow} ${unit})`
          : `${snapshot.chain} outflow ${obs} ${unit} across ${snapshot.outgoing_count} outgoing tx in window (cap ${opts.maxOutflow} ${unit})`,
      passed: obs <= opts.maxOutflow,
    });
  }
  if (opts.expectIdle) {
    const n = snapshot.outgoing_count;
    checks.push({
      rule: "unexpected_movement",
      observed: n,
      op: "<=",
      threshold: 0,
      severity: "critical",
      detail: `${n} outgoing tx while wallet is expected to be idle`,
      passed: n <= 0,
    });
  }
  if (opts.minBalance != null) {
    checks.push({
      rule: "min_balance",
      observed: Number(snapshot.balance.toFixed(9)),
      op: ">=",
      threshold: opts.minBalance,
      severity: "warning",
      detail: `balance ${snapshot.balance} ${unit}`,
      passed: snapshot.balance >= opts.minBalance,
    });
  }
  return checks;
}

async function snapshotOn(chain: Chain, address: string, url: string): Promise<WalletSnapshot> {
  switch (chain) {
    case "solana":
      return solanaSnapshot(address, url);
    case "base":
    case "ethereum":
    case "arbitrum":
    case "worldchain":
    case "bnb":
    case "polygon":
    case "optimism":
    case "avalanche":
      return evmSnapshot(chain, address, url);
    case "bitcoin":
      return bitcoinSnapshot(address, url);
    default: {
      const exhaustive: never = chain;
      throw new Error(`Unsupported chain ${exhaustive}`);
    }
  }
}

let snapshotOverride: ((chain: Chain, address: string) => Promise<WalletSnapshot>) | null = null;

export function setWalletSnapshotForTests(
  next: ((chain: Chain, address: string) => Promise<WalletSnapshot>) | null,
): void {
  snapshotOverride = next;
}

export async function snapshotWallet(chain: Chain, address: string): Promise<WalletSnapshot> {
  if (snapshotOverride) return snapshotOverride(chain, address);
  const urls = rpcUrls(chain);
  let lastError: unknown;
  for (const url of urls) {
    try {
      return await snapshotOn(chain, address, url);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Wallet RPC check failed");
}
