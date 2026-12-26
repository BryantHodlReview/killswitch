import {
  MAX_SOL_MIN,
  MAX_USD,
  MAX_USDC_MIN,
  PRO_SOL_MIN,
  PRO_USD,
  PRO_USDC_MIN,
  RECEIVING_ADDRESS,
  USDC_MINT,
  ZCASH_RECEIVING_ADDRESS,
} from "./billing-public";
import { sql, sqlOne } from "./db";
import { newId, nowSeconds, randomToken } from "./ids";
import {
  paymentConfirmationMessage,
  verifySolanaMessage,
  verifyZcashMessage,
} from "./payment-proof";
import { getAccountPlan, PLAN_PERIOD_S, planRank, type PlanId } from "./plans";
import { isSolanaAddress } from "./wallet";
import {
  fetchZcashTx,
  fetchZecUsdPrice,
  isZcashTxid,
  normalizeZcashTxid,
  requiredZec,
  verifyZcashPayment,
  verifyZcashSender,
  type ZcashPaymentTx,
} from "./zcash";

export {
  MAX_SOL_MIN,
  MAX_USD,
  MAX_USDC_MIN,
  PRO_SOL_MIN,
  PRO_USD,
  PRO_USDC_MIN,
  RECEIVING_ADDRESS,
  USDC_MINT,
  ZCASH_RECEIVING_ADDRESS,
} from "./billing-public";

export const PRO_USDC_RAW = 9_990_000n;
export const MAX_USDC_RAW = 19_990_000n;
export const PRO_SOL_LAMPORTS = 65_000_000n;
export const MAX_SOL_LAMPORTS = 130_000_000n;

const SOLANA_RPC = process.env.KILLSWITCH_SOLANA_RPC || "https://api.mainnet-beta.solana.com";
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

export type TokenBalance = {
  mint?: string;
  owner?: string;
  uiTokenAmount?: { amount?: string; decimals?: number; uiAmount?: number | null };
};

export type PaymentTx = {
  confirmationStatus: string | null;
  err: unknown;
  accountKeys: string[];
  preBalances: number[];
  postBalances: number[];
  preTokenBalances: TokenBalance[];
  postTokenBalances: TokenBalance[];
};

export type VerifiedPayment = {
  ok: true;
  tier: Exclude<PlanId, "free">;
  asset: "SOL" | "USDC";
  amount: number;
  recipient: string;
};

export type PaymentFailure = { ok: false; error: string };

type TxFetcher = (signature: string) => Promise<PaymentTx | null>;

let txFetcher: TxFetcher | null = null;

export function setPaymentTxFetcher(next: TxFetcher | null): void {
  txFetcher = next;
}

export function isSolanaSignature(value: string): boolean {
  return SIG_RE.test(value);
}

function tokenRaw(balance: TokenBalance | undefined): bigint {
  const amount = balance?.uiTokenAmount?.amount;
  if (!amount || !/^\d+$/.test(amount)) return 0n;
  return BigInt(amount);
}

function usdcBalance(rows: TokenBalance[], owner: string): bigint {
  return rows
    .filter((row) => row.mint === USDC_MINT && row.owner === owner)
    .reduce((total, row) => total + tokenRaw(row), 0n);
}

function usdcCredit(tx: PaymentTx, owner: string): bigint {
  const delta = usdcBalance(tx.postTokenBalances, owner) - usdcBalance(tx.preTokenBalances, owner);
  return delta > 0n ? delta : 0n;
}

function usdcDebit(tx: PaymentTx, owner: string): bigint {
  const delta = usdcBalance(tx.preTokenBalances, owner) - usdcBalance(tx.postTokenBalances, owner);
  return delta > 0n ? delta : 0n;
}

function solDelta(tx: PaymentTx, address: string): bigint {
  const index = tx.accountKeys.indexOf(address);
  if (index < 0 || index >= tx.preBalances.length || index >= tx.postBalances.length) return 0n;
  return BigInt(Math.trunc(tx.postBalances[index])) - BigInt(Math.trunc(tx.preBalances[index]));
}

function solCredit(tx: PaymentTx, recipient: string): bigint {
  const delta = solDelta(tx, recipient);
  return delta > 0n ? delta : 0n;
}

