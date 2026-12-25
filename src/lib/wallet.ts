export type Chain = "solana" | "base";

export type WalletSnapshot = {
  chain: Chain;
  address: string;
  rpc: string;
  balance: number;
  unit: "SOL" | "ETH";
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

const DEFAULT_RPC: Record<Chain, string> = {
  solana: process.env.KILLSWITCH_SOLANA_RPC || "https://api.mainnet-beta.solana.com",
  base: process.env.KILLSWITCH_BASE_RPC || "https://mainnet.base.org",
};

export function rpcUrl(chain: Chain): string {
  return DEFAULT_RPC[chain];
}

export function isSolanaAddress(address: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
}

export function isBaseAddress(address: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(address);
}

export function validateWallet(chain: string, address: string): string | null {
  if (chain !== "solana" && chain !== "base") return "Chain must be solana or base";
  if (chain === "solana" && !isSolanaAddress(address)) return "Invalid Solana address";
  if (chain === "base" && !isBaseAddress(address)) return "Invalid Base address";
  return null;
}

class RpcError extends Error {}

async function rpc(url: string, method: string, params: unknown[], timeoutMs = 20000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "killswitch/1.0" },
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

export async function baseSnapshot(address: string, url: string, lookbackBlocks = 24): Promise<WalletSnapshot> {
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
        const val = Number.parseInt(tx.value || "0x0", 16) / 1e18;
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
    chain: "base",
    address,
    rpc: url,
    balance: Number.parseInt(balHex, 16) / 1e18,
    unit: "ETH",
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
      detail: `${snapshot.chain} outflow ${obs} ${unit} across ${snapshot.outgoing_count} outgoing tx in window (cap ${opts.maxOutflow} ${unit})`,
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

export async function snapshotWallet(chain: Chain, address: string): Promise<WalletSnapshot> {
  const url = rpcUrl(chain);
  if (chain === "solana") return solanaSnapshot(address, url);
  return baseSnapshot(address, url);
}
