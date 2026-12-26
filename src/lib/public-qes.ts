import { evaluateQes, DEFAULT_QES_HOT_CAP, type QesGrade, type QesReport } from "./qes";
import { detectPublicChain, shareOnXText } from "./public-qes-shared";
import {
  chainLabel,
  isChain,
  isEvmChain,
  snapshotWallet,
  validateWallet,
  type Chain,
  type WalletSnapshot,
} from "./wallet";

export { detectPublicChain, EVM_QUICK_CHAINS, shareOnXText, shareOnXUrl } from "./public-qes-shared";

export type PublicQesScan = {
  chain: Chain;
  chainLabel: string;
  address: string;
  truncatedAddress: string;
  exposureTier: QesGrade;
  pubkeyExposed: boolean;
  txCount: number | null;
  exposureEvidence: string;
  summary: string;
  recommendation: string;
  scannedAt: string;
  shareText: string;
  reportText: string;
};

export function normalizePublicAddress(chain: Chain, address: string): string {
  const trimmed = address.trim();
  if (isEvmChain(chain) || (chain === "bitcoin" && trimmed.toLowerCase().startsWith("bc1"))) {
    return trimmed.toLowerCase();
  }
  return trimmed;
}

export function truncatePublicAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function txCountFor(snapshot: WalletSnapshot, qes: QesReport): number | null {
  if (snapshot.chain === "solana") return snapshot.outgoing_count;
  if (qes.nonce != null) return qes.nonce;
  const txCount = snapshot.extra?.tx_count;
  return typeof txCount === "number" && Number.isFinite(txCount) ? txCount : snapshot.outgoing_count;
}

function summaryFor(chain: Chain, qes: QesReport): string {
  if (qes.grade === "HIGH") {
    return `${chainLabel(chain)} public key is exposed on-chain and the live balance is above the default QES hot-wallet cap.`;
  }
  if (qes.grade === "ELEVATED") {
    return `${chainLabel(chain)} public key is already visible on-chain, so this address is in the elevated quantum-exposure tier.`;
  }
  return `${chainLabel(chain)} address is still hash-shielded on-chain, so this scan grades the exposure LOW.`;
}

function recommendationFor(qes: QesReport): string {
  if (qes.grade === "HIGH") {
    return "Move excess hot-wallet value to a fresh hash-shielded address and start the 30-day free trial for continuous drain monitoring.";
  }
  if (qes.grade === "ELEVATED") {
    return "Keep this hot wallet lean and start the 30-day free trial to watch balance, outflow, and drain velocity around the clock.";
  }
  return "Avoid a first spend from this address if you want it to stay hash-shielded, and start the 30-day free trial for continuous monitoring.";
}

export function buildPublicQesScan(snapshot: WalletSnapshot, scannedAt = new Date()): PublicQesScan {
  const qes = evaluateQes(snapshot, DEFAULT_QES_HOT_CAP);
  const address = normalizePublicAddress(snapshot.chain, snapshot.address);
  const txCount = txCountFor(snapshot, qes);
  const exposureEvidence =
    txCount == null ? qes.exposure : `${qes.exposure}; live tx/spend count ${txCount}`;
  const scan: PublicQesScan = {
    chain: snapshot.chain,
    chainLabel: chainLabel(snapshot.chain),
    address,
    truncatedAddress: truncatePublicAddress(address),
    exposureTier: qes.grade,
    pubkeyExposed: qes.exposed,
    txCount,
    exposureEvidence,
    summary: summaryFor(snapshot.chain, qes),
    recommendation: recommendationFor(qes),
    scannedAt: scannedAt.toISOString(),
    shareText: shareOnXText(snapshot.chain, qes.grade),
    reportText: "",
  };
  scan.reportText = [
    "Killswitch QES Threat Card",
    `Chain: ${scan.chainLabel}`,
    `Address: ${scan.truncatedAddress}`,
    `Exposure: ${scan.exposureTier}`,
    `Public key: ${scan.pubkeyExposed ? "EXPOSED" : "HASH-SHIELDED"}`,
    scan.exposureEvidence,
    scan.summary,
    scan.recommendation,
    "Read-only public address lookup. Zero keys.",
  ].join("\n");
  return scan;
}

export function resolvePublicScanTarget(
  chainRaw: string,
  addressRaw: string,
): { ok: true; chain: Chain; address: string } | { ok: false; error: string } {
  const address = addressRaw.trim();
  if (!address) return { ok: false, error: "Public wallet address required" };
  const requested = chainRaw.trim().toLowerCase();
  const detected = detectPublicChain(address);
  const chain = !requested || requested === "auto" ? detected : requested;
  if (!chain || !isChain(chain)) {
    return { ok: false, error: "Choose one of the 10 live Killswitch chains" };
  }
  const invalid = validateWallet(chain, address);
  if (invalid) return { ok: false, error: invalid };
  return { ok: true, chain, address: normalizePublicAddress(chain, address) };
}

export async function runPublicQesScan(chain: Chain, address: string): Promise<PublicQesScan> {
  const snapshot = await snapshotWallet(chain, address);
  return buildPublicQesScan({ ...snapshot, chain, address });
}
