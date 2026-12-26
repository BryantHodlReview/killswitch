import {
  isChain,
  isEvmChain,
  rpcUrls,
  type Chain,
  type EvmChain,
} from "./wallet";

export type CounterpartyHit = {
  address: string;
  direction: "in" | "out" | "both";
  txCount: number;
  lastSeenAt: number;
};

export type CounterpartyFetch = (chain: Chain, address: string) => Promise<CounterpartyHit[]>;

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

class RpcError extends Error {}

let fetchOverride: CounterpartyFetch | null = null;

export function setCounterpartyFetchForTests(next: CounterpartyFetch | null): void {
  fetchOverride = next;
}

export function normalizeGraphAddress(chain: string, address: string): string {
  const trimmed = address.trim();
  if (isEvmChain(chain) || (chain === "bitcoin" && trimmed.toLowerCase().startsWith("bc1"))) {
    return trimmed.toLowerCase();
  }
  return trimmed;
}

async function rpc(url: string, method: string, params: unknown[], timeoutMs = 20000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "killswitch/1.8" },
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

async function httpJson(url: string, timeoutMs = 20000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "killswitch/1.8" },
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

function addHit(
  hits: Map<string, CounterpartyHit>,
  chain: Chain,
  self: string,
  raw: string | null | undefined,
  direction: "in" | "out",
  seenAt: number,
): void {
  if (!raw) return;
  const address = normalizeGraphAddress(chain, raw);
  if (!address || address === self) return;
  const current = hits.get(address);
  if (!current) {
    hits.set(address, { address, direction, txCount: 1, lastSeenAt: seenAt });
    return;
  }
  current.txCount += 1;
  current.lastSeenAt = Math.max(current.lastSeenAt, seenAt);
  if (current.direction !== direction) current.direction = "both";
}

async function solanaCounterparties(address: string, url: string): Promise<CounterpartyHit[]> {
  const self = normalizeGraphAddress("solana", address);
  const sigs = (await rpc(url, "getSignaturesForAddress", [address, { limit: 8 }])) as Array<{
    signature: string;
    blockTime?: number;
  }>;
  const hits = new Map<string, CounterpartyHit>();
  for (const sig of sigs || []) {
    type SolTx = {
      transaction?: { message?: { accountKeys?: Array<string | { pubkey: string }> } };
      meta?: { preBalances?: number[]; postBalances?: number[]; err?: unknown };
    };
    let tx: SolTx | null = null;
    try {
      tx = (await rpc(url, "getTransaction", [
        sig.signature,
        { encoding: "json", maxSupportedTransactionVersion: 1 },
      ])) as SolTx | null;
    } catch {
      continue;
    }
    if (!tx || tx.meta?.err) continue;
    const keys = (tx.transaction?.message?.accountKeys || []).map((key) => (typeof key === "string" ? key : key.pubkey));
    const index = keys.indexOf(address);
    if (index < 0) continue;
    const pre = tx.meta?.preBalances || [];
    const post = tx.meta?.postBalances || [];
    if (index >= pre.length || index >= post.length) continue;
    const walletDelta = post[index] - pre[index];
    const seenAt = sig.blockTime ?? Date.now() / 1000;
    for (let i = 0; i < keys.length; i += 1) {
      if (i === index || i >= pre.length || i >= post.length) continue;
      const delta = post[i] - pre[i];
      if (delta === 0) continue;
      const direction: "in" | "out" = walletDelta < 0 && delta > 0 ? "out" : walletDelta > 0 && delta < 0 ? "in" : walletDelta < 0 ? "out" : "in";
      addHit(hits, "solana", self, keys[i], direction, seenAt);
    }
  }
  return [...hits.values()];
}

async function evmCounterparties(chain: EvmChain, address: string, url: string): Promise<CounterpartyHit[]> {
  const self = normalizeGraphAddress(chain, address);
  const headHex = (await rpc(url, "eth_blockNumber", [])) as string;
  const head = Number.parseInt(headHex, 16);
  const start = Math.max(head - EVM_LOOKBACK[chain], 0);
  const hits = new Map<string, CounterpartyHit>();
  const blockNums: number[] = [];
  for (let n = head; n > start; n -= 1) blockNums.push(n);
  for (let i = 0; i < blockNums.length; i += 6) {
    const slice = blockNums.slice(i, i + 6);
    const blocks = await Promise.all(slice.map((n) => rpc(url, "eth_getBlockByNumber", ["0x" + n.toString(16), true])));
    for (let j = 0; j < slice.length; j += 1) {
      const block = blocks[j] as {
        timestamp?: string;
        transactions?: Array<{ from?: string; to?: string }>;
      } | null;
      if (!block) continue;
      const seenAt = Number.parseInt(block.timestamp || "0x0", 16) || Date.now() / 1000;
      for (const tx of block.transactions || []) {
        const from = (tx.from || "").toLowerCase();
        const to = (tx.to || "").toLowerCase();
        if (from === self) addHit(hits, chain, self, to, "out", seenAt);
        else if (to === self) addHit(hits, chain, self, from, "in", seenAt);
      }
    }
  }
  return [...hits.values()];
}

async function bitcoinCounterparties(address: string, apiBase: string): Promise<CounterpartyHit[]> {
  const self = normalizeGraphAddress("bitcoin", address);
  const rows = (await httpJson(`${apiBase.replace(/\/$/, "")}/address/${encodeURIComponent(address)}/txs`)) as Array<{
    status?: { block_time?: number };
    vin?: Array<{ prevout?: { scriptpubkey_address?: string } }>;
    vout?: Array<{ scriptpubkey_address?: string }>;
  }>;
  const hits = new Map<string, CounterpartyHit>();
  for (const tx of rows || []) {
    const seenAt = tx.status?.block_time ?? Date.now() / 1000;
    const inputs = (tx.vin || []).map((vin) => vin.prevout?.scriptpubkey_address).filter(Boolean) as string[];
    const outputs = (tx.vout || []).map((vout) => vout.scriptpubkey_address).filter(Boolean) as string[];
    const spent = inputs.some((item) => normalizeGraphAddress("bitcoin", item) === self);
    const received = outputs.some((item) => normalizeGraphAddress("bitcoin", item) === self);
    if (spent) {
      for (const output of outputs) addHit(hits, "bitcoin", self, output, "out", seenAt);
    }
    if (received) {
      for (const input of inputs) addHit(hits, "bitcoin", self, input, "in", seenAt);
    }
  }
  return [...hits.values()];
}

async function fetchOn(chain: Chain, address: string, url: string): Promise<CounterpartyHit[]> {
  switch (chain) {
    case "solana":
      return solanaCounterparties(address, url);
    case "base":
    case "ethereum":
    case "arbitrum":
    case "worldchain":
    case "bnb":
    case "polygon":
    case "optimism":
    case "avalanche":
      return evmCounterparties(chain, address, url);
    case "bitcoin":
      return bitcoinCounterparties(address, url);
    default: {
      const exhaustive: never = chain;
      throw new Error(`Unsupported chain ${exhaustive}`);
    }
  }
}

export async function fetchCounterparties(chain: Chain, address: string): Promise<CounterpartyHit[]> {
  if (fetchOverride) return fetchOverride(chain, address);
  if (!isChain(chain)) throw new Error("Unsupported chain");
  const urls = rpcUrls(chain);
  let lastError: unknown;
  for (const url of urls) {
    try {
      return await fetchOn(chain, address, url);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Counterparty RPC check failed");
}
