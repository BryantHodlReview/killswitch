import {
  MAX_USD,
  PRO_USD,
  ZATOSHIS_PER_ZEC,
  ZCASH_RECEIVING_ADDRESS,
} from "./billing-public";
import { isZcashTransparentAddress, zcashAddressFromPublicKey } from "./payment-proof";
import type { PlanId } from "./plans";

export type ZcashPaymentTx = {
  txid: string;
  confirmed: boolean;
  outputs: Array<{ address: string; zatoshis: bigint }>;
  inputAddresses: string[];
};

export type ZcashVerifiedPayment = {
  ok: true;
  tier: Exclude<PlanId, "free">;
  asset: "ZEC";
  amount: number;
  recipient: string;
  usdPrice: number;
};

export type ZcashPaymentFailure = { ok: false; error: string };

type ZcashFetcher = (txid: string) => Promise<ZcashPaymentTx | null>;
type PriceFetcher = () => Promise<number>;

let zcashFetcher: ZcashFetcher | null = null;
let priceFetcher: PriceFetcher | null = null;
let cachedPrice: { usd: number; at: number } | null = null;

const TXID_RE = /^[0-9a-f]{64}$/;

export function setZcashTxFetcher(next: ZcashFetcher | null): void {
  zcashFetcher = next;
}

export function setZecPriceFetcher(next: PriceFetcher | null): void {
  priceFetcher = next;
  cachedPrice = null;
}

export function isZcashTxid(value: string): boolean {
  return TXID_RE.test(value.trim().toLowerCase());
}

export function normalizeZcashTxid(value: string): string {
  return value.trim().toLowerCase();
}

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      ...init,
      headers: { Accept: "application/json", "User-Agent": "killswitch/1.0", ...(init.headers || {}) },
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function zatoshis(value: unknown): bigint | null {
  if (typeof value === "bigint") return value >= 0n ? value : null;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return BigInt(Math.trunc(value));
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  return null;
}

function fromBlockchair(txid: string, payload: unknown): ZcashPaymentTx | null {
  const root = payload as { data?: Record<string, { transaction?: { block_id?: number }; inputs?: Array<{ recipient?: string }>; outputs?: Array<{ recipient?: string; value?: unknown }> }> };
  const row = root.data?.[txid];
  if (!row) return null;
  const blockId = Number(row.transaction?.block_id ?? -1);
  return {
    txid,
    confirmed: blockId > 0,
    outputs: (row.outputs || [])
      .map((output) => {
        const amount = zatoshis(output.value);
        return output.recipient && amount != null ? { address: output.recipient, zatoshis: amount } : null;
      })
      .filter((output): output is { address: string; zatoshis: bigint } => output != null),
    inputAddresses: (row.inputs || []).map((input) => String(input.recipient || "")).filter(Boolean),
  };
}

function fromZecBlock(txid: string, payload: unknown): ZcashPaymentTx | null {
  const row = (payload as { data?: { txid?: string; status?: string; confirmations?: number; blockHeight?: string | number; inputs?: Array<{ address?: string }>; outputs?: Array<{ address?: string; value?: unknown }> } }).data;
  if (!row || String(row.txid || "").toLowerCase() !== txid) return null;
  const height = Number(row.blockHeight || 0);
  const confirmations = Number(row.confirmations || 0);
  return {
    txid,
    confirmed: row.status === "confirmed" || confirmations >= 1 || height > 0,
    outputs: (row.outputs || [])
      .map((output) => {
        const amount = zatoshis(output.value);
        return output.address && amount != null ? { address: output.address, zatoshis: amount } : null;
      })
      .filter((output): output is { address: string; zatoshis: bigint } => output != null),
    inputAddresses: (row.inputs || []).map((input) => String(input.address || "")).filter(Boolean),
  };
}