function solDebit(tx: PaymentTx, sender: string): bigint {
  const delta = solDelta(tx, sender);
  return delta < 0n ? -delta : 0n;
}

function tierFromCredits(solLamports: bigint, usdcRaw: bigint): VerifiedPayment | PaymentFailure {
  const maxSol = solLamports >= MAX_SOL_LAMPORTS;
  const maxUsdc = usdcRaw >= MAX_USDC_RAW;
  const proSol = solLamports >= PRO_SOL_LAMPORTS;
  const proUsdc = usdcRaw >= PRO_USDC_RAW;
  if (maxSol || maxUsdc) {
    if (maxUsdc && (!maxSol || usdcRaw * 1_000_000_000n >= solLamports * MAX_USDC_RAW)) {
      return {
        ok: true,
        tier: "max",
        asset: "USDC",
        amount: Number(usdcRaw) / 1_000_000,
        recipient: RECEIVING_ADDRESS,
      };
    }
    return {
      ok: true,
      tier: "max",
      asset: "SOL",
      amount: Number(solLamports) / 1_000_000_000,
      recipient: RECEIVING_ADDRESS,
    };
  }
  if (proSol || proUsdc) {
    if (proUsdc && (!proSol || usdcRaw * 1_000_000_000n >= solLamports * PRO_USDC_RAW)) {
      return {
        ok: true,
        tier: "pro",
        asset: "USDC",
        amount: Number(usdcRaw) / 1_000_000,
        recipient: RECEIVING_ADDRESS,
      };
    }
    return {
      ok: true,
      tier: "pro",
      asset: "SOL",
      amount: Number(solLamports) / 1_000_000_000,
      recipient: RECEIVING_ADDRESS,
    };
  }
  if (solLamports > 0n || usdcRaw > 0n) {
    return {
      ok: false,
      error:
        "Payment is below the Pro threshold. Send at least 9.99 USDC or 0.065 SOL for Pro, or 19.99 USDC or 0.13 SOL for Max.",
    };
  }
  return {
    ok: false,
    error: `No qualifying USDC or SOL payment to ${RECEIVING_ADDRESS} was found in this transaction.`,
  };
}

export function verifyPaymentTx(tx: PaymentTx | null): VerifiedPayment | PaymentFailure {
  if (!tx) return { ok: false, error: "Transaction not found or not confirmed yet." };
  const status = (tx.confirmationStatus || "").toLowerCase();
  if (status !== "confirmed" && status !== "finalized") {
    return { ok: false, error: "Transaction must be confirmed or finalized on Solana before it can be redeemed." };
  }
  if (tx.err) return { ok: false, error: "Transaction failed on-chain and cannot be redeemed." };
  return tierFromCredits(solCredit(tx, RECEIVING_ADDRESS), usdcCredit(tx, RECEIVING_ADDRESS));
}

export function verifyPaymentSender(
  tx: PaymentTx,
  payment: VerifiedPayment,
  senderRaw: string,
): PaymentFailure | { ok: true; sender: string } {
  const sender = senderRaw.trim();
  if (!isSolanaAddress(sender)) {
    return { ok: false, error: "Enter the Solana wallet address that sent the payment." };
  }
  if (sender === RECEIVING_ADDRESS) {
    return { ok: false, error: "The sending wallet must be the wallet that paid, not the Killswitch receiving address." };
  }
  if (payment.asset === "SOL") {
    const paid = solDebit(tx, sender);
    const credited = solCredit(tx, RECEIVING_ADDRESS);
    if (credited <= 0n || paid < credited) {
      return {
        ok: false,
        error: "That wallet did not send this SOL payment. Enter the wallet that paid the transaction.",
      };
    }
    return { ok: true, sender };
  }
  if (payment.asset === "USDC") {
    const paid = usdcDebit(tx, sender);
    const credited = usdcCredit(tx, RECEIVING_ADDRESS);
    if (credited <= 0n || paid < credited) {
      return {
        ok: false,
        error: "That wallet did not send this USDC payment. Enter the wallet that paid the transaction.",
      };
    }
    return { ok: true, sender };
  }
  const exhaustive: never = payment.asset;
  return exhaustive;
}

class RpcError extends Error {}