function fromZcashWatch(txid: string, payload: unknown): ZcashPaymentTx | null {
  const row = payload as {
    hash?: string;
    blockHeight?: number | null;
    inputs?: Array<{ address?: string }>;
    outputs?: Array<{ address?: string; valueZat?: unknown }>;
  };
  if (String(row.hash || "").toLowerCase() !== txid) return null;
  return {
    txid,
    confirmed: Number(row.blockHeight || 0) > 0,
    outputs: (row.outputs || [])
      .map((output) => {
        const amount = zatoshis(output.valueZat);
        return output.address && amount != null ? { address: output.address, zatoshis: amount } : null;
      })
      .filter((output): output is { address: string; zatoshis: bigint } => output != null),
    inputAddresses: (row.inputs || []).map((input) => String(input.address || "")).filter(Boolean),
  };
}

function pubkeyFromScriptSig(scriptHex: string): string | null {
  if (!/^[0-9a-fA-F]+$/.test(scriptHex) || scriptHex.length < 66) return null;
  const bytes = Buffer.from(scriptHex, "hex");
  const keyLength = bytes[bytes.length - 34] === 33 ? 33 : bytes[bytes.length - 66] === 65 ? 65 : 0;
  if (!keyLength) return null;
  const key = bytes.subarray(bytes.length - keyLength);
  if (keyLength === 33 && key[0] !== 0x02 && key[0] !== 0x03) return null;
  if (keyLength === 65 && key[0] !== 0x04) return null;
  return zcashAddressFromPublicKey(key);
}

function fromTatum(txid: string, payload: unknown): ZcashPaymentTx | null {
  const row = (payload as { result?: { txid?: string; confirmations?: number; vin?: Array<{ scriptSig?: { hex?: string } }>; vout?: Array<{ valueZat?: unknown; scriptPubKey?: { addresses?: string[] } }> } }).result;
  if (!row || String(row.txid || "").toLowerCase() !== txid) return null;
  return {
    txid,
    confirmed: Number(row.confirmations || 0) >= 1,
    outputs: (row.vout || [])
      .map((output) => {
        const amount = zatoshis(output.valueZat);
        const address = output.scriptPubKey?.addresses?.[0];
        return address && amount != null ? { address, zatoshis: amount } : null;
      })
      .filter((output): output is { address: string; zatoshis: bigint } => output != null),
    inputAddresses: (row.vin || [])
      .map((input) => pubkeyFromScriptSig(String(input.scriptSig?.hex || "")))
      .filter((address): address is string => Boolean(address)),
  };
}

export async function fetchZcashTx(txidRaw: string): Promise<ZcashPaymentTx | null> {
  const txid = normalizeZcashTxid(txidRaw);
  if (!isZcashTxid(txid)) return null;
  if (zcashFetcher) return zcashFetcher(txid);

  const attempts: Array<() => Promise<ZcashPaymentTx | null>> = [
    async () => fromBlockchair(txid, await fetchJson(`https://api.blockchair.com/zcash/dashboards/transaction/${txid}`)),
    async () => fromZecBlock(txid, await fetchJson(`https://api.zecblock.com/v1/transactions/${txid}`)),
    async () => fromZcashWatch(txid, await fetchJson(`https://zcashwatch.com/api/v1/tx/${txid}`)),
    async () =>
      fromTatum(
        txid,
        await fetchJson("https://zcash-mainnet.gateway.tatum.io", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getrawtransaction", params: [txid, 1] }),
        }),
      ),
  ];

  let sawResponse = false;
  for (const attempt of attempts) {
    try {
      const tx = await attempt();
      sawResponse = true;
      if (tx) return tx;
    } catch {
      // Try the next public explorer.
    }
  }
  if (!sawResponse) throw new Error("Could not verify the Zcash transaction. Try again in a moment.");
  return null;
}

async function readCoinGeckoPrice(): Promise<number> {
  const data = (await fetchJson("https://api.coingecko.com/api/v3/simple/price?ids=zcash&vs_currencies=usd")) as {
    zcash?: { usd?: number };
  };
  const price = Number(data.zcash?.usd);
  if (!Number.isFinite(price) || price <= 0) throw new Error("CoinGecko price unavailable");
  return price;
}