async function rpc(method: string, params: unknown[], timeoutMs = 20000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(SOLANA_RPC, {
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

function accountKeysFromTx(tx: {
  transaction?: { message?: { accountKeys?: Array<string | { pubkey?: string }> } };
  meta?: { loadedAddresses?: { writable?: string[]; readonly?: string[] } };
}): string[] {
  const keys = (tx.transaction?.message?.accountKeys || []).map((key) =>
    typeof key === "string" ? key : String(key.pubkey || ""),
  );
  const loaded = tx.meta?.loadedAddresses;
  return [...keys, ...(loaded?.writable || []), ...(loaded?.readonly || [])];
}

export async function fetchPaymentTx(signature: string): Promise<PaymentTx | null> {
  if (txFetcher) return txFetcher(signature);
  const statuses = (await rpc("getSignatureStatuses", [[signature], { searchTransactionHistory: true }])) as {
    value?: Array<{ confirmationStatus?: string; err?: unknown } | null>;
  };
  const status = statuses?.value?.[0] ?? null;
  const raw = (await rpc("getTransaction", [
    signature,
    { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 },
  ])) as {
    transaction?: { message?: { accountKeys?: Array<string | { pubkey?: string }> } };
    meta?: {
      err?: unknown;
      preBalances?: number[];
      postBalances?: number[];
      preTokenBalances?: TokenBalance[];
      postTokenBalances?: TokenBalance[];
      loadedAddresses?: { writable?: string[]; readonly?: string[] };
    };
  } | null;
  if (!raw) return null;
  return {
    confirmationStatus: status?.confirmationStatus ?? "confirmed",
    err: raw.meta?.err ?? status?.err ?? null,
    accountKeys: accountKeysFromTx(raw),
    preBalances: raw.meta?.preBalances || [],
    postBalances: raw.meta?.postBalances || [],
    preTokenBalances: raw.meta?.preTokenBalances || [],
    postTokenBalances: raw.meta?.postTokenBalances || [],
  };
}

export type PaymentChain = "solana" | "zcash";

export type RedeemResult = {
  tier: Exclude<PlanId, "free">;
  asset: "SOL" | "USDC" | "ZEC";
  amount: number;
  expires_at: number;
  extended: boolean;
};

export type PaymentChallenge = {
  challenge_id: string;
  message: string;
  expires_at: number;
  chain: PaymentChain;
  tier: Exclude<PlanId, "free">;
  asset: "SOL" | "USDC" | "ZEC";
  amount: number;
};

type VerifiedClaim = {
  chain: PaymentChain;
  txId: string;
  payer: string;
  tier: Exclude<PlanId, "free">;
  asset: "SOL" | "USDC" | "ZEC";
  amount: number;
  recipient: string;
  usdPrice: number | null;
};

const CHALLENGE_TTL_S = 15 * 60;

function isPaymentChain(value: string): value is PaymentChain {
  return value === "solana" || value === "zcash";
}

async function assertNotRedeemed(txId: string): Promise<void> {
  const existing = await sqlOne<{ user_id: string }>("select user_id from payments where tx_signature = $1", [txId]);
  if (existing) throw new Error("This transaction has already been redeemed.");
}

async function verifySolanaClaim(txIdRaw: string, senderRaw: string): Promise<VerifiedClaim> {
  const signature = txIdRaw.trim();
  if (!isSolanaSignature(signature)) throw new Error("Paste a valid Solana transaction signature.");
  if (!isSolanaAddress(senderRaw.trim())) throw new Error("Enter the Solana wallet address that sent the payment.");
  await assertNotRedeemed(signature);

  let tx: PaymentTx | null;
  try {
    tx = await fetchPaymentTx(signature);
  } catch {
    throw new Error("Could not verify the transaction on Solana. Try again in a moment.");
  }
  const verified = verifyPaymentTx(tx);
  if (!verified.ok) throw new Error(verified.error);
  if (!tx) throw new Error("Transaction not found or not confirmed yet.");
  const sender = verifyPaymentSender(tx, verified, senderRaw);
  if (!sender.ok) throw new Error(sender.error);
  return {
    chain: "solana",
    txId: signature,
    payer: sender.sender,
    tier: verified.tier,
    asset: verified.asset,
    amount: verified.amount,
    recipient: RECEIVING_ADDRESS,
    usdPrice: null,
  };
}

async function verifyZcashClaim(txIdRaw: string, senderRaw: string, usdPrice?: number): Promise<VerifiedClaim> {
  const txid = normalizeZcashTxid(txIdRaw);
  if (!isZcashTxid(txid)) throw new Error("Paste a valid Zcash transaction id.");
  await assertNotRedeemed(txid);

  let tx: ZcashPaymentTx | null;
  let price = usdPrice;
  try {
    tx = await fetchZcashTx(txid);
    if (price == null) price = await fetchZecUsdPrice();
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "Could not verify the Zcash transaction. Try again in a moment.");
  }
  const verified = verifyZcashPayment(tx, price);
  if (!verified.ok) throw new Error(verified.error);
  if (!tx) throw new Error("Zcash transaction not found or not confirmed yet.");
  const sender = verifyZcashSender(tx, senderRaw);
  if (!sender.ok) throw new Error(sender.error);
  return {
    chain: "zcash",
    txId: txid,
    payer: sender.sender,
    tier: verified.tier,
    asset: "ZEC",
    amount: verified.amount,
    recipient: ZCASH_RECEIVING_ADDRESS,
    usdPrice: price,
  };
}

async function verifyClaim(chain: PaymentChain, txId: string, sender: string, usdPrice?: number): Promise<VerifiedClaim> {
  if (chain === "solana") return verifySolanaClaim(txId, sender);
  if (chain === "zcash") return verifyZcashClaim(txId, sender, usdPrice);
  const exhaustive: never = chain;
  return exhaustive;
}

function renewError(tier: Exclude<PlanId, "free">): string {
  switch (tier) {
    case "pro":
      return "This payment covers Pro. Send at least 19.99 USDC, 0.13 SOL, or $19.99 of ZEC to renew Max.";
    case "max":
      return "This payment covers Max. Send at least 19.99 USDC, 0.13 SOL, or $19.99 of ZEC to renew Max.";
    default: {
      const exhaustive: never = tier;
      return exhaustive;
    }
  }
}

async function activateClaim(userId: string, claim: VerifiedClaim, now: number): Promise<RedeemResult> {
  const current = await getAccountPlan(userId, now);
  if (planRank(current.id) > planRank(claim.tier) && current.expiresAt != null && current.expiresAt > now) {
    throw new Error(renewError(claim.tier));
  }

  const sameOrHigherActive =
    current.expiresAt != null && current.expiresAt > now && planRank(current.id) >= planRank(claim.tier);
  const base = sameOrHigherActive ? Math.max(now, current.expiresAt!) : now;
  const expiresAt = base + PLAN_PERIOD_S;
  const paymentId = newId();

  try {
    await sql(
      `insert into payments (id, user_id, tx_signature, tier, asset, amount, recipient, verified_at, plan_expires_at, chain, payer)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        paymentId,
        userId,
        claim.txId,
        claim.tier,
        claim.asset,
        claim.amount,
        claim.recipient,
        now,
        expiresAt,
        claim.chain,
        claim.payer,
      ],
    );
  } catch {
    throw new Error("This transaction has already been redeemed.");
  }

  await sql("update users set plan = $1, plan_expires_at = $2 where id = $3", [claim.tier, expiresAt, userId]);
  return {
    tier: claim.tier,
    asset: claim.asset,
    amount: claim.amount,
    expires_at: expiresAt,
    extended: sameOrHigherActive,
  };
}

export async function issuePaymentChallenge(
  userId: string,
  chainRaw: string,
  txId: string,
  sender: string,
  now = nowSeconds(),
): Promise<PaymentChallenge> {
  const chain = chainRaw.trim().toLowerCase();
  if (!isPaymentChain(chain)) throw new Error("Choose Solana or Zcash.");
  const user = await sqlOne<{ id: string; email: string }>("select id, email from users where id = $1", [userId]);
  if (!user) throw new Error("Sign in required");
  const claim = await verifyClaim(chain, txId, sender);
  const expiresAt = now + CHALLENGE_TTL_S;
  const nonce = randomToken(16);
  const message = paymentConfirmationMessage({
    email: user.email,
    userId: user.id,
    chain,
    txId: claim.txId,
    payer: claim.payer,
    nonce,
    expiresAt,
  });
  const challengeId = newId();
  await sql(
    `insert into payment_challenges
      (id, user_id, chain, tx_id, payer, message, tier, asset, amount, usd_price, expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      challengeId,
      userId,
      chain,
      claim.txId,
      claim.payer,
      message,
      claim.tier,
      claim.asset,
      claim.amount,
      claim.usdPrice,
      expiresAt,
    ],
  );
  return {
    challenge_id: challengeId,
    message,
    expires_at: expiresAt,
    chain,
    tier: claim.tier,
    asset: claim.asset,
    amount: claim.amount,
  };
}

export async function confirmPaymentChallenge(
  userId: string,
  challengeIdRaw: string,
  walletSignatureRaw: string,
  now = nowSeconds(),
): Promise<RedeemResult> {
  const challengeId = challengeIdRaw.trim();
  const walletSignature = walletSignatureRaw.trim();
  if (!challengeId) throw new Error("Start the payment confirmation again.");
  if (!walletSignature) throw new Error("Sign the confirmation with the paying wallet, or paste that wallet signature.");

  const challenge = await sqlOne<{
    id: string;
    user_id: string;
    chain: string;
    tx_id: string;
    payer: string;
    message: string;
    usd_price: number | null;
    expires_at: number;
    used_at: number | null;
  }>(
    `select id, user_id, chain, tx_id, payer, message, usd_price, expires_at, used_at
     from payment_challenges where id = $1`,
    [challengeId],
  );
  if (!challenge || challenge.user_id !== userId) throw new Error("Start the payment confirmation again.");
  if (challenge.used_at != null) throw new Error("This confirmation was already used. Start again if the plan is not active.");
  if (challenge.expires_at <= now) throw new Error("This confirmation expired. Create a new one and sign it.");
  if (!isPaymentChain(challenge.chain)) throw new Error("Start the payment confirmation again.");

  const signed =
    challenge.chain === "solana"
      ? verifySolanaMessage(challenge.payer, challenge.message, walletSignature)
      : verifyZcashMessage(challenge.payer, challenge.message, walletSignature);
  if (!signed) {
    throw new Error("That signature does not match the paying wallet. Sign the confirmation with the wallet that paid.");
  }

  const claim = await verifyClaim(
    challenge.chain,
    challenge.tx_id,
    challenge.payer,
    challenge.usd_price ?? undefined,
  );
  const marked = await sql<{ id: string }>(
    "update payment_challenges set used_at = $1 where id = $2 and user_id = $3 and used_at is null returning id",
    [now, challenge.id, userId],
  );
  if (marked.length === 0) throw new Error("This confirmation was already used. Start again if the plan is not active.");
  return activateClaim(userId, claim, now);
}

export async function redeemPayment(
  userId: string,
  signatureRaw: string,
  senderRaw: string,
  walletSignatureRaw: string,
  now = nowSeconds(),
): Promise<RedeemResult> {
  const challenge = await issuePaymentChallenge(userId, "solana", signatureRaw, senderRaw, now);
  return confirmPaymentChallenge(userId, challenge.challenge_id, walletSignatureRaw, now);
}

export async function billingPublicInfo() {
  let zecUsd: number | null = null;
  try {
    zecUsd = await fetchZecUsdPrice();
  } catch {
    zecUsd = null;
  }
  return {
    receiving_address: RECEIVING_ADDRESS,
    usdc_mint: USDC_MINT,
    zcash_receiving_address: ZCASH_RECEIVING_ADDRESS,
    zec_usd: zecUsd,
    zec_pro_min: zecUsd ? requiredZec(PRO_USD, zecUsd) : null,
    zec_max_min: zecUsd ? requiredZec(MAX_USD, zecUsd) : null,
    period_days: 30,
    tiers: {
      free: { price_usd: 0, bots: 1, wallets: 1 },
      pro: { price_usd: PRO_USD, usdc_min: PRO_USDC_MIN, sol_min: PRO_SOL_MIN, bots: 5, wallets: 5 },
      max: { price_usd: MAX_USD, usdc_min: MAX_USDC_MIN, sol_min: MAX_SOL_MIN, bots: "unlimited", wallets: "unlimited" },
    },
  };
}