async function readCoinbasePrice(): Promise<number> {
  const data = (await fetchJson("https://api.coinbase.com/v2/prices/ZEC-USD/spot")) as {
    data?: { amount?: string };
  };
  const price = Number(data.data?.amount);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Coinbase price unavailable");
  return price;
}

export async function fetchZecUsdPrice(): Promise<number> {
  if (priceFetcher) return priceFetcher();
  if (cachedPrice && Date.now() - cachedPrice.at < 60_000) return cachedPrice.usd;
  const prices: number[] = [];
  for (const reader of [readCoinGeckoPrice, readCoinbasePrice]) {
    try {
      prices.push(await reader());
    } catch {
      // Use whichever public spot price is available.
    }
  }
  if (prices.length === 0) throw new Error("Could not read a public ZEC-USD price. Try again in a moment.");
  const usd = Math.min(...prices);
  cachedPrice = { usd, at: Date.now() };
  return usd;
}

export function zecReceived(tx: ZcashPaymentTx, recipient = ZCASH_RECEIVING_ADDRESS): bigint {
  return tx.outputs
    .filter((output) => output.address === recipient)
    .reduce((total, output) => total + output.zatoshis, 0n);
}

export function tierFromZec(zatoshisReceived: bigint, usdPrice: number): ZcashVerifiedPayment | ZcashPaymentFailure {
  if (zatoshisReceived <= 0n) {
    return {
      ok: false,
      error: `No Zcash payment to ${ZCASH_RECEIVING_ADDRESS} was found in this transaction.`,
    };
  }
  const usd = (Number(zatoshisReceived) / ZATOSHIS_PER_ZEC) * usdPrice;
  const amount = Number(zatoshisReceived) / ZATOSHIS_PER_ZEC;
  if (usd + 0.01 >= MAX_USD) {
    return { ok: true, tier: "max", asset: "ZEC", amount, recipient: ZCASH_RECEIVING_ADDRESS, usdPrice };
  }
  if (usd + 0.01 >= PRO_USD) {
    return { ok: true, tier: "pro", asset: "ZEC", amount, recipient: ZCASH_RECEIVING_ADDRESS, usdPrice };
  }
  return {
    ok: false,
    error: `This Zcash payment is worth about $${usd.toFixed(2)} at the current spot price. Send at least $${PRO_USD.toFixed(2)} of ZEC for Pro, or $${MAX_USD.toFixed(2)} for Max.`,
  };
}

export function verifyZcashPayment(
  tx: ZcashPaymentTx | null,
  usdPrice: number,
): ZcashVerifiedPayment | ZcashPaymentFailure {
  if (!tx) return { ok: false, error: "Zcash transaction not found or not confirmed yet." };
  if (!tx.confirmed) return { ok: false, error: "Zcash transaction must be confirmed on-chain before it can be redeemed." };
  return tierFromZec(zecReceived(tx), usdPrice);
}

export function verifyZcashSender(
  tx: ZcashPaymentTx,
  senderRaw: string,
): ZcashPaymentFailure | { ok: true; sender: string } {
  const sender = senderRaw.trim();
  if (!isZcashTransparentAddress(sender)) {
    return { ok: false, error: "Enter the transparent Zcash t1 address that sent the payment." };
  }
  if (sender === ZCASH_RECEIVING_ADDRESS) {
    return { ok: false, error: "The sending wallet must be the wallet that paid, not the Killswitch receiving address." };
  }
  if (tx.inputAddresses.length === 0) {
    return {
      ok: false,
      error: "This Zcash payment has no transparent sender. Send from a transparent t1 address so the paying wallet can be confirmed.",
    };
  }
  if (!tx.inputAddresses.includes(sender)) {
    return { ok: false, error: "That Zcash address did not send this transaction. Enter the transparent address that paid." };
  }
  return { ok: true, sender };
}

export function requiredZec(usd: number, price: number): number {
  return Math.ceil((usd / price) * ZATOSHIS_PER_ZEC) / ZATOSHIS_PER_ZEC;
}
